import {expect, test, vi} from "vitest";

import * as tv from "../src/index";

import * as harness from "./harness.mjs";
import {installReleasedTV} from "./released.mjs";
import {
  classifyDelta,
  compareRepeat,
  parseRunArgs,
  runBenchmarks,
  runScenarioGroup,
  suiteArgs,
  summarizeScenario,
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
  expect(options).toMatchObject({quick: false, time: 1000, warmupTime: 200, rounds: 3});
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
  const options = parseRunArgs(["--alternate", "--time", "1", "--warmup", "0"]);
  const adapters = ["tv", "released"].map((id) => ({id, kind: "tv"}));
  const rows = ["one", "two"].map((id) => ({
    id,
    implementations: ["tv"],
    createTask: () => () => id,
  }));
  const results = await runScenarioGroup(rows, adapters, options);

  expect(results.map(({rounds}) => rounds.map((r) => r.position))).toEqual([
    [0, 1, 0],
    [1, 0, 1],
    [0, 1, 0],
    [1, 0, 1],
  ]);
  for (const row of results) {
    expect(row.rounds).toHaveLength(3);
    expect(row.hz).toBe(row.rounds.map((r) => r.hz).sort((a, b) => a - b)[1]);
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
  const results = await runScenarioGroup(rows, adapters, options);
  expect(calls).toEqual([
    ["invocation/null-default", "tv"],
    ["invocation/compound-retarget", "tv"],
  ]);
  expect(results.map(({scenarioId}) => scenarioId)).toEqual(["invocation/null-default"]);
});

const task = (implementation, ...means) => ({
  implementation,
  scenarioId: "test",
  rounds: means.map((meanLatencyMs) => ({meanLatencyMs, latencyRme: 2})),
});

test("one borderline round disables correction for every implementation in that scenario", () => {
  const results = summarizeScenario([task("tv", 4, 5, 6), task("released", 3, 2, 4)], 1);
  expect(results[0]).toMatchObject({rawHz: 200, hz: 200, rme: 2, corrected: false});
  expect(results[1].corrected).toBe(false);
  expect(results[1].rounds.map((round) => round.hz)).toEqual([1000 / 3, 500, 250]);
});

test("subtracts a matched timer at the mean, preserves raw order and reports the median", () => {
  const [row] = summarizeScenario([task("tv", 5, 6, 4)], 1);
  expect(row).toMatchObject({rawHz: 200, hz: 250, rme: 2.5, corrected: true});
  expect(row.rounds.map((round) => round.meanLatencyMs)).toEqual([5, 6, 4]);
  expect(summarizeScenario([task("tv", 5)], 0)[0]).toMatchObject({
    hz: 200,
    rme: 2,
    corrected: false,
  });
});

test("A/A matches TV by ID and preserves raw drift when the correction changes", () => {
  const row = (scenarioId, rawHz, hz, corrected = true, implementation = "tv") => ({
    scenarioId,
    implementation,
    rawHz,
    hz,
    corrected,
  });
  const report = (...variants) => ({options: {suite: "variants"}, variants});
  const first = report(
    row("a", 100, 120),
    row("b", 200, 220),
    row("b", 300, 320, true, "released"),
  );
  const second = report(row("b", 100, 100, false), row("a", 125, 180));

  expect(compareRepeat(first, second)).toEqual({
    aa: true,
    partial: true,
    runs: [first, second],
    drift: [
      {scenarioId: "a", rawChangePercent: 25, changePercent: 50},
      {scenarioId: "b", rawChangePercent: -50, changePercent: null},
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
      measurement: {version: 2, timer: "performanceNow"},
      options: {suite: "utilities", scenarios: ["utilities/merge"]},
      parity: {pairs: 6075},
      variants: [],
    });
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

test.each([
  [107.1, 104.8, "review"],
  [92.9, 95.2, "review"],
  [105, 104, "noise"],
  [106, 105.1, "faster"],
  [93, 94, "slower"],
])("requires agreement between adjusted %d and raw %d for a verdict", (hz, rawHz, expected) => {
  expect(classifyDelta({hz, rawHz}, {hz: 100, rawHz: 100})).toBe(expected);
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
