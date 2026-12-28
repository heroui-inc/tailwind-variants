import {Bench, calibrateTimerOverhead, performanceNowTimestampProvider} from "tinybench";

import {createAdapter, createUtilityAdapter, loadImplementations} from "./harness.mjs";
import {checkMergeParity} from "./merge-parity.mjs";
import {scenarioMetadataById} from "./metadata.mjs";
import {resolveLatestVersions} from "./released.mjs";
import {
  assertEquivalentOutputs,
  equalizeConfigShapeExposure,
  hasRetainedResult,
  scenarios,
} from "./scenarios.mjs";
import {renderBoxTable} from "./table.mjs";
import {utilityScenarioMetadataById} from "./utility-metadata.mjs";
import {
  assertEquivalentUtilityOutputs,
  hasRetainedUtilityResult,
  utilityScenarios,
} from "./utility-scenarios.mjs";
import {execFileSync} from "node:child_process";
import {createHash} from "node:crypto";
import {existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync} from "node:fs";
import os from "node:os";
import path from "node:path";

const measurement = {
  version: 2,
  timer: performanceNowTimestampProvider.name,
  node: process.version,
};
const noiseThreshold = 5;
const defaults = {time: 1000, warmupTime: 200, rounds: 3};
const deltaNote =
  "Deltas compare throughput (ops/s). Positive values mean more operations per second.";
const compactNumber = new Intl.NumberFormat("en-US", {
  notation: "compact",
  maximumFractionDigits: 2,
});
const forceColor = Boolean(process.env.FORCE_COLOR && process.env.FORCE_COLOR !== "0");
const useColor =
  forceColor ||
  (!("NO_COLOR" in process.env) && (process.stdout.isTTY || process.env.GITHUB_ACTIONS === "true"));
const colors = {
  blue: 94,
  bold: 1,
  cyan: 36,
  dim: 2,
  green: 32,
  magenta: 35,
  red: 31,
  yellow: 33,
};
const color = (value, code) => (useColor ? `\u001B[${code}m${value}\u001B[0m` : String(value));

const hideVerdicts = (options) => options.quick || Boolean(options.scenarios);

const modeNote = (options) =>
  (options.alternate ? " [ALTERNATING]" : "") +
  (options.scenarios || (options.suite && !process.env[RESULTS_FILE_ENV]) ? " [PARTIAL]" : "") +
  (options.quick
    ? ` ${color("[UNRELIABLE] quick mode — not suitable for performance claims", colors.yellow)}`
    : "");

// True when an adapter participates in a scenario: its kind must be listed,
// and every capability the scenario requires must be present. Capabilities are
// probed at load time (see capabilities.mjs), never inferred from version
// numbers, so a released version that gains array-extend support is picked up
// automatically.
const scenarioRunsFor = (scenario, adapter) => {
  if (!scenario.implementations.includes(adapter.kind)) return false;
  // An older build may lack the method a scenario calls (twJoin / twMerge on 3.3.1).
  if (scenario.requiresMethod && typeof adapter[scenario.requiresMethod] !== "function") {
    return false;
  }

  const requires = scenario.requiresCapabilities;

  if (!requires) return true;

  const capabilities = adapter.capabilities ?? {};

  for (let index = 0; index < requires.length; index++) {
    if (!capabilities[requires[index]]) return false;
  }

  return true;
};

const RUN_USAGE = `Usage: node benchmark/run.mjs [options]

Options:
  --quick           Fast smoke run (100ms measure, 50ms warmup, 1 round).
                    Results are flagged [UNRELIABLE] and are not suitable for
                    claims.
  --time <ms>       Measurement time per task (default: 1000).
  --warmup <ms>     Warmup time per task (default: 200).
  --rounds <n>      Measurement rounds per task (default: 3); the median round
                    is reported, so one noisy window cannot dominate.
  --json-out <path> Write machine-readable results to a JSON file (also read
                    from BENCHMARK_RESULTS_PATH for default full runs).
  --suite <name>    Run "variants", "utilities" or the opt-in "interop" suite.
                    By default, run variants and utilities in separate processes.
  --aa              Repeat a focused selection in two fresh processes to measure drift.
  --alternate       Reverse implementation order on every second round.
  --scenario <ids>  Exact comma-separated IDs. Requires --suite variants or utilities.
                    Partial results are for local comparisons only.
  --help            Show this help.`;

