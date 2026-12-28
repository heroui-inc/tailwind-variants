import {Bench, calibrateTimerOverhead, performanceNowTimestampProvider} from "tinybench";

import {createHash} from "node:crypto";
import {readdirSync, readFileSync} from "node:fs";

const hash = createHash("sha256");
for (const name of readdirSync(import.meta.dirname).sort()) {
  if (name.endsWith(".mjs") && !name.endsWith(".test.mjs")) {
    hash.update(name).update(readFileSync(new URL(name, import.meta.url)));
  }
}

export const defaults = {time: 150, warmupTime: 75, rounds: 6};
export const noiseThreshold = 5;
const timestampProvider = performanceNowTimestampProvider;
export const measurement = {
  version: 3,
  sourceDigest: hash.digest("hex"),
  tinybench: JSON.parse(
    readFileSync(new URL("../package.json", import.meta.resolve("tinybench")), "utf8"),
  ).version,
  primeMs: 10,
  timer: timestampProvider.name,
  node: process.version,
};

// Use the same loop size for all implementations in a scenario.
// A unit is always one original createTask callback, even for matrix workloads.
export const batches = {
  variants: {
    "lifecycle/no-slots": 8,
    "composition/extend": 8,
    "invocation/compound-retarget": 8,
    "invocation/compound-class-edit": 8,
    "construction/no-slots": 128,
    "construction/slots": 16,
    "invocation/variants": 8,
    "invocation/variants-no-merge": 8,
    "invocation/defaults": 16,
    "invocation/hot-same-props": 16,
    "invocation/hot-fresh-classname": 16,
    "utilities/cx": 16,
    "invocation/slots-hot": 16,
    "invocation/custom-merge": 8,
    "invocation/extend-multi": 8,
    "utilities/cn-merge": 16,
    "invocation/compound-primitive": 16,
    "invocation/compound-array": 16,
    "invocation/compound-object": 16,
    "invocation/compound-nested": 8,
    "invocation/slot-overrides": 8,
    "invocation/slot-overrides-many": 8,
    "invocation/null-default": 8,
  },
  utilities: {
    "utilities/join-mixed": 16,
    "utilities/join-tokens": 32,
    "utilities/tw-join": 32,
    "utilities/merge": 16,
    "utilities/cn-interpolated-arg": 16,
    "utilities/cn-stable-args": 128,
    "utilities/cn-merge": 16,
    "utilities/tw-merge": 16,
  },
};

Object.freeze(batches.variants);
Object.freeze(batches.utilities);
Object.freeze(batches);

export const orderFor = (group, round) => {
  const offset = Math.floor(round / 2) % group.length;
  const rotated = group.slice(offset).concat(group.slice(0, offset));

  return round % 2 ? rotated.reverse() : rotated;
};

export const batchTask = (fn, size) => {
  if (size === 1) return fn;

  return () => {
    for (let i = 0; i < size; i++) {
      const result = fn();
      // All current workloads consume results internally. Do not hide an
      // accidental async callback from Tinybench inside a synchronous loop.
      if (result != null && typeof result.then === "function") {
        throw new TypeError("Batched workloads must be synchronous");
      }
    }
  };
};

export const calibrateClock = () => calibrateTimerOverhead(timestampProvider, {warmupPairs: 8192});

export const measureWindow = (name, fn, batchSize, options) => {
  const bench = new Bench({
    iterations: 64,
    retainSamples: false,
    throws: true,
    time: options.time,
    warmupTime: options.warmupTime,
    timestampProvider,
  });
  // Skip Tinybench's registration-time async probe. A probe would consume
  // inputs before the first warmup, including entire batches of SSR counters.
  bench.add(name, batchTask(fn, batchSize), {async: false});
  const task = bench.tasks[0];
  let warning;
  task.addEventListener("warning", (event) => {
    warning = event.reason ?? "timer saturation";
  });
  if (options.warmupTime > 0) task.warmupSync();
  globalThis.gc?.();
  const start = performance.now();
  task.runSync();
  const wallMs = performance.now() - start;
  const result = task.result;
  if (result.state !== "completed" || !(result.totalTime > 0)) {
    throw new Error(`Invalid benchmark window for ${name}: ${result.state}`, {cause: result.error});
  }

  const logicalOperations = task.runs * batchSize;
  return {
    samples: task.runs,
    logicalOperations,
    wallMs,
    totalTimeMs: result.totalTime,
    meanLatencyMs: result.totalTime / logicalOperations,
    latencyRme: result.latency.rme,
    hz: (1000 * logicalOperations) / result.totalTime,
    resolutionMs: task.detectedResolution,
    warning,
  };
};

