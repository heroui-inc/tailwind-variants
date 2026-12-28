import {expect, test} from "vitest";

import {batches, batchTask, compare, measureWindow, orderFor, summarize} from "./measurement.mjs";
import {scenarios} from "./scenarios.mjs";
import {utilityScenarios} from "./utility-scenarios.mjs";

test("balances all positions across processes and reverses within pairs", () => {
  expect(Array.from({length: 6}, (_, i) => orderFor(["a", "b", "c"], i).join(""))).toEqual([
    "abc",
    "cba",
    "bca",
    "acb",
    "cab",
    "bac",
  ]);
  expect([0, 1, 2, 3, 4, 5].map((i) => orderFor(["a", "b"], i).join(""))).toEqual([
    "ab",
    "ba",
    "ba",
    "ab",
    "ab",
    "ba",
  ]);
  expect(orderFor(["a"], 3)).toEqual(["a"]);
});

test("batch boundaries never rewind a live input stream", () => {
  let i = 0;
  const seen = [];
  const batch = batchTask(() => {
    seen.push(i++ % 3);
  }, 4);
  batch();
  batch();
  expect(seen).toEqual([0, 1, 2, 0, 1, 2, 0, 1]);
  expect(() => batchTask(() => Promise.resolve(), 4)()).toThrow(/sync/);
});

test("sync measurement has no registration probe and counts whole logical units", () => {
  let n = 0;
  const window = measureWindow(
    "units",
    () => {
      n++;
    },
    8,
    {time: 1, warmupTime: 0},
  );
  expect(n).toBe(window.logicalOperations);
  expect(window.samples * 8).toBe(window.logicalOperations);
  expect(window.hz).toBeCloseTo((window.logicalOperations * 1000) / window.totalTimeMs, 5);
  expect(window.wallMs).toBeGreaterThan(0);
});

const row = (rates, size = 8) =>
  summarize({
    scenarioId: "test",
    implementation: "tv",
    batchSize: size,
    rounds: rates.map((hz, index) => ({
      processIndex: Math.floor(index / 2),
      position: index % 2,
      samples: 100,
      logicalOperations: 100 * size,
      totalTimeMs: (100000 * size) / hz,
      meanLatencyMs: 1000 / hz,
      hz,
      latencyRme: 1,
      timerOverheadMs: 0.00004,
    })),
  });

test("uses total units for headline rates and pairs within processes for comparisons", () => {
  const tv = row([50, 200, 90, 90, 91, 91]);
  const base = row([100, 100, 100, 100, 100, 100]);
  const result = compare(tv, base);
  expect(tv.hz).toBeCloseTo(6 / (1 / 50 + 1 / 200 + 2 / 90 + 2 / 91));
  expect(result.delta).toBeCloseTo(-9);
  expect(result.processDeltas[0]).toBeCloseTo(0);
  expect(result.status).toBe("review");
});
test("a directional verdict requires three matching effects and the full schedule", () => {
  const rates = [100, 100, 100, 100, 100, 100];
  const base = row(rates);
  for (const [value, status] of [
    [90, "slower"],
    [106, "faster"],
    [104, "noise"],
    [100, "noise"],
  ]) {
    expect(compare(row(rates.map(() => value)), base).status).toBe(status);
  }
  expect(compare(row([90, 90]), row([100, 100])).status).toBe("review");
  expect(
    compare(
      row(
        rates.map(() => 2e6),
        1,
      ),
      row(
        rates.map(() => 3e6),
        1,
      ),
    ).status,
  ).toBe("review");
});

test("keeps 5% at the boundary, routes contradictory directions and timer warnings to review", () => {
  const base = row(Array(6).fill(100));
  expect(compare(row(Array(6).fill(105)), base).status).toBe("noise");
  expect(compare(row(Array(6).fill(95)), base).status).toBe("noise");
  expect(compare(row([110, 110, 98, 98, 99, 99]), base).status).toBe("review");
  const fast = row(Array(6).fill(110));
  fast.rounds[1].warning = "resolution";
  expect(compare(summarize(fast), base).status).toBe("review");
  fast.rounds[1].processIndex = 2;
  expect(() => compare(fast, base)).toThrow(/unpaired/i);
});

