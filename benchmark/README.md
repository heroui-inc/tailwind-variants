# Benchmark suite

This suite measures the built package, not source files. It separates one-time component
construction from repeated invocation and from complete create-and-call lifecycle workloads.
The structure follows the useful parts of CVA's benchmark system while adding TV-specific
coverage for slots, `extend` (single and multi-parent), custom Tailwind Merge configuration,
and `cnMerge`.

Use the full suite for PR comparisons. Confirm a direction on the same machine
before drawing conclusions. Check the individual processes for rows marked `review`.

## Commands

```sh
# Full current TV versus released TV versus CVA run
pnpm benchmark

# Fast smoke run (not suitable for performance claims)
pnpm benchmark --quick

# Write machine-readable results for cross-run comparison
BENCHMARK_RESULTS_PATH=benchmark-results.json pnpm benchmark
```

`--quick` uses 100 ms measure / 50 ms warmup / a single round, drops the faster/slower verdicts
from the delta columns, and flags the run as `[UNRELIABLE]` in the output. Quick runs are for
iteration and CI smoke checks only, never for claims.

Explicit `--time <ms>`, `--warmup <ms>` and `--rounds <n>` override the defaults in any
argument order, including with `--quick`. The quick warning still applies.

### Focused runs

Use exact IDs from [variants](./metadata.mjs) or [utilities](./utility-metadata.mjs).
For repeated measurements of the same build, run `pnpm build` once and then use
`node --expose-gc benchmark/run.mjs` in place of `pnpm benchmark`.

```sh
pnpm benchmark --suite variants --scenario invocation/null-default
pnpm benchmark --suite variants --scenario invocation/compound-retarget,invocation/compound-class-edit
pnpm benchmark --suite utilities --scenario utilities/cn-stable-args,utilities/cn-merge
```

- Pass one comma-separated list. The suite disambiguates IDs such as `utilities/cn-merge`.
  Unknown or empty IDs fail before package lookup. Repeated IDs run once in suite order.
- Filtering skips timing only. Setup checks, capability gates and the selected suite's
  equivalence checks still run. Custom merge stays last. Utilities still run merge parity
  after timing. The optional interop suite runs as a whole.
- The terminal marks the run `[PARTIAL]` and omits verdicts. JSON sets `partial: true`
  and records the selection in `options.scenarios`. Use an unused `--json-out` path.
  Focused runs ignore `BENCHMARK_RESULTS_PATH` to protect the full report.
- Compare only matching selections, timing settings, order and measurement versions.
  Skipping measurements changes JIT and heap history. Use the full default command
  on the final candidate for PR results.

### Repeatability and order

```sh
pnpm benchmark --suite variants --scenario invocation/null-default --aa --json-out /tmp/tv-aa.json
pnpm benchmark --suite variants --scenario invocation/extend-multi --control
pnpm benchmark --suite variants --scenario invocation/compound-retarget --alternate --rounds 4
```

`--aa` repeats the focused selection twice, using independent processes. Keep the
build unchanged. The runner checks a digest of the built JavaScript around both runs.
The JSON contains both reports in `runs` and the change in current TV throughput
(second relative to first) in `drift[].changePercent`. Repeat pairs before interpreting
a small change. Within-window error cannot measure process-to-process drift.

`--control` places a byte-identical copy of the current build in the release
slot with separate module instances and caches. Use it on a focused selection
or both suites with default settings. Compare the two TV columns. A difference
here can come from execution order or measurement noise even with identical
code. A focused run cannot reproduce the entire suite's JIT and cache history.
JSON retains the `released` key and marks these reports `options.control: true`
and `partial: true`. They cannot overwrite a normal results file.

`--alternate` reverses each scheduled order, including the first. By default each
process already runs opposing orders. Use matching settings for repeat runs.

When a release lacks a capability such as explicit null, the released cell stays blank.
For a local comparison, use identical harnesses, dependencies and selections for the base
and candidate builds. Measure fresh processes in base, candidate, candidate, base order.
Label this comparison with the base commit. Report only absolute throughput if neither
reference can execute the workload correctly.

### Published baselines