// Visit each module in both directions before scoring. The first exposure
// to a shared call site can favor whichever implementation runs first.
export const primeGroup = (group, processIndex, alternate = false) => {
  const order = orderFor(group, processIndex * 2);
  if (alternate) order.reverse();
  for (const [round, entries] of [order, [...order].reverse()].entries()) {
    for (const [position, entry] of entries.entries()) {
      const window = measureWindow(entry.implementation, entry.fn, entry.batchSize, {
        time: measurement.primeMs,
        warmupTime: 0,
      });
      entry.priming.push({...window, processIndex, round, position});
    }
  }
};

export const median = (values) => {
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
};

export const summarize = ({scenarioId, implementation, batchSize, priming = [], rounds}) => {
  const logicalOperations = rounds.reduce((sum, r) => sum + r.logicalOperations, 0);
  const time = rounds.reduce((sum, r) => sum + r.totalTimeMs, 0);
  if (!rounds.length || !Number.isFinite(time) || time <= 0)
    throw new Error("Missing valid windows");
  const hz = (1000 * logicalOperations) / time;
  const nsPerOp = 1e9 / hz;
  return {
    scenarioId,
    implementation,
    batchSize,
    priming,
    logicalOperations,
    hz,
    rawHz: hz,
    nsPerOp,
    rme: median(rounds.map((r) => r.latencyRme)),
    timerOverheadMs: median(rounds.map((r) => r.timerOverheadMs)),
    timerLimited: rounds.some((r) => r.warning) || (batchSize === 1 && nsPerOp < 1000),
    rounds,
  };
};

// The unit of replication is a fresh process. Give its two opposing
// orders equal weight regardless of the number of tinybench samples.
export const compare = (left, right) => {
  if (
    left.batchSize !== right.batchSize ||
    left.rounds.length !== right.rounds.length ||
    left.scenarioId !== right.scenarioId
  )
    throw new Error("Mismatched measurements");
  const pairs = new Map();
  const warned = new Set();
  let saturated = false;
  for (const [i, a] of left.rounds.entries()) {
    const b = right.rounds[i];
    if (
      a.processIndex !== b.processIndex ||
      a.round !== b.round ||
      !Number.isFinite(a.hz) ||
      !Number.isFinite(b.hz) ||
      !(a.hz > 0 && b.hz > 0)
    )
      throw new Error("Unpaired measurements");
    for (const window of [a, b]) {
      if (!window.warning) continue;
      warned.add(window.processIndex);
      // Zero MAD can mean many identical positive durations. Keep the warning
      // and require two other clean process pairs to corroborate it.
      if (window.warning !== "zero-mad" || !(window.meanLatencyMs * left.batchSize >= 0.001))
        saturated = true;
    }
    const values = pairs.get(a.processIndex) ?? [];
    values.push(Math.log(a.hz / b.hz));
    pairs.set(a.processIndex, values);
  }
  const logs = [...pairs.values()].map(
    (values) => values.reduce((sum, x) => sum + x, 0) / values.length,
  );
  const percent = (log) => 100 * Math.expm1(log);
  const processDeltas = logs.map(percent);
  const delta = percent(median(logs));
  const complete = pairs.size === 3 && [...pairs.values()].every((values) => values.length === 2);
  const timerLimited = left.timerLimited || right.timerLimited;
  const threshold = noiseThreshold / 100;
  // A 4x ratio and a 1x ratio should tolerate the same relative variation.
  const spread = Math.max(...logs) - Math.min(...logs);
  const exceeds = (value) => Math.abs(value) > noiseThreshold + 1e-10;
  const result = {delta, processDeltas, timerLimited};
  const review = (reason) => ({...result, status: "review", reason});
  if (!complete) return review("incomplete");
  if (
    saturated ||
    warned.size > 1 ||
    [left, right].some((r) => r.batchSize === 1 && r.nsPerOp < 1000)
  )
    return review("timer");
  if (!processDeltas.some(exceeds)) return {...result, status: "noise"};
  if (!processDeltas.every((d) => exceeds(d) && Math.sign(d) === Math.sign(delta)))
    return review("inconsistent");
  if (spread > Math.log((1 + threshold) / (1 - threshold))) return review("spread");
  return {...result, status: delta > 0 ? "faster" : "slower"};
};