const customMerge = "invocation/custom-merge";

const selectScenarios = (suite, value) => {
  if (suite !== "variants" && suite !== "utilities") {
    throw new TypeError("--scenario requires --suite variants or utilities.");
  }
  const registry = suite === "variants" ? scenarios : utilityScenarios;
  const ids = value.split(",").map((id) => id.trim());
  for (const id of ids) {
    if (!id || !registry.some((scenario) => scenario.id === id)) {
      throw new TypeError(`Invalid --scenario for ${suite}: ${JSON.stringify(id)}.`);
    }
  }

  // Preserve the suite's execution order, including the isolated final task.
  const selected = registry
    .map(({id}) => id)
    .filter((id) => ids.includes(id) && id !== customMerge);
  if (ids.includes(customMerge)) selected.push(customMerge);
  return selected;
};

export const parseRunArgs = (argv) => {
  const options = {};
  let selection;
  const value = (index) => {
    if (!argv[index] || argv[index].startsWith("--")) {
      throw new TypeError(`Missing value for ${argv[index - 1]}.`);
    }
    return argv[index];
  };

  for (let i = 0; i < argv.length; i++) {
    const argument = argv[i];

    if (argument === "--quick") {
      options.quick = true;
    } else if (argument === "--aa") {
      options.aa = true;
    } else if (argument === "--alternate") {
      options.alternate = true;
    } else if (argument === "--scenario") {
      if (selection !== undefined) throw new TypeError("Use one comma-separated --scenario list.");
      selection = value(++i);
    } else if (argument === "--time") {
      options.time = Number(value(++i));
    } else if (argument === "--warmup") {
      options.warmupTime = Number(value(++i));
    } else if (argument === "--rounds") {
      options.rounds = Number(value(++i));
    } else if (argument === "--json-out") {
      options.jsonOut = value(++i);
    } else if (argument === "--suite") {
      options.suite = value(++i);
    } else if (argument === "--help" || argument === "-h") {
      console.log(RUN_USAGE);
      process.exit(0);
    } else {
      throw new TypeError(`Unknown or incomplete argument: ${argument}\n\n${RUN_USAGE}`);
    }
  }

  options.quick ??= false;
  options.time ??= options.quick ? 100 : defaults.time;
  options.warmupTime ??= options.quick ? 50 : defaults.warmupTime;
  options.rounds ??= options.quick ? 1 : defaults.rounds;
  if (selection !== undefined) options.scenarios = selectScenarios(options.suite, selection);

  if (options.aa && !options.scenarios) throw new TypeError("--aa requires --scenario.");

  if (!Number.isFinite(options.time) || options.time <= 0) {
    throw new RangeError(`--time must be a positive number, received ${options.time}.`);
  }

  if (!Number.isFinite(options.warmupTime) || options.warmupTime < 0) {
    throw new RangeError(`--warmup must be a non-negative number, received ${options.warmupTime}.`);
  }

  if (!Number.isInteger(options.rounds) || options.rounds <= 0) {
    throw new RangeError(`--rounds must be a positive integer, received ${options.rounds}.`);
  }

  if (
    options.suite !== undefined &&
    options.suite !== "variants" &&
    options.suite !== "utilities" &&
    options.suite !== "interop"
  ) {
    throw new RangeError(
      `--suite must be "variants", "utilities" or "interop", received ${options.suite}.`,
    );
  }

  return options;
};

export const suiteArgs = (suite, options) => [
  "--suite",
  suite,
  ...(options.scenarios ? ["--scenario", options.scenarios.join(",")] : []),
  ...(options.alternate ? ["--alternate"] : []),
  ...(options.quick ? ["--quick"] : []),
  "--time",
  String(options.time),
  "--warmup",
  String(options.warmupTime),
  "--rounds",
  String(options.rounds),
];