Each standard invocation resolves the latest published `tailwind-variants`,
`class-variance-authority` and `cn` (shadcn-ui/cn) once. All workers use
the same versions and verify the installed packages in the temporary cache. The full
command runs the following suites in order.

### Suite 1 · variants

- `tv`: the package built from the current checkout.
- `tv(released-{version})`: the latest `tailwind-variants` published to npm.
- `cva({version})`: the latest `class-variance-authority` published to npm.

### Suite 2 · utilities (`cx` / `cn` vs shadcn-ui/cn)

Compares equivalent class-utility APIs:

| Scenario (id)                                                | TV / released                                     | shadcn-ui/cn |
| ------------------------------------------------------------ | ------------------------------------------------- | ------------ |
| cx / clsx (mixed) (`utilities/join-mixed`)                   | `cx` (normalizing join)                           | `clsx`       |
| cx / twJoin (strings) (`utilities/join-tokens`)              | `cx` (normalizing join)                           | `twJoin`     |
| twJoin / twJoin (`utilities/tw-join`)                        | `twJoin`                                          | `twJoin`     |
| cn / cn (`utilities/merge`)                                  | `cn`                                              | `cn`         |
| cn / cn (stable args) (`utilities/cn-stable-args`)           | `cn(base, cond && extra, className)`              | same         |
| cn / cn (new arbitrary) (`utilities/cn-arbitrary-arg`)       | `cn(base, cond && extra, "w-[<n>px]")`            | same         |
| cn / cn (interpolated arg) (`utilities/cn-interpolated-arg`) | `cn(base, "translate-x-[<n>px]")`, n cycles 0–511 | same         |
| cnMerge (`utilities/cn-merge`)                               | `cnMerge`                                         | —            |
| twMerge / twMerge (`utilities/tw-merge`)                     | `twMerge`                                         | `twMerge`    |

The two `cx` rows measure a different API shape: `cx` normalizes whitespace, keeps a numeric
`0`, and accepts objects. The `cn` column is the published shadcn-ui/cn package. The `twJoin`
and `twMerge` rows are like-for-like against it.

Utility validation runs each shared input once, in the same order for every implementation
that supports it. A repeated `cn` call can populate the argument cache and teach it which
arguments to expect next. Unequal validation histories can therefore change the cost of
repeated calls even after warmup.

The npm registry must be reachable even when packages are already cached, so the cache cannot
silently turn a stale release into the baseline.

The headline rate is total logical operations divided by total measured time. A
positive delta means higher TV throughput. Compute each process's contrast by averaging
the two log throughput ratios (TV over reference), take the median of the three
process means and convert back with `100 * expm1(median)`. This paired delta can differ
from the ratio of the displayed rates. Report both throughputs, paired delta and
baseline version. Time changes are reciprocal. For example, 100 to 125 ops/s is +25%
throughput and 10 to 8 ms/op is −20% time.

The ±5% band is a practical comparison threshold. It has no statistical
significance guarantee. Read the labels as follows.

- `noise` means all three paired process deltas fall within ±5%.
- `faster` or `slower` requires all three to exceed 5% in the same direction.
  To compare ratios consistently across libraries, the largest process
  throughput ratio divided by the smallest must also stay within 1.05 / 0.95.
  For example, ratios of 4.0× and 4.2× differ by 5% in relative terms.
- `review` means the processes disagree, the ratios vary too widely, the
  schedule is incomplete or timing is unreliable. The table shows the reason.
  For example, `review (spread)` means the direction agrees but its magnitude
  varies too much. Inspect `comparisons[].reason` and `processDeltas` in JSON.

A `!` marks a timer warning or an unbatched operation under 1 µs. Tinybench
can report `zero-mad` when many positive durations are identical. Keep those
windows in the calculation. Accept a label only if the affected batches average
at least 1 µs each, two other processes have clean pairs and all three meet
the same rule above. Other timer issues require review. Use `NO_COLOR=1` to
disable ANSI.

## Measurement rules

- Current and released TV are imported from their built `dist/index.js` entry points.
- Current and released TV use the same installed Tailwind Merge version.
- CVA receives equivalent no-slots workloads; Tailwind Merge is applied outside CVA when
  comparing merge-enabled workloads.
