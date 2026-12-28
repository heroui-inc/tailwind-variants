import {createAdapter, createUtilityAdapter, loadImplementations} from "./harness.mjs";
import {
  batches,
  calibrateClock,
  compare,
  defaults,
  measurement,
  measureWindow,
  noiseThreshold,
  orderFor,
  primeGroup,
  summarize,
} from "./measurement.mjs";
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
import {
  cpSync,
  existsSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import os from "node:os";
import path from "node:path";

const deltaNote =
  "Rates use total units/time. Deltas use paired rounds. RME is the median within-window error.";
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

const hideVerdicts = (options) => !standardSettings(options) || Boolean(options.scenarios);

const modeNote = (options) =>
  (options.control ? " [A/A]" : "") +
  (options.suite ? " [PARTIAL]" : "") +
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
  --time <ms>       Measurement time per task (default: 150).
  --warmup <ms>     Warmup time per task (default: 75).
  --rounds <n>      Total rounds (default: 6). Each process runs up to two.
  --json-out <path> Write machine-readable results to a JSON file (also read
                    from BENCHMARK_RESULTS_PATH for default full runs).
  --suite <name>    Run "variants", "utilities" or the opt-in "interop" suite.
                    By default, run variants and utilities in separate processes.
  --aa              Repeat a focused selection in two fresh processes to measure drift.
  --alternate       Start the balanced schedule in reverse order.
  --control         Compare with a separate copy of this build. Supports --scenario.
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
    } else if (argument === "--control") {
      options.control = true;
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

  if (
    options.control &&
    ((options.suite && !options.scenarios) || options.aa || !standardSettings(options))
  )
    throw new TypeError(
      "--control requires default timings and either both suites or a focused selection.",
    );
  if (options.aa && !options.scenarios) throw new TypeError("--aa requires --scenario.");

  if (!Number.isFinite(options.time) || options.time <= 0) {
    throw new RangeError(`--time must be a positive number, received ${options.time}.`);
  }

  if (!Number.isFinite(options.warmupTime) || options.warmupTime < 0) {
    throw new RangeError(`--warmup must be a non-negative number, received ${options.warmupTime}.`);
  }

  if (!Number.isSafeInteger(options.rounds) || options.rounds <= 0) {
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

const formatOps = (result) =>
  result
    ? `${compactNumber.format(result.hz)} ±${result.rme.toFixed(2)}%${result.timerLimited ? " !" : ""}`
    : "—";

export const formatDelta = (left, right, hide = false) => {
  if (!left || !right) return "—";
  const {delta, status, reason} = compare(left, right);
  const value = `${delta >= 0 ? "+" : ""}${delta.toFixed(1)}%`;
  if (hide) return value;
  return reason ? `${value} ${status} (${reason})` : `${value} ${status}`;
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

    summary[compare(left, right).status]++;
  }

  return summary;
};

const printSummary = (name, results, options) => {
  console.log(`\n${name} summary${modeNote(options)}`);
  if (hideVerdicts(options)) return;
  const summary = summarizeBaselineDelta(results, "tv", "released");
  console.log(
    `  ${color("tv", colors.cyan)} vs ${color(options.control ? "duplicate" : "released", colors.blue)}: ` +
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

export const runScenarioGroup = (registry, adapters, options) => {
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
          batchSize: batches[options.suite]?.[scenario.id] ?? 1,
          priming: [],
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
  const timerOverheadMs = calibrateClock();
  const processIndex = options.processIndex ?? 0;
  // Keep the two opposing orders adjacent. Intervening workloads can
  // change the shared call sites and merge caches between measurements.
  for (const group of groups) {
    if (!options.quick && options.warmupTime > 0)
      primeGroup(group, processIndex, options.alternate);
    for (let round = 0; round < options.rounds; round++) {
      const index = processIndex * 2 + round;
      const order = orderFor(group, index);
      if (options.alternate) order.reverse();
      for (const [position, entry] of order.entries()) {
        const name = `${entry.scenarioId}::${entry.implementation}`;
        const window = measureWindow(name, entry.fn, entry.batchSize, options);
        entry.rounds.push({...window, timerOverheadMs, position, processIndex, round: index});
      }
    }
  }
  return groups.flat().map(summarize);
};

export const combineProcesses = (runs) => {
  const first = runs[0];
  for (const rows of runs) {
    if (
      rows.length !== first.length ||
      rows.some(
        (row, i) =>
          row.scenarioId !== first[i].scenarioId ||
          row.implementation !== first[i].implementation ||
          row.batchSize !== first[i].batchSize,
      )
    ) {
      throw new Error("Mismatched task registries across processes");
    }
  }
  return first.map((entry, i) =>
    summarize({
      ...entry,
      priming: runs.flatMap((rows) => rows[i].priming),
      rounds: runs.flatMap((rows) => rows[i].rounds),
    }),
  );
};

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

const measureSuite = async (options, versions, duplicateDir) => {
  const {variants, utilities} = await loadImplementations(versions, duplicateDir);
  const isVariants = options.suite === "variants";
  const adapters = isVariants ? variants.map(createAdapter) : utilities.map(createUtilityAdapter);
  const results = [];
  let parity;
  if (isVariants) {
    equalizeConfigShapeExposure(adapters);
    assertEquivalentOutputs(adapters);
    const normal = scenarios.filter((row) => row.id !== customMerge);
    const isolated = scenarios.filter((row) => row.id === customMerge);
    results.push(...runScenarioGroup(normal, adapters, options));
    results.push(...runScenarioGroup(isolated, adapters, options));
    if (!hasRetainedResult()) throw new Error("Variant results were not retained");
  } else {
    assertEquivalentUtilityOutputs(adapters);
    results.push(...runScenarioGroup(utilityScenarios, adapters, options));
    if (!hasRetainedUtilityResult()) throw new Error("Utility results were not retained");
    // The differential corpus must never warm the measured argument caches.
    parity = checkMergeParity(
      utilities.find((item) => item.id === "tv").module,
      utilities.find((item) => item.id === "cn").module,
    );
  }

  return {
    results,
    parity,
    versions: Object.fromEntries(
      [...variants, ...utilities].map((item) => [item.id, item.version]),
    ),
    entrySizes: Object.fromEntries(
      variants.filter((item) => item.entrySize).map((item) => [item.id, item.entrySize]),
    ),
  };
};

const printSuite = (suite, report, options) => {
  const variants = suite === "variants";
  const results = report[suite];
  const other = variants ? "cva" : "cn";
  const selected = selectedRows(variants ? scenarios : utilityScenarios, options);
  const baseline = options.control ? "duplicate" : "released";
  const columns = [
    {type: "ops", id: "tv", header: "tv ops/s"},
    {type: "ops", id: "released", header: baseline + " ops/s"},
    {type: "delta", left: "tv", right: "released", header: "tv vs " + baseline},
    {type: "ops", id: other, header: other + " ops/s"},
    {type: "delta", left: "tv", right: other, header: "tv vs " + other},
  ];
  const rows = createComparisonRows(selected, results, columns, hideVerdicts(options));
  printSummary(variants ? "Variants" : "Utilities", results, options);
  console.log(deltaNote);
  console.log(renderBoxTable(rows, {styles: deltaStyles, boldHeaders: true, color}));
  console.log(
    `tv ${report.versions.tv} · ${baseline} ${report.versions.released} · ${other} ${report.versions[other]} · ! timing warning`,
  );
  if (report.parity && !variants) console.log("Merge parity", report.parity);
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

const saveReport = (filePath, report) => {
  writeFileSync(filePath, JSON.stringify(report, null, 2) + "\n", {
    flag: report.partial || !standardSettings(report.options) ? "wx" : "w",
  });
  console.log(`${color("Benchmark results written to", colors.dim)} ${filePath}`);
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
        changePercent: (repeat.hz / row.hz - 1) * 100,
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
const dist = path.resolve(import.meta.dirname, "../dist");
const buildDigest = (dir = dist) => {
  const hash = createHash("sha256");
  for (const file of readdirSync(dir)
    .filter((name) => name.endsWith(".js"))
    .sort()) {
    hash.update(file).update(readFileSync(path.join(dir, file)));
  }
  return hash.digest("hex");
};

// Pass a small immutable setup over stdin. Workers only emit JSON.
const childSuite = (options, versions, duplicateDir, processIndex) => {
  const rounds = Math.min(2, options.rounds - processIndex * 2);
  const args = [
    "--expose-gc",
    import.meta.filename,
    ...suiteArgs(options.suite, {...options, rounds}),
  ];
  const output = execFileSync(process.execPath, args, {
    encoding: "utf8",
    stdio: ["pipe", "pipe", "inherit"],
    input: JSON.stringify({versions, duplicateDir, processIndex}),
    env: {...process.env, TAILWIND_VARIANTS_MEASURE_CHILD: "1"},
  });
  return JSON.parse(output);
};

const collect = async (options, versions, duplicateDir) => {
  const report = {
    timestamp: new Date().toISOString(),
    commit: process.env.GITHUB_SHA ?? null,
    measurement,
    noiseThreshold,
    partial: Boolean(options.suite || options.control || !standardSettings(options)),
    options: {
      suite: options.suite ?? "all",
      scenarios: options.scenarios,
      time: options.time,
      warmupTime: options.warmupTime,
      rounds: options.rounds,
      quick: options.quick,
      alternate: Boolean(options.alternate),
      control: Boolean(options.control),
    },
    variants: [],
    utilities: [],
    comparisons: [],
  };
  for (const suite of options.suite ? [options.suite] : ["variants", "utilities"]) {
    const runs = [];
    const count = Math.ceil(options.rounds / 2);
    const local = options.suite && !options.aa && count === 1;
    for (let i = 0; i < count; i++) {
      console.log(
        `${suite}${modeNote(options)} · process ${i + 1}/${count} · ${options.time}ms measure, ${options.warmupTime}ms warmup`,
      );
      const run = local
        ? await measureSuite(options)
        : childSuite({...options, suite}, versions, duplicateDir, i);
      if (report.versions && JSON.stringify(run.versions) !== JSON.stringify(report.versions)) {
        throw new Error("Baseline versions changed between processes");
      }
      report.versions = run.versions;
      report.entrySizes = run.entrySizes;
      if (run.parity) report.parity = run.parity;
      runs.push(run.results);
    }
    if (suite === "variants") {
      printEntrySizes(
        Object.entries(report.entrySizes).map(([label, entrySize]) => ({label, entrySize})),
      );
    }
    const rows = combineProcesses(runs);
    report[suite] = rows;
    for (const left of rows.filter((row) => row.implementation === "tv")) {
      for (const right of rows.filter(
        (row) => row.implementation !== "tv" && row.scenarioId === left.scenarioId,
      )) {
        report.comparisons.push({
          suite,
          scenarioId: left.scenarioId,
          reference: right.implementation,
          ...compare(left, right),
          ...(hideVerdicts(options) ? {status: "diagnostic"} : {}),
        });
      }
    }
    printSuite(suite, report, options);
  }
  return report;
};

export const runBenchmarks = async (options) => {
  const start = performance.now();
  const full = !options.suite && !options.control && standardSettings(options);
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

  validateScenarioRegistries();
  const local = options.suite && !options.aa && options.rounds <= 2;
  if (local && !globalThis.gc)
    console.warn("Local diagnostic without --expose-gc: skipping forced GC.");
  const versions = local ? undefined : resolveLatestVersions();
  const digest = local ? undefined : buildDigest();
  const measure = async (temp) => {
    const first = await collect(options, versions, temp);
    const report = options.aa
      ? compareRepeat(first, await collect(options, versions, temp))
      : first;
    if (digest && digest !== buildDigest()) throw new Error("dist changed between benchmark runs.");
    report.buildDigest = digest;
    report.wallMs = performance.now() - start;
    if (options.aa) {
      console.log(`A/A drift in current TV throughput (second run vs first)${modeNote(options)}`);
      console.table(report.drift);
    }
    if (jsonPath) saveReport(jsonPath, report);
    return report;
  };
  return options.control ? withDuplicate(measure) : measure();
};

const withDuplicate = async (run) => {
  const temp = mkdtempSync(path.join(os.tmpdir(), "tv-aa-"));
  try {
    cpSync(dist, temp, {recursive: true});
    writeFileSync(path.join(temp, "package.json"), '{"type":"module"}');
    if (buildDigest(temp) !== buildDigest()) throw new Error("A/A build copy differs");
    return await run(temp);
  } finally {
    rmSync(temp, {force: true, recursive: true});
  }
};

if (process.argv[1] && path.resolve(process.argv[1]) === import.meta.filename) {
  const options = parseRunArgs(process.argv.slice(2));
  if (process.env.TAILWIND_VARIANTS_MEASURE_CHILD === "1") {
    const {versions, duplicateDir, processIndex} = JSON.parse(readFileSync(0, "utf8"));
    const result = await measureSuite({...options, processIndex}, versions, duplicateDir);
    process.stdout.write(JSON.stringify(result));
  } else {
    await runBenchmarks(options);
  }
}