// Correct all implementations and rounds of a scenario together. Switching
// correction halfway through a comparison can reverse the apparent winner.
export const summarizeScenario = (tasks, timerOverheadMs) => {
  const corrected =
    timerOverheadMs > 0 &&
    tasks.every(({rounds}) =>
      rounds.every(({meanLatencyMs}) => meanLatencyMs > 2 * timerOverheadMs),
    );
  const correction = corrected ? timerOverheadMs : 0;

  return tasks.map(({scenarioId, implementation, rounds}) => {
    const samples = rounds.map((sample) => {
      const latency = sample.meanLatencyMs - correction;
      return {
        ...sample,
        hz: 1000 / latency,
        rme: sample.latencyRme * (sample.meanLatencyMs / latency),
      };
    });
    const median = [...samples].sort((a, b) => a.hz - b.hz)[Math.floor(samples.length / 2)];

    return {
      scenarioId,
      implementation,
      rawHz: 1000 / median.meanLatencyMs,
      hz: median.hz,
      rme: median.rme,
      timerOverheadMs,
      corrected,
      rounds: samples,
    };
  });
};

const formatOps = (result) =>
  result
    ? `${compactNumber.format(result.hz)} ±${result.rme.toFixed(2)}%${result.corrected ? "" : " raw"}`
    : "—";

const percentChange = (left, right) => ((left - right) / right) * 100;

// Subtracting the clock cost can amplify a difference on very fast tasks.
// Reserve a directional verdict for differences that survive both estimates.
export const classifyDelta = (left, right) => {
  const delta = percentChange(left.hz, right.hz);
  const raw = percentChange(left.rawHz, right.rawHz);
  if (Math.min(delta, raw) > noiseThreshold) return "faster";
  if (Math.max(delta, raw) < -noiseThreshold) return "slower";
  if (Math.max(Math.abs(delta), Math.abs(raw)) <= noiseThreshold) return "noise";
  return "review";
};

const formatDelta = (left, right, hide = false) => {
  if (!left || !right) return "—";

  const delta = percentChange(left.hz, right.hz);

  if (hide) return `${delta >= 0 ? "+" : ""}${delta.toFixed(1)}%`;

  const status = classifyDelta(left, right);

  return `${delta >= 0 ? "+" : ""}${delta.toFixed(1)}% ${status}`;
};

const summarizeBaselineDelta = (results, leftId, rightId) => {
  const resultsByScenario = new Map();
  const summary = {faster: 0, slower: 0, noise: 0, review: 0};

  for (const result of results) {
    const entries = resultsByScenario.get(result.scenarioId) ?? new Map();

    entries.set(result.implementation, result);
    resultsByScenario.set(result.scenarioId, entries);
  }

  for (const entries of resultsByScenario.values()) {
    const left = entries.get(leftId);
    const right = entries.get(rightId);

    if (!left || !right) continue;

    summary[classifyDelta(left, right)]++;
  }

  return summary;
};

const printSummary = (name, results, options) => {
  console.log(`\n${name} summary${modeNote(options)}`);
  if (hideVerdicts(options)) return;
  const summary = summarizeBaselineDelta(results, "tv", "released");
  console.log(
    `  ${color("tv", colors.cyan)} vs ${color("released", colors.blue)}: ` +
      `${color(`${summary.faster} improved`, colors.green)} · ` +
      `${color(`${summary.slower} regressed`, colors.red)} · ` +
      `${color(`${summary.noise} within noise`, colors.yellow)} · ${summary.review} to review\n`,
  );
};

