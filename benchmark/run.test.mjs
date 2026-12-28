import {expect, test, vi} from "vitest";

import * as tv from "../src/index";

import * as harness from "./harness.mjs";
import {installReleasedTV} from "./released.mjs";
import {
  combineProcesses,
  compareRepeat,
  formatDelta,
  parseRunArgs,
  runBenchmarks,
  runScenarioGroup,
  suiteArgs,
} from "./run.mjs";
import {mkdtempSync, readFileSync, rmSync, writeFileSync} from "node:fs";
import os from "node:os";
import path from "node:path";

test("focused runs use exact suite IDs in registry order and isolate custom merge last", () => {
  const options = parseRunArgs([
    "--suite",
    "variants",
    "--scenario",
    "invocation/custom-merge,invocation/null-default,lifecycle/no-slots,invocation/null-default",
  ]);

  expect(options.scenarios).toEqual([
    "lifecycle/no-slots",
    "invocation/null-default",
    "invocation/custom-merge",
  ]);
  expect(options).toMatchObject({quick: false, time: 150, warmupTime: 75, rounds: 6});
});

test.each([
  ["--scenario", "utilities/cn-merge"],
  ["--suite", "variants", "--scenario", "utilities/merge"],
  ["--suite", "utilities", "--scenario", "utilities/cn"],
  ["--suite", "variants", "--scenario", "invocation/null-default,"],
  ["--suite", "utilities", "--scenario", ""],
  ["--suite", "variants", "--scenario"],
  ["--suite"],
])("rejects incomplete or ambiguous selections before setup (%s)", (...args) => {
  expect(() => parseRunArgs(args)).toThrow(/--suite|--scenario/);
});

test("explicit timings survive quick mode and child argument forwarding in either order", () => {
  const timings = ["--time", "300", "--warmup", "0", "--rounds", "2"];

  for (const args of [
    ["--quick", ...timings],
    [...timings, "--quick"],
  ]) {
    const options = parseRunArgs(args);
    const child = parseRunArgs(suiteArgs("utilities", options));

    expect(child).toMatchObject({
      quick: true,
      time: 300,
      warmupTime: 0,
      rounds: 2,
      suite: "utilities",
    });
  }
});

test("alternation reverses adapters within each row, without reversing scenarios", async () => {
  const options = parseRunArgs(["--time", "1", "--warmup", "0", "--rounds", "3"]);
  const adapters = ["tv", "released"].map((id) => ({id, kind: "tv"}));
  const rows = ["one", "two"].map((id) => ({
    id,
    implementations: ["tv"],
    createTask: () => () => id,
  }));
  const results = runScenarioGroup(rows, adapters, options);

  expect(results.map(({rounds}) => rounds.map((r) => r.position))).toEqual([
    [0, 1, 1],
    [1, 0, 0],
    [0, 1, 1],
    [1, 0, 0],
  ]);
  for (const row of results) {
    expect(row.rounds).toHaveLength(3);
    expect(row.hz).toBeCloseTo(
      (1000 * row.logicalOperations) / row.rounds.reduce((total, r) => total + r.totalTimeMs, 0),
    );
    for (const round of row.rounds) {
      expect(round.meanLatencyMs).toBeGreaterThan(0);
      expect(row.timerOverheadMs).toBeGreaterThanOrEqual(0);
      expect(round.hz).toBeGreaterThan(0);
      expect(round.samples).toBeGreaterThanOrEqual(64);
    }
  }
});

test("A/A runs forward the same selection and order without recursing", () => {
  const options = parseRunArgs([
    "--suite",
    "utilities",
    "--scenario",
    "utilities/cn-merge",
    "--alternate",
    "--aa",
  ]);
  const child = parseRunArgs(suiteArgs("utilities", options));

  expect(options.aa).toBe(true);
  expect(child.aa).toBeFalsy();
  expect(child).toMatchObject({alternate: true, scenarios: ["utilities/cn-merge"]});
  expect(() => parseRunArgs(["--aa"])).toThrow("--scenario");
});

test("rejects invalid shared versions before loading comparison code", () => {
  expect(() => installReleasedTV("../bad")).toThrow("invalid tailwind-variants version");
});

test("unselected rows still validate setup but never execute timed bodies", async () => {
  const options = parseRunArgs([
    "--suite",
    "variants",
    "--scenario",
    "invocation/null-default",
    "--quick",
    "--time",
    "1",
  ]);
  const calls = [];
  const rows = ["invocation/null-default", "invocation/compound-retarget"].map((id) => ({
    id,
    implementations: ["tv"],
    requiresCapabilities: ["explicitNull"],
    createTask(adapter) {
      calls.push([id, adapter.id]);
      return () => {
        if (id !== "invocation/null-default") throw new Error("unexpected measurement");
      };
    },
  }));
  const adapters = [
    {kind: "tv", id: "tv", capabilities: {explicitNull: true}},
    {kind: "tv", id: "released", capabilities: {explicitNull: false}},
  ];
  const results = runScenarioGroup(rows, adapters, options);
  expect(calls).toEqual([
    ["invocation/null-default", "tv"],
    ["invocation/compound-retarget", "tv"],
  ]);
  expect(results.map(({scenarioId}) => scenarioId)).toEqual(["invocation/null-default"]);
});

