# Benchmark suite

This suite measures the built package, not source files. It separates one-time component
construction from repeated invocation and from complete create-and-call lifecycle workloads.
The structure follows the useful parts of CVA's benchmark system while adding TV-specific
coverage for slots, `extend` (single and multi-parent), custom Tailwind Merge configuration,
and `cnMerge`.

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

Additional flags:

- `--time <ms>` / `--warmup <ms>` override the per-task measure / warmup time.
- `--rounds <n>` overrides the number of measurement rounds per task (default 3); the median
  round is reported.

Each run queries npm for the latest published `tailwind-variants`,
`class-variance-authority`, and `cn` (shadcn-ui/cn), caches those exact packages in the system
temporary directory, and runs two suites in order:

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

Each suite prints a comparison table. Throughput uses compact human-readable units such as
`2.5M`, while relative margin of error and current-to-reference deltas remain visible. The summary
counts improvements and regressions against the released TV baseline. Terminal output uses green
for improvements, red for regressions, yellow for noise, and distinct colors for each implementation;
set `NO_COLOR=1` to disable ANSI colors.

Report the release version and both throughputs side by side. The displayed delta is
`(current ops/s / released ops/s - 1) × 100%`, so a positive number means higher throughput.
If reporting time per operation separately, label its units and compute the change from the
reciprocal rates. For example, 100 to 125 ops/s is +25% throughput and 10 to 8 ms/op is −20% time.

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
- "Override slot variants" (`invocation/slot-overrides`) measures two slot calls per batch on
  a held parent result. The base overrides all three axes. The icon changes size and disabled
  while inheriting the parent's intent through an explicit `undefined`.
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
- The default measurement is 1,000 ms after a 200 ms warmup, repeated for 3 rounds per
  task. The median round is reported, so a single noisy window (GC pause, scheduler jitter)
  cannot dominate the result.
- Each suite runs in its own child process (`--suite variants` / `--suite utilities`). The
  default run spawns both and prints only the tables. JSON is written only with
  `--json-out <path>` or `BENCHMARK_RESULTS_PATH`. Running both suites in one process let the
  variants suite depress the utilities rows through GC pressure.
- Each task runs in a fresh `Bench`, and a garbage collection is forced before every task
  (`node --expose-gc`). This isolates one measurement window from allocations left behind by
  the previous task.
- The timer overhead is calibrated with `calibrateTimerOverhead` and subtracted from each
  task's mean latency (the same correction as tinybench's `subtractTimerOverhead`, applied at
  the aggregate level). Subtracting per sample instead would clamp most samples to zero for
  tasks whose latency is close to the overhead, inflating reported throughput by orders of
  magnitude. The correction is only applied when a task's mean latency is comfortably above
  the overhead.
- Differences within ±5% should be treated as noise and confirmed with repeated runs on the
  same machine.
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

A released version without array extend is skipped for these scenarios and shows `—` in the
table; it gains a baseline automatically as soon as a released version ships the API. Expect:

- **invocation/\*** (including `extend-multi`): parity with released (noise). Parent folding runs
  only inside `tv({...})`, not on each component call.
- **composition/extend** (single parent): should stay within noise; single-parent still uses the
  parent recipe directly (no fold loop).
- **construction/extend-multi** / **composition/extend-multi**: array compose against a released
  build that supports it, or against current TV alone until then.

## Pull request automation

Pull requests that change runtime sources, benchmark code, build configuration, or dependency
manifests run the full suite. The result table is visible in the workflow log.

Pass `--json-out <path>` (or set `BENCHMARK_RESULTS_PATH` in CI) to emit machine-readable results as
`{timestamp, commit, options, noiseThreshold, versions, variants[], utilities[]}` for cross-run
comparison.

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
relative margin of error. JSON stores rates in `results[].hz`, the implementation order, versions and
bundle sizes in bytes. The timing and quick-mode rules above apply. Compare the current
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