const createComparisonRows = (suiteScenarios, results, columns, hide = false) => {
  const resultsByScenario = new Map();

  for (const result of results) {
    const entries = resultsByScenario.get(result.scenarioId) ?? new Map();

    entries.set(result.implementation, result);
    resultsByScenario.set(result.scenarioId, entries);
  }

  return suiteScenarios.map((scenario) => {
    const entries = resultsByScenario.get(scenario.id) ?? new Map();
    const row = {
      Category: scenario.category,
      Scenario: scenario.name,
    };

    for (const column of columns) {
      if (column.type === "ops") {
        row[column.header] = formatOps(entries.get(column.id));
      } else if (column.type === "delta") {
        row[column.header] = formatDelta(entries.get(column.left), entries.get(column.right), hide);
      }
    }

    return row;
  });
};

const colorDelta = (value) => {
  if (value.includes("faster")) return color(value, colors.green);
  if (value.includes("slower")) return color(value, colors.red);
  if (value.includes("noise")) return color(value, colors.yellow);

  return color(value, colors.dim);
};

const deltaStyles = [
  (value) => color(value, colors.dim),
  undefined,
  (value) => color(value, colors.cyan),
  (value) => color(value, colors.blue),
  colorDelta,
  (value) => color(value, colors.magenta),
  colorDelta,
];

export const runScenarioGroup = async (registry, adapters, options) => {
  // Keep components alive across rounds. Only the measurement window is fresh.
  // Some equivalence checks live inside createTask. Filter only after setup.
  const groups = registry
    .map((scenario) =>
      adapters
        .filter((adapter) => scenarioRunsFor(scenario, adapter))
        .map((adapter) => ({
          scenarioId: scenario.id,
          implementation: adapter.id,
          fn: scenario.createTask(adapter),
          rounds: [],
        })),
    )
    .filter((group, index) => {
      const id = registry[index].id;
      if (options.scenarios && !options.scenarios.includes(id)) return false;
      if (!group.length) throw new Error(`No supported implementations for ${id}`);
      return true;
    });
  if (!groups.length) return [];
  const timestampProvider = performanceNowTimestampProvider;
  const timerOverheadMs = calibrateTimerOverhead(timestampProvider, {warmupPairs: 8192});

  for (let round = 0; round < options.rounds; round++) {
    for (const group of groups) {
      const order = options.alternate && round % 2 ? [...group].reverse() : group;
      for (const [position, entry] of order.entries()) {
        const bench = new Bench({
          iterations: 64,
          retainSamples: false,
          throws: true,
          time: options.time,
          warmupTime: options.warmupTime,
          timestampProvider,
        });

        bench.add(`${entry.scenarioId}::${entry.implementation}`, entry.fn);
        const task = bench.tasks[0];

        await task.warmup();
        globalThis.gc?.();
        await task.run();

        const result = task.result;
        if (result.state !== "completed") {
          throw new Error(`Benchmark task ${task.name} ${result.state}`, {cause: result.error});
        }
        entry.rounds.push({
          position,
          samples: task.runs,
          meanLatencyMs: result.latency.mean,
          latencyRme: result.latency.rme,
        });
      }
    }
  }

  return groups.flatMap((group) => summarizeScenario(group, timerOverheadMs));
};

const countTasks = (suiteScenarios, adapters) =>
  suiteScenarios.reduce(
    (count, scenario) =>
      count + adapters.filter((adapter) => scenarioRunsFor(scenario, adapter)).length,
    0,
  );

const formatKb = (bytes) => `${(bytes / 1024).toFixed(1)} KB`;

const printEntrySizes = (implementations) => {
  console.log(`\n${color("Default entry size (min+gzip, bundled from dist)", colors.bold)}`);
  for (const implementation of implementations) {
    if (!implementation.entrySize) continue;

    const {minified, gzip} = implementation.entrySize;

    console.log(
      `  ${implementation.label}: ${color(formatKb(gzip), colors.cyan)} gzip · ${formatKb(minified)} minified`,
    );
  }
};

const selectedRows = (registry, options) =>
  options.scenarios
    ? options.scenarios.map((id) => registry.find((row) => row.id === id))
    : registry;