test("rejects a missing adapter or changed batch size between processes", () => {
  const row = {scenarioId: "one", implementation: "tv", batchSize: 8, rounds: []};
  expect(() => combineProcesses([[row], []])).toThrow(/mismatch/i);
  expect(() => combineProcesses([[row], [{...row, batchSize: 1}]])).toThrow(/mismatch/i);
});

test("A/A matches TV by ID independent of row order and skips comparison adapters", () => {
  const row = (scenarioId, hz, implementation = "tv") => ({scenarioId, implementation, hz});
  const report = (...variants) => ({options: {suite: "variants"}, variants});
  const first = report(row("a", 100), row("b", 200), row("b", 300, "released"));
  const second = report(row("b", 100), row("a", 125));

  expect(compareRepeat(first, second)).toEqual({
    aa: true,
    partial: true,
    runs: [first, second],
    drift: [
      {scenarioId: "a", changePercent: 25},
      {scenarioId: "b", changePercent: -50},
    ],
  });
});

test("a focused utilities run protects the full report and still checks merge parity", async () => {
  const directory = mkdtempSync(path.join(os.tmpdir(), "tv-report-"));
  const output = path.join(directory, "focused.json");
  const log = vi.spyOn(console, "log").mockImplementation(() => {});
  // Supply equivalent local builds at the npm boundary. Exercise real adapters,
  // assertion corpus, task setup, timing, table and report serialization.
  const load = vi.spyOn(harness, "loadImplementations").mockResolvedValue({
    variants: [],
    utilities: ["tv", "released", "cn"].map((id) => ({
      id,
      kind: "tv-utils",
      module: tv,
      version: "test",
    })),
  });
  vi.stubEnv("BENCHMARK_RESULTS_PATH", directory);
  const options = parseRunArgs([
    "--suite",
    "utilities",
    "--scenario",
    "utilities/merge",
    "--rounds",
    "1",
    "--time",
    "1",
    "--warmup",
    "0",
  ]);
  try {
    await runBenchmarks(options);
    await runBenchmarks({...options, jsonOut: output});
    const json = JSON.parse(readFileSync(output, "utf8"));
    const printed = log.mock.calls.flat().join("\n");

    expect(printed).toContain("[PARTIAL]");
    expect(printed).not.toMatch(/faster|slower| improved| regressed/);
    expect(json).toMatchObject({
      partial: true,
      measurement: {
        version: 3,
        tinybench: expect.stringMatching(/^\d+\./),
        timer: "performanceNow",
        sourceDigest: expect.stringMatching(/^[a-f0-9]{64}$/),
      },
      options: {suite: "utilities", scenarios: ["utilities/merge"]},
      parity: {pairs: 6075},
      variants: [],
    });
    expect(json.comparisons.map((r) => r.status)).toEqual(["diagnostic", "diagnostic"]);
    expect(json.utilities.map((r) => r.scenarioId)).toEqual(Array(3).fill("utilities/merge"));
    await expect(runBenchmarks({...options, jsonOut: output})).rejects.toThrow("new --json-out");
    expect(JSON.parse(readFileSync(output, "utf8"))).toEqual(json);
  } finally {
    vi.unstubAllEnvs();
    load.mockRestore();
    log.mockRestore();
    rmSync(directory, {recursive: true, force: true});
  }
});

test.each(["variants", "utilities", "interop"])(
  "protects a full report from standalone %s",
  async (suite) => {
    const directory = mkdtempSync(path.join(os.tmpdir(), "tv-existing-"));
    const file = path.join(directory, "full.json");
    try {
      writeFileSync(file, "original");
      const args = parseRunArgs(["--suite", suite, "--json-out", file]);
      await expect(runBenchmarks(args)).rejects.toThrow("new --json-out");
      expect(readFileSync(file, "utf8")).toBe("original");
    } finally {
      rmSync(directory, {recursive: true, force: true});
    }
  },
);

test("duplicate controls accept focused IDs with standard windows and no repeat", () => {
  const focus = ["--control", "--suite", "variants", "--scenario", "invocation/extend-multi"];
  expect(parseRunArgs(focus)).toMatchObject({
    control: true,
    scenarios: ["invocation/extend-multi"],
  });
  expect(() => parseRunArgs([...focus, "--aa"])).toThrow("--control");
  expect(parseRunArgs(["--control"]).control).toBe(true);
  for (const flags of [["--suite", "variants"], ["--quick"], ["--time", "4"]]) {
    expect(() => parseRunArgs(["--control", ...flags])).toThrow("--control");
  }
});