- Equivalent workloads must produce identical output before measurement starts.
- Adapter-only configuration normalization happens before timing starts.
- Component construction never occurs inside an invocation-only scenario.
- Lifecycle scenarios deliberately include both construction and invocation.
- Variant-matrix throughput is batches per second, with five calls in each batch.
- "Invoke hot" (`invocation/hot-same-props`) and "Invoke slots hot" (`invocation/slots-hot`)
  call a pre-created component with one stable props object.
- `lifecycle/slots` passes a fresh `{}` to the parent. `lifecycle/slots-omitted`
  omits the argument. Both create a recipe, invoke the parent once and read base,
  icon and label. The pair isolates the cost of handling empty props.
- "Override slot variants" (`invocation/slot-overrides`) measures two slot calls per batch on
  a held parent result. The base overrides all three axes. The icon changes size and disabled
  while inheriting the parent's intent through an explicit `undefined`.
  `invocation/slot-overrides-many` repeats those calls with 32 additional
  `compoundSlots` rules targeting only the label. Their target lists remain
  mutable. Both rows must return identical base and icon classes.
- "Invoke null vs default" (`invocation/null-default`) alternates an explicit `null` and an
  omitted prop in each two-call batch. Only builds that keep their outputs distinct after
  warmup participate. Older builds can incorrectly reuse the default classes.
- "Invoke hot + new className" (`invocation/hot-fresh-classname`) passes a new `className`
  string with the same text on every call, the React render shape.
- "Invoke SSR (unique className)" (`invocation/unique-classname`) passes a never-repeating
  `className` on each of five calls per batch. Before timing, validation evaluates the
  same override samples once per implementation and reuses the outputs for both comparisons.
  Repeating a sample admits it to the override cache and changes the cost of later misses.
- "Invoke SSR (warm override cache)" (`invocation/unique-classname-warm`) uses the same
  five-call batch after applying one recurring override twice per core. A separate base class
  keeps this setup from populating the original SSR row's cache.
- "Invoke compound-heavy" (`invocation/compounds-heavy`) runs a recipe with twelve compound
  variants.
- "Invoke lite + injected twMerge" (`invocation/lite-inject`) runs the lite entry with this
  build's own `twMerge` injected. Builds whose lite entry ignores the function (3.3.1) skip it.
- Every row has a stable `id` (`category/slug`). Names may change, ids and row order do not, so
  JSON output and compare scripts key on `scenarioId`.
- Every run prints the default entry's min+gzip size for the current build and the released
  baseline, and writes it to JSON under `entrySizes`. `src/__tests__/entries.test.ts` fails when
  the entry grows past its budget or pulls in the table compiler.
- Scenarios that pass `twMergeConfig` run through `dist/config-entry.js` when the build has it;
  older builds serve them from `dist/index.js`.
- TV-only features are not presented as direct CVA comparisons.
- Each suite uses three fresh sequential processes with two rounds each. A three-way
  comparison runs ABC/CBA, BCA/ACB and CAB/BAC. Two implementations run in both
  orders per process. Each scenario finishes both rounds before the next one starts.
  Task state persists within each process, including counters,
  alternating props and cache mutations.
- With warmup enabled, standard workers prime each selected task with two
  opposing 10 ms windows before the first scored round. This reduces bias from
  running one module first at a shared call site. They use the same live closures
  and separate `priming` records. The rates and verdicts exclude these windows.
  Quick mode and zero warmup skip priming.
- A fresh Tinybench task uses explicit synchronous execution, 75 ms warmup, forced
  GC with `--expose-gc`, then 150 ms of measurement (minimum 64 samples). Registering
  a callback must never probe it.
- The [batch table](./measurement.mjs) fixes the same loop count for every
  implementation in a scenario. Missing entries use 1. A logical operation is a
  complete original task callback, including any five-call matrix or two-slot unit.
  Warmup is excluded. No runtime batch tuning or per-call clock subtraction occurs.