const runVariantsSuite = async (implementations, options) => {
  const adapters = implementations.map(createAdapter);

  equalizeConfigShapeExposure(adapters);
  assertEquivalentOutputs(adapters);

  const selected = selectedRows(scenarios, options);
  const isolatedScenario = scenarios.find((scenario) => scenario.id === customMerge);
  const regularScenarios = scenarios.filter((scenario) => scenario !== isolatedScenario);
  const taskCount = countTasks(selected, adapters);

  console.log(`\n${color("Suite 1/2 · variants", colors.bold)}${modeNote(options)}`);
  console.log(
    `Running ${taskCount} tasks × ${options.rounds} rounds ` +
      `(${options.time}ms measure, ${options.warmupTime}ms warmup).`,
  );

  const results = await runScenarioGroup(regularScenarios, adapters, options);

  if (isolatedScenario) {
    results.push(...(await runScenarioGroup([isolatedScenario], adapters, options)));
  }
  if (!hasRetainedResult()) {
    throw new Error(
      "Variant benchmark results were not retained; the workload may have been eliminated.",
    );
  }

  const columns = [
    {type: "ops", id: "tv", header: "tv ops/s"},
    {type: "ops", id: "released", header: "released ops/s"},
    {type: "delta", left: "tv", right: "released", header: "tv vs released"},
    {type: "ops", id: "cva", header: "cva ops/s"},
    {type: "delta", left: "tv", right: "cva", header: "tv vs cva"},
  ];
  const rows = createComparisonRows(selected, results, columns, hideVerdicts(options));
  const released = implementations.find(({id}) => id === "released");
  const cva = implementations.find(({id}) => id === "cva");

  printSummary("Variants", results, options);
  console.log(deltaNote);
  console.log(renderBoxTable(rows, {styles: deltaStyles, boldHeaders: true, color}));
  console.log(
    `${color("tv current", colors.cyan)} · ` +
      `${color(`tv released v${released.version}`, colors.blue)} · ` +
      `${color(`cva v${cva.version}`, colors.magenta)} · ` +
      `${options.time}ms measure · ${options.warmupTime}ms warmup · ${options.rounds} rounds`,
  );

  return results;
};

const runUtilitiesSuite = async (implementations, options) => {
  const adapters = implementations.map(createUtilityAdapter);

  assertEquivalentUtilityOutputs(adapters);

  const selected = selectedRows(utilityScenarios, options);
  const taskCount = countTasks(selected, adapters);

  console.log(`\n${color("Suite 2/2 · utilities", colors.bold)}${modeNote(options)}`);
  console.log(
    `Running ${taskCount} tasks × ${options.rounds} rounds ` +
      `(${options.time}ms measure, ${options.warmupTime}ms warmup).`,
  );

  const results = await runScenarioGroup(utilityScenarios, adapters, options);

  if (!hasRetainedUtilityResult()) {
    throw new Error(
      "Utility benchmark results were not retained; the workload may have been eliminated.",
    );
  }

  const columns = [
    {type: "ops", id: "tv", header: "tv ops/s"},
    {type: "ops", id: "released", header: "released ops/s"},
    {type: "delta", left: "tv", right: "released", header: "tv vs released"},
    {type: "ops", id: "cn", header: "cn ops/s"},
    {type: "delta", left: "tv", right: "cn", header: "tv vs cn"},
  ];
  const rows = createComparisonRows(selected, results, columns, hideVerdicts(options));
  const released = implementations.find(({id}) => id === "released");
  const cn = implementations.find(({id}) => id === "cn");

  printSummary("Utilities", results, options);
  console.log(deltaNote);
  console.log(renderBoxTable(rows, {styles: deltaStyles, boldHeaders: true, color}));
  console.log(
    `${color("tv current", colors.cyan)} · ` +
      `${color(`tv released v${released.version}`, colors.blue)} · ` +
      `${color(`cn = shadcn-ui/cn@${cn.version}`, colors.magenta)} · ` +
      `${options.time}ms measure · ${options.warmupTime}ms warmup · ${options.rounds} rounds`,
  );

  return results;
};