test("the first workload error aborts its batch without a registration probe", () => {
  let calls = 0;
  const failure = new Error("stop");
  expect(() =>
    measureWindow(
      "throws",
      () => {
        calls++;
        throw failure;
      },
      16,
      {time: 1, warmupTime: 0},
    ),
  ).toThrow(failure);
  expect(calls).toBe(1);
});

test("batch sizes are fixed and refer to registered workloads", () => {
  for (const [suite, registry] of Object.entries({
    variants: scenarios,
    utilities: utilityScenarios,
  })) {
    expect(Object.isFrozen(batches[suite])).toBe(true);
    for (const [id, size] of Object.entries(batches[suite])) {
      expect(registry.some((s) => s.id === id)).toBe(true);
      expect([1, 8, 16, 32, 64, 128]).toContain(size);
    }
  }
});

test("batching preserves each SSR input and the utility argument cycle", () => {
  const ssr = scenarios.find((s) => s.id === "invocation/unique-classname");
  const names = [];
  const invoke = ssr.createTask({
    prepare: () => () => ({}),
    invoke: (_, props) => names.push(props.className),
  });
  batchTask(invoke, 8)();
  batchTask(invoke, 16)();
  expect(names).toEqual(Array.from({length: 120}, (_, i) => `w-[${i}px]`));

  const interpolated = utilityScenarios.find((s) => s.id === "utilities/cn-interpolated-arg");
  const translations = [];
  const merge = interpolated.createTask({merge: ([, token]) => translations.push(token)});
  merge();
  for (let i = 0; i < 4; i++) batchTask(merge, 128)();
  expect(translations).toEqual(Array.from({length: 513}, (_, i) => `translate-x-[${i % 512}px]`));
});

test.each([1, 8, 16, 32, 64, 128, 256])(
  "every x%i sample updates the full workload checksum",
  (size) => {
    let checksum = 0;
    let calls = 0;
    const run = measureWindow(
      "sink",
      () => {
        checksum = (checksum + ++calls) % 65521;
      },
      size,
      {time: 1, warmupTime: 0},
    );
    const n = run.logicalOperations;
    expect(calls).toBe(n);
    expect(checksum).toBe(((n * (n + 1)) / 2) % 65521);
  },
);

test("a near-tie in one process blocks a directional verdict even when all signs agree", () => {
  const control = row(Array(6).fill(100));
  const tv = row([97.1, 100.1, 94.9, 93.6, 93.5, 92.9]);
  expect(compare(tv, control)).toMatchObject({status: "review", reason: "inconsistent"});
  expect(compare(control, tv).status).toBe("review");
});

test("large cross-library ratios use relative spread in both directions", () => {
  const base = row(Array(6).fill(100));
  const stable = row([400, 400, 410, 410, 420, 420]);
  const unstable = row([300, 300, 350, 350, 410, 410]);
  expect(compare(stable, base).status).toBe("faster");
  expect(compare(base, stable).status).toBe("slower");
  expect(compare(unstable, base)).toMatchObject({status: "review", reason: "spread"});
  expect(compare(base, unstable).reason).toBe("spread");
});

test("a single zero MAD process needs two independent clean pairs and matching evidence", () => {
  const control = row(Array(6).fill(100));
  const slow = row(Array(6).fill(90));
  slow.rounds[0].warning = "zero-mad";
  expect(compare(summarize(slow), control)).toMatchObject({status: "slower", timerLimited: true});
  expect(compare(control, summarize(slow)).status).toBe("faster");
  const mixed = row([99, 99, 90, 90, 90, 90]);
  mixed.rounds[0].warning = "zero-mad";
  expect(compare(summarize(mixed), control).status).toBe("review");
  control.rounds[2].warning = "zero-mad";
  expect(compare(summarize(slow), summarize(control))).toMatchObject({
    status: "review",
    reason: "timer",
  });
  for (const warning of ["zero-dominated", "low-distinct", "unknown"]) {
    slow.rounds[0].warning = warning;
    expect(compare(summarize(slow), row(Array(6).fill(100))).status).toBe("review");
  }
});

test("sub-microsecond warnings and invalid pairs cannot produce a direction", () => {
  const fast = row(Array(6).fill(12e6));
  const control = row(Array(6).fill(10e6));
  fast.rounds[0].warning = "zero-mad";
  expect(compare(summarize(fast), control).reason).toBe("timer");
  fast.rounds[0].hz = Infinity;
  expect(() => compare(fast, control)).toThrow(/unpaired/i);
});