- Tinybench uses `performanceNow`. Its overhead estimate after 8,192 warmup pairs
  and observed resolution are diagnostics. The median latency RME describes
  individual windows, not uncertainty in a paired comparison. Repeat the full run
  on the same machine to investigate changes.
- Before measurement, every TV module is warmed with the same set of config shapes
  (`equalizeConfigShapeExposure`), using array extend when supported and a single-parent
  extend otherwise. V8 type feedback is process-global, so a module that runs extra
  capability-gated scenarios would otherwise be measured with megamorphic inline caches
  while the other module keeps faster monomorphic ones — an asymmetry that showed up as a
  spurious 25-35% construction "regression" for the current build.
- Custom Tailwind Merge configuration runs in a separate final phase because TV's merger cache
  is process-global.

## Compound cache

The four `invocation/compound-{primitive,array,object,nested}` rows each measure one warm
component call and one base slot call. They use the same active condition and must all
produce `flex px-2` before timing. Only the representation of the compound class changes,
from a string to a string array, a flat slot object or a nested object with an array.
The nested case exercises the JSON fallback.

`invocation/compound-retarget` measures one in-place target change, one component call
and both slot calls. It checks that the class leaves the old slot and reaches the new one.
Releases that keep applying the class to the original slot show `—` for this row.

`invocation/compound-class-edit` changes only the class on a rule with fixed targets.
It measures one edit, one component call and both slot calls. The two rows distinguish
the cost of refreshing classes from the cost of moving a rule.

## Recurring overrides

`invocation/overrides-2` and `invocation/overrides-8` cycle through prebuilt batches of
five button calls. Each core sees the next override on each batch. Setup applies each
override twice and checks both results. `invocation/unique-classname-warm-two` warms
two overrides per core and then measures five unique calls per batch. Each scenario
uses its own base class to avoid sharing override entries with the other rows.

After `pnpm build`, run `node --expose-gc benchmark/override-retention.mjs` for a
separate retention check. It applies each new override twice to the same core and
interleaves a recurring value across cache rotations. The script checks every result
and reports heap changes from a warmed baseline after garbage collection. Compare
the trend across checkpoints in fresh processes. These figures include the merge
engine and Node runtime and have no fixed pass/fail threshold.

## Multi-parent `extend`

Multi-extend folds parents at **definition time** only. The per-call / invocation path is the
same flattened recipe as a single-parent or chained `extend`.

| Scenario                    | What it measures                               |
| --------------------------- | ---------------------------------------------- |
| `composition/extend-multi`  | Create three mixins + compose + one call       |
| `construction/extend-multi` | Definition-time compose only                   |
| `invocation/extend-multi`   | Pre-created recipe, five-call batch (hot path) |

These scenarios use `extend: [a, b, c]`, so only implementations that actually support array
extend are measured. Support is probed at load time (`capabilities.mjs`) — never inferred from
version numbers, which cannot be anticipated for future releases — and the probe verifies the
output, because older versions silently ignore an `extend` array instead of throwing.

The released column stays blank when the release lacks array support. Parent
folding happens at definition time. Investigate differences on invocation
separately from the cost of construction or composition.

## Pull request automation

Pull requests that change runtime sources, benchmark code, build configuration, or dependency
manifests run the full suite. The result table is visible in the workflow log.

Pass `--json-out <path>` for machine-readable results. Only the default full run
honors `BENCHMARK_RESULTS_PATH` and can replace an existing report. For a single suite,
quick mode, alternate order or custom timings, choose a fresh output file. All standalone
suites and nonstandard combined runs are marked partial. Quick, custom, alternate
and scenario-filtered runs have `diagnostic` comparisons. When comparing builds,
match `measurement` (version, benchmark source digest, Tinybench, timer and Node),
`options` and reference versions. The digest identifies the measurement code,
so start a new results series after changing that code.

Standard reports include `partial`, `versions`, `entrySizes`, `noiseThreshold`,
`timestamp`, `commit`, `wallMs` (runner only), `variants`, `utilities`, `comparisons`
and utility `parity` where applicable. The parent checks `buildDigest` across
workers. Key rows by suite, `scenarioId` and `implementation`.