const validateScenarioRegistry = (scenarios, metadataById, label) => {
  const seen = new Set();

  for (const scenario of scenarios) {
    if (seen.has(scenario.id)) {
      throw new Error(`Duplicate ${label} scenario id: ${scenario.id}`);
    }
    seen.add(scenario.id);

    if (!metadataById.has(scenario.id)) {
      throw new Error(`Missing metadata for ${label} scenario: ${scenario.id}`);
    }
  }

  for (const id of metadataById.keys()) {
    if (!seen.has(id)) {
      throw new Error(`Metadata without a registered ${label} scenario: ${id}`);
    }
  }
};

const validateScenarioRegistries = () => {
  validateScenarioRegistry(scenarios, scenarioMetadataById, "variants");
  validateScenarioRegistry(utilityScenarios, utilityScenarioMetadataById, "utility");
};

// Private channel from a suite child back to the orchestrating parent.
const RESULTS_FILE_ENV = "TAILWIND_VARIANTS_BENCHMARK_RESULTS_FILE";

const writeResultsJson = (
  filePath,
  {variantResults, utilityResults, variants, utilities, options, parity},
  {silent = false} = {},
) => {
  const version = (list, id) => list.find((implementation) => implementation.id === id)?.version;

  const payload = {
    timestamp: new Date().toISOString(),
    commit: process.env.GITHUB_SHA ?? null,
    options: {
      quick: options.quick,
      alternate: Boolean(options.alternate),
      suite: options.suite,
      scenarios: options.scenarios,
      time: options.time,
      warmupTime: options.warmupTime,
      rounds: options.rounds,
    },
    partial: true,
    measurement,
    noiseThreshold,
    parity,
    versions: {
      tv: version(variants, "tv"),
      released: version(variants, "released"),
      cva: version(variants, "cva"),
      cn: version(utilities, "cn"),
    },
    entrySizes: Object.fromEntries(
      variants
        .filter((implementation) => implementation.entrySize)
        .map((implementation) => [implementation.id, implementation.entrySize]),
    ),
    variants: variantResults,
    utilities: utilityResults,
  };

  saveReport(filePath, payload, silent);
};

const saveReport = (filePath, report, silent = false) => {
  writeFileSync(filePath, JSON.stringify(report, null, 2) + "\n", {
    flag: report.partial || !standardSettings(report.options) ? "wx" : "w",
  });
  if (!silent) console.log(`${color("Benchmark results written to", colors.dim)} ${filePath}`);
};

export const compareRepeat = (first, second) => {
  const suite = first.options.suite;
  const drift = first[suite]
    .filter((row) => row.implementation === "tv")
    .map((row) => {
      const repeat = second[suite].find(
        (other) => other.scenarioId === row.scenarioId && other.implementation === "tv",
      );
      return {
        scenarioId: row.scenarioId,
        rawChangePercent: (repeat.rawHz / row.rawHz - 1) * 100,
        changePercent: row.corrected === repeat.corrected ? (repeat.hz / row.hz - 1) * 100 : null,
      };
    });
  return {partial: true, aa: true, drift, runs: [first, second]};
};

const standardSettings = (options) =>
  !options.quick &&
  !options.alternate &&
  options.time === defaults.time &&
  options.warmupTime === defaults.warmupTime &&
  options.rounds === defaults.rounds;

// An editor or another build can replace dist between child processes.
const buildDigest = () => {
  const dir = path.resolve(import.meta.dirname, "../dist");
  const hash = createHash("sha256");
  for (const file of readdirSync(dir)
    .filter((name) => name.endsWith(".js"))
    .sort()) {
    hash.update(file).update(readFileSync(path.join(dir, file)));
  }
  return hash.digest("hex");
};

const readJson = (filePath) => JSON.parse(readFileSync(filePath, "utf8"));