test("all workers retain one chronological record per implementation per round", () => {
  const options = parseRunArgs([
    "--suite",
    "utilities",
    "--time",
    "1",
    "--warmup",
    "0",
    "--rounds",
    "2",
  ]);
  const registry = [
    {
      id: "utilities/tw-merge",
      implementations: ["test"],
      createTask: () => () => {},
    },
  ];
  const adapters = ["tv", "released", "cn"].map((id) => ({id, kind: "test"}));
  const processes = [0, 1, 2].map((processIndex) =>
    runScenarioGroup(registry, adapters, {...options, processIndex}),
  );
  const rows = combineProcesses(processes);
  expect(rows).toHaveLength(3);
  for (const {rounds, batchSize} of rows) {
    expect(batchSize).toBe(16);
    expect(rounds.map((r) => r.round)).toEqual([0, 1, 2, 3, 4, 5]);
    expect(rounds.map((r) => r.position).sort()).toEqual([0, 0, 1, 1, 2, 2]);
    expect(rounds.map((r) => r.processIndex)).toEqual([0, 0, 1, 1, 2, 2]);
  }
});

test("prime both orders before scoring, preserving live closures and excluding priming counts", () => {
  const calls = {tv: 0, released: 0};
  const order = [];
  const registry = [
    {
      id: "selected",
      implementations: ["tv"],
      createTask:
        ({id}) =>
        () => {
          calls[id]++;
          if (order.at(-1) !== id) order.push(id);
        },
    },
    {
      id: "skipped",
      implementations: ["tv"],
      createTask: () => () => {
        throw new Error("unselected");
      },
    },
  ];
  const rows = runScenarioGroup(
    registry,
    ["tv", "released"].map((id) => ({id, kind: "tv"})),
    {
      scenarios: ["selected"],
      time: 1,
      warmupTime: 1,
      rounds: 2,
    },
  );
  expect(order).toEqual(["tv", "released", "tv", "released", "tv"]);
  for (const row of rows) {
    expect(row.priming).toHaveLength(2);
    expect(row.priming.map((r) => r.position)).toEqual(row.rounds.map((r) => r.position));
    expect(row.logicalOperations).toBe(row.rounds.reduce((sum, r) => sum + r.logicalOperations, 0));
    expect(calls[row.implementation]).toBeGreaterThan(
      row.logicalOperations + row.priming.reduce((sum, r) => sum + r.logicalOperations, 0),
    );
  }
});

test("both directions finish before another workload changes the call site", () => {
  const trace = [];
  const registry = ["matrix", "extend"].map((id) => ({
    id,
    implementations: ["tv", "cva"],
    createTask: (adapter) => () => {
      const label = id + "/" + adapter.id;
      if (trace.at(-1) !== label) trace.push(label);
    },
  }));
  const adapters = [
    {id: "tv", kind: "tv"},
    {id: "released", kind: "tv"},
    {id: "cva", kind: "cva"},
  ];
  runScenarioGroup(registry, adapters, {time: 1, warmupTime: 0, rounds: 2});
  expect(trace).toEqual(
    ["matrix", "extend"].flatMap((id) =>
      ["tv", "released", "cva", "released", "tv"].map((key) => id + "/" + key),
    ),
  );
});

test("TV and CVA receive the same props, with merging applied only when requested", () => {
  const props = {size: "sm"};
  const recipe = vi.fn(() => "p-1 p-2");
  const cva = harness.createAdapter({kind: "cva", module: {cva: () => recipe}});
  const current = harness.createAdapter({kind: "tv", module: tv});
  const config = {base: "p-1", variants: {size: {sm: "p-2"}}};
  for (const [twMerge, expected] of [
    [false, "p-1 p-2"],
    [true, "p-2"],
  ]) {
    for (const adapter of [current, cva]) {
      const component = adapter.prepare(config, {twMerge})();
      expect(adapter.invoke(component, props)).toBe(expected);
    }
  }
  expect(recipe.mock.calls).toEqual([[props], [props]]);
});

test("show the review reason in CI logs and hide it on diagnostic runs", () => {
  const row = (rates) => ({
    scenarioId: "matrix",
    batchSize: 8,
    rounds: rates.map((hz, i) => ({hz, round: i, processIndex: Math.floor(i / 2)})),
  });
  const control = row([100, 100, 100, 100, 100, 100]);
  const current = row([90, 90, 90, 90, 99, 99]);
  expect(formatDelta(current, control)).toBe("-10.0% review (inconsistent)");
  expect(formatDelta(current, control, true)).toBe("-10.0%");
  expect(formatDelta(control, control)).toBe("+0.0% noise");
});