`hz` and `rawHz` are identical. Each row includes `nsPerOp`, `batchSize`,
`logicalOperations`, `rme`, `timerOverheadMs` and `timerLimited`. Ordered `rounds`
include process, round, implementation position, batch sample count, logical
operations, measured and wall time, latency, RME and rate. Raw individual samples
are discarded. `comparisons` records each reference's `processDeltas`, paired
`delta`, `timerLimited`, `status` and any review `reason`.

## Optional interop suite

Run this separately from the two standard suites. It uses the same temporary
npm cache and published reference packages, without adding an application dependency.
Use the repository's pinned Node version. Build once before direct Node commands.

```sh
pnpm build
node --expose-gc benchmark/run.mjs --suite interop --json-out /tmp/interop.json
TV_INTEROP_REVERSE=1 node --expose-gc benchmark/run.mjs --suite interop --json-out /tmp/interop-reverse.json
node --expose-gc benchmark/override-retention.mjs
node --expose-gc benchmark/override-retention.mjs --lite-cn
```

This approximates [discussion #321](https://github.com/heroui-inc/tailwind-variants/discussions/321).
Each task invokes a prebuilt recipe 500 times. The table shows batches per second and
relative margin of error. JSON stores rates in `results[].hz`, measurement metadata, implementation order, versions and
bundle sizes in bytes. This single-process diagnostic uses the same windows but cannot establish a
three-process verdict. Compare the current
default and injected paths against their respective released controls. Compare `lite-cn`
with `lite-tv` to separate external engine costs from function injection costs.

| Scenario under `interop/` | Batch |
| --- | --- |
| `lite-inject-cn` | Six variant axes, five sizes in rotation, no overrides |
| `stable-override` | One recurring `class` per size |
| `rotating-overrides` | Eight recurring classes per size, continuing across batches |
| `500-overrides` | 500 distinct classes, same set on every batch |
| `repeated-classname` | Fresh props and dynamically constructed `className`, repeating the same 500 texts |
| `unique-classname` | Fresh props and never-repeated `className` text including during warmup |
| `slots` | Five parent selections in rotation, three slot reads per selection |
| `slot-overrides` | Same three reads with a recurring base slot override |

The first four rows reuse prepared props. Compare the two dynamic rows to include the
same allocation and string construction in both the repeated and SSR cases.
Two full batches of every row must agree across all builds before timing. Validation and
timing load distinct module instances to avoid warming the measured caches. Run the heap
diagnostics in fresh processes. Heap deltas are observations, not timing or pass thresholds.

The size fixtures bundle two consumer exports (`tv`, `cn`) as minified production ESM.
The timed builds are current and released TV with their own defaults, current and released
Lite with the external merger, and current Lite with TV's own merger. Three extra fixtures
measure size and verify outputs only. `mixed` imports TV and the separate cn package,
`tv-merge` sources cn from TV's merge entry, and `lite-project` uses cn/engine with tables
compiled from the fixture and a small safelist. The latter estimates a narrow project's
size. Dynamic and third-party classes outside the fixture can require more groups.

## Merge compatibility

The default utilities suite runs a differential check after timing and includes its
`parity` counts in JSON. Vitest uses the installed tailwind-merge reference offline.
The benchmark also uses published cn. The 45 ordered tokens run against each other
unmodified and with two variant prefixes (6,075 pairs). Unknown differences fail.

- Required agreement covers both merge methods, with separate checks for nested arrays,
  objects, modifiers, Unicode whitespace, custom spacing, groups and prefixes.
- TV treats unlabeled non-numeric font values as families and preserves lone numeric
  zero. The matrix checks the precise alternative outputs and counts differences
  against cn. A future upstream fix can reduce the counts.
- Plain font sizes must override earlier leading, as in tailwind-merge 3.7.3.
  Legacy `bg-gradient-to-*` follows the background color group as in cn 0.5.2.
- Separate fixtures pin both reference outputs where cn 0.5.2 and tailwind-merge
  3.7.3 differ on truncation, transform boxes, translation, arbitrary mask angles,
  and font-relative lengths. TV follows cn on these inputs.