// Run one suite here, or both suites in separate child processes. A suite
// measured after the other one in the same process sees a churned heap and
// warmed inline caches that the other implementations did not get equally,
// so the default is one process per suite.
export const runBenchmarks = async (options) => {
  const full = !options.suite && standardSettings(options);
  const jsonPath = options.jsonOut ?? (full ? process.env.BENCHMARK_RESULTS_PATH : undefined);

  if (!full && !options.jsonOut && process.env.BENCHMARK_RESULTS_PATH) {
    console.log(
      "Ignoring BENCHMARK_RESULTS_PATH outside the default run. Use a new --json-out path.",
    );
  }
  if (jsonPath && !existsSync(path.dirname(jsonPath))) {
    throw new Error(`Missing results directory: ${path.dirname(jsonPath)}`);
  }
  if (!full && jsonPath && existsSync(jsonPath)) {
    throw new Error("Choose a new --json-out path for diagnostic results.");
  }

  if (options.suite === "interop") {
    const {runInterop} = await import("./interop.mjs");

    const report = await runInterop(options, {
      measure: runScenarioGroup,
      measurement,
      formatOps,
      formatDelta,
    });
    if (jsonPath) saveReport(jsonPath, report);
    return report;
  }

  if (!options.suite || options.aa) {
    // Resolve once, before any child is started. Only version strings cross
    // the process boundary. Each installer still verifies the exact package.
    const versions = resolveLatestVersions();
    const tempDir = mkdtempSync(path.join(os.tmpdir(), "tailwind-variants-benchmark-"));
    const {BENCHMARK_RESULTS_PATH: _ignored, ...childEnv} = process.env;
    const runChild = (suite, index) => {
      const suiteJson = path.join(tempDir, `${index}.json`);
      execFileSync(
        process.execPath,
        ["--expose-gc", import.meta.filename, ...suiteArgs(suite, options)],
        {
          stdio: ["pipe", "inherit", "inherit"],
          input: JSON.stringify(versions),
          env: {...childEnv, [RESULTS_FILE_ENV]: suiteJson},
        },
      );
      return readJson(suiteJson);
    };

    try {
      const suites = options.aa ? [options.suite, options.suite] : ["variants", "utilities"];
      const digest = buildDigest();
      const [first, second] = suites.map(runChild);
      if (digest !== buildDigest()) throw new Error("dist changed between benchmark runs.");

      const report = options.aa
        ? compareRepeat(first, second)
        : {
            ...first,
            partial: false,
            options: {...first.options, suite: "all"},
            utilities: second.utilities,
            parity: second.parity,
          };
      report.buildDigest = digest;
      if (options.aa) {
        console.log(`A/A drift in current TV throughput (second run vs first)${modeNote(options)}`);
        console.table(report.drift);
      }
      if (jsonPath) saveReport(jsonPath, report);
      return report;
    } finally {
      rmSync(tempDir, {force: true, recursive: true});
    }
  }

  const resultsFile = process.env[RESULTS_FILE_ENV];
  const {variants, utilities} = await loadImplementations(resultsFile ? readJson(0) : undefined);

  validateScenarioRegistries();

  let variantResults = [];
  let utilityResults = [];

  if (options.suite === "variants") {
    printEntrySizes(variants);
    variantResults = await runVariantsSuite(variants, options);
  } else {
    utilityResults = await runUtilitiesSuite(utilities, options);
  }

  // Run the differential corpus after timing so it cannot warm the argument caches.
  const parity =
    options.suite === "utilities"
      ? checkMergeParity(
          utilities.find((item) => item.id === "tv").module,
          utilities.find((item) => item.id === "cn").module,
        )
      : undefined;

  if (parity) console.log("Merge parity", parity);

  const payload = {variantResults, utilityResults, variants, utilities, options, parity};
  if (resultsFile) writeResultsJson(resultsFile, payload, {silent: true});
  else if (jsonPath) writeResultsJson(jsonPath, payload);

  return {variants: variantResults, utilities: utilityResults};
};

if (process.argv[1] && path.resolve(process.argv[1]) === import.meta.filename) {
  await runBenchmarks(parseRunArgs(process.argv.slice(2)));
}
