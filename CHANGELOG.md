# [4.2.2](https://github.com/heroui-inc/tailwind-variants/compare/v4.2.1...v4.2.2) (2026-12-29)

### 🐛 Fixes

- Slot functions now drop a variant when they receive `null`, matching the parent, while `undefined` still falls back to the parent value or default ([#336](https://github.com/heroui-inc/tailwind-variants/pull/336), [#337](https://github.com/heroui-inc/tailwind-variants/pull/337))
- Explicit `null` and an omitted prop no longer share a cache entry when the variant default is `null`
- A getter or custom merge function that renders again no longer lets an outer render overwrite a newer cache entry
- Overriding a variant on a previously returned slot reads the current compound classes and slot targets, and debug traces use the same matching logic

# [4.2.1](https://github.com/heroui-inc/tailwind-variants/compare/v4.2.0...v4.2.1) (2026-12-25)

### 🐛 Fixes

- `createTwMerge` and `createTailwindMerge` now use a complete merge config as given instead of merging removed groups or conflicts back from the defaults ([#334](https://github.com/heroui-inc/tailwind-variants/pull/334), [#335](https://github.com/heroui-inc/tailwind-variants/pull/335))
- `createTwMerge` classifies an object as complete only when all five required fields are own properties with valid types, so partial/flat extensions and arrays continue to extend the defaults
- `extendTailwindMerge` always treats object inputs as extensions, matching `tailwind-merge`
- `createTailwindMerge` recompiles on every call so transforms mutating a shared base config never return a stale merger, and treats non-complete factory objects as extensions

# [4.2.0](https://github.com/heroui-inc/tailwind-variants/compare/v4.1.0...v4.2.0) (2026-12-23)

### ✨ Features

- `createTwMerge` and `extendTailwindMerge` accept optional type parameters for extra class group and theme ids

### ⚡ Performance

- smaller compound value checks on the common cache path ([#329](https://github.com/heroui-inc/tailwind-variants/pull/329))
- the first recurring override is cached per core
- one shared join adapter for injected merge functions

### 🐛 Fixes

- built-in merge rules aligned with cn 0.5.2, so legacy `bg-gradient-to-*` conflicts with background colors and no longer conflicts with `bg-linear-to-*`, other background images, or `bg-none`
- a child's own `base` wins when `extend` adds slots to a parent without slots ([#332](https://github.com/heroui-inc/tailwind-variants/pull/332))
- slots named after prototype members, such as `constructor`, `toString`, or `__proto__`, return only the classes you define ([#333](https://github.com/heroui-inc/tailwind-variants/pull/333))
- editing the `slots` list of an existing `compoundSlots` rule after the first call takes effect on the next parent call
- `createTwMerge()` and `extendTailwindMerge()` without a config return the default merge instead of throwing
- benchmark: interop suite and merge parity checks

# [4.1.0](https://github.com/heroui-inc/tailwind-variants/compare/v4.0.2...v4.1.0) (2026-11-26)

### ✨ Features

- `defineVariants` helper exported from `.`, `/lite`, and `/config` for defining typed options outside `tv()` and reading them with `VariantProps` ([#325](https://github.com/heroui-inc/tailwind-variants/issues/325), [#326](https://github.com/heroui-inc/tailwind-variants/pull/326))

### ⚡ Performance

- props cache keyed strictly on variant axes and compound condition keys so pass-through props (`id`, `aria-label`, `onClick`, `children`) hit the cache instead of busting or serializing ([#327](https://github.com/heroui-inc/tailwind-variants/pull/327))
- string fast path for compound variant matching

### 🐛 Fixes

- cold and cached calls agree on compound matching (`false`/`"false"` match `null` or omitted prop with no default; `1` matches `"1"`) and prototype-named variants
- cached slot results copy effective props so later mutations do not leak into slot overrides
- cache-key collisions (`null`/`"null"`, `NaN`/`"NaN"`, arrays/objects) and in-place compound default mutations refreshing static results

# [4.0.2](https://github.com/heroui-inc/tailwind-variants/compare/v4.0.1...v4.0.2) (2026-11-10)

### 🐛 Fixes

- types: `compoundVariants` checks stay linear on TS 5.7+ with many entries ([#322](https://github.com/heroui-inc/tailwind-variants/issues/322))

# [4.0.1](https://github.com/heroui-inc/tailwind-variants/compare/v4.0.0...v4.0.1) (2026-10-31)

### 🐛 Fixes

- numeric variant keys accepted as numbers in props and `VariantProps` ([#318](https://github.com/heroui-inc/tailwind-variants/issues/318))
- benchmark: released lite-inject comparison

# [4.0.0](https://github.com/heroui-inc/tailwind-variants/compare/v3.3.1...v4.0.0) (2026-10-30)

### ✨ Features

- compiled merge tables; default entry exports `twMerge`, `twJoin`, and `clsx`
- `tailwind-variants/merge`: merger without `tv`
- `tailwind-variants/config`: `twMergeConfig` and `extendTailwindMerge` / `createTailwindMerge` / `createTwMerge` / `fromTheme` / `validators` / `mergeConfigs` / `getDefaultConfig`
- multi-extend via `extend: [a, b, c]` ([#297](https://github.com/heroui-inc/tailwind-variants/issues/297))
- empty class lists return `""` ([#289](https://github.com/heroui-inc/tailwind-variants/issues/289))
- array compound / variant classes apply to the base slot ([#263](https://github.com/heroui-inc/tailwind-variants/pull/263))
- experimental `debug` mode
- inject `twMerge` from `tailwind-variants/lite` ([#307](https://github.com/heroui-inc/tailwind-variants/issues/307))
- `cacheSize` and `prefix` on the default tables

### ⚡ Performance

- hot `tv()` about 3.5× vs 3.3.1, over 6× with compound variants
- `cn()` about 2× vs 3.3.1 on join-and-merge, over 7× on interpolated arguments, about 2× on unique arbitrary values
- pre-merged static core; `class` / `className` cached by text
- compound variants kept out of cache keys ([#317](https://github.com/heroui-inc/tailwind-variants/pull/317))

### 🐛 Fixes

- unlabeled `font-[Inter]` is family, `font-[700]` is weight
- `contain-*`, `bg-gradient-to-*`, `bg-conic`, `columns-auto`, `max-h-none`, extra size scales
- debug reporter stripped when `NODE_ENV` is production
- `compoundSlots` no longer widens variant inference ([#316](https://github.com/heroui-inc/tailwind-variants/pull/316))

### 🚨 Breaking Changes

- **twMergeConfig:** `tailwind-variants/config` only; default entry throws
- **experimentalParseClassName:** removed
- **cn:** `cn("a", 0)` → `"a"`; `cn(0)` → `"0"`
- **empty lists:** `""` instead of `undefined`
- **types:** unknown variant / slot keys error
- **peers:** `tailwind-merge` and `tailwindcss` removed
- **lite:** function `twMerge` is called (3.3.1 treated it as `true`)
- **twMerge: false:** `cx` join; whitespace normalized at compile

### 🛠 Chores

- `pnpm compile-tables`
- isolated benchmark suites
- pkg.pr.new
- toolchain on Vitest 5, tsup 9, Biome 2.6, pnpm 12; audit clean ([#315](https://github.com/heroui-inc/tailwind-variants/pull/315))

See [.docs/migrations/v3-to-v4.md](./.docs/migrations/v3-to-v4.md).

## [3.3.1](https://github.com/heroui-inc/tailwind-variants/compare/v3.3.0...v3.3.1) (2026-08-03)

### Bug Fixes

- slots shared-state contamination ([#305](https://github.com/heroui-inc/tailwind-variants/issues/305)) ([8b7f0b6](https://github.com/heroui-inc/tailwind-variants/commit/8b7f0b664026ffadd5542cf509e79424cdacc93c))

# [3.3.0](https://github.com/heroui-inc/tailwind-variants/compare/v3.2.2...v3.3.0) (2026-07-26)

## [3.2.2](https://github.com/heroui-inc/tailwind-variants/compare/v3.2.1...v3.2.2) (2025-11-22)

## [3.2.1](https://github.com/heroui-inc/tailwind-variants/compare/v3.2.0...v3.2.1) (2025-11-22)

### Bug Fixes

- update cn function type and import cx from tailwind-variants/lite ([#285](https://github.com/heroui-inc/tailwind-variants/issues/285)) ([3a3afce](https://github.com/heroui-inc/tailwind-variants/commit/3a3afce7888a5f7594d4b6a206796bf7b5ac0a8d))

# [3.2.0](https://github.com/heroui-inc/tailwind-variants/compare/v3.1.1...v3.2.0) (2025-11-22)

### Bug Fixes

- export defaultConfig as value and remove responsiveVariants ([#284](https://github.com/heroui-inc/tailwind-variants/issues/284)) ([65ee73c](https://github.com/heroui-inc/tailwind-variants/commit/65ee73cc80eb1813d582ede6091f849fa572317e))
- make twMerge default to true in cn function ([#283](https://github.com/heroui-inc/tailwind-variants/issues/283)) ([1659aa7](https://github.com/heroui-inc/tailwind-variants/commit/1659aa7acccdc0a2ccdd4597a54c988866ca1d64))
- no longer minifyng the code ([#282](https://github.com/heroui-inc/tailwind-variants/issues/282)) ([34c62f4](https://github.com/heroui-inc/tailwind-variants/commit/34c62f48a72680b2cde9d06d9e1e64520db0c55b))

### Features

- add cx function and refactor cn to use tailwind-merge ([#278](https://github.com/heroui-inc/tailwind-variants/issues/278)) ([8ec5f6f](https://github.com/heroui-inc/tailwind-variants/commit/8ec5f6fbd0c808675838fb71a6e32e8a570159cf))

## [3.1.1](https://github.com/heroui-inc/tailwind-variants/compare/v3.1.0...v3.1.1) (2025-09-08)

### Bug Fixes

- use 'type' for type-only imports and specify file extensions ([#272](https://github.com/heroui-inc/tailwind-variants/issues/272)) ([58aa71e](https://github.com/heroui-inc/tailwind-variants/commit/58aa71eaf1e9d9cf4954fad786b3b8e9e36775ca))

# [3.1.0](https://github.com/heroui-inc/tailwind-variants/compare/v3.0.0...v3.1.0) (2025-08-25)

### Features

- export config types ([#267](https://github.com/heroui-inc/tailwind-variants/issues/267)) ([5fd06fa](https://github.com/heroui-inc/tailwind-variants/commit/5fd06face1211a63b85b782f8948bb543ef66c9b))

# [3.0.0](https://github.com/heroui-inc/tailwind-variants/compare/v2.1.0...v3.0.0) (2025-08-24)

### Features

- split tv into original and lite versions ([#264](https://github.com/heroui-inc/tailwind-variants/issues/264)) ([0eb65ba](https://github.com/heroui-inc/tailwind-variants/commit/0eb65bab81842f27dc9fc09c04f12eb2b5584cc9))

# [2.1.0](https://github.com/heroui-inc/tailwind-variants/compare/v2.0.1...v2.1.0) (2025-07-31)

### Features

- implement lazy loading for tailwind-merge module ([#257](https://github.com/heroui-inc/tailwind-variants/issues/257)) ([e80c23a](https://github.com/heroui-inc/tailwind-variants/commit/e80c23a4b585936f7b5fca2c5c383b8ddaa7d405))

## [2.0.1](https://github.com/heroui-inc/tailwind-variants/compare/v2.0.0...v2.0.1) (2025-07-28)

# [2.0.0](https://github.com/heroui-inc/tailwind-variants/compare/v1.0.0...v2.0.0) (2025-07-27)

# [2.0.0](https://github.com/heroui-inc/tailwind-variants/compare/v1.0.0...v2.0.0) (2025-07-27)

# Changelog

All notable changes to this project will be documented in this file. See [standard-version](https://github.com/conventional-changelog/standard-version) for commit guidelines.

## [2.0.0](https://github.com/heroui-inc/tailwind-variants/compare/v1.1.0...v2.0.0) (2025-07-27)

### ⚠ BREAKING CHANGES

- **deps:** tailwind-merge is now an optional peer dependency. Users who want Tailwind CSS conflict resolution must install it separately:
  ```bash
  npm install tailwind-merge
  ```

### Features

- **performance:** Significant performance optimizations (37-62% faster for most operations)
- **bundle:** Reduced bundle size from 5.8KB to 5.2KB (10% smaller)
- **deps:** Made tailwind-merge an optional peer dependency

### Performance Improvements

- Replaced array methods with for loops for better performance
- Optimized object property checks using `in` operator
- Improved `isEmptyObject` implementation
- Better `isEqual` implementation without JSON.stringify
- Reduced object allocations and temporary variables
- Cached regex patterns
- Streamlined string operations

For migration instructions, see the [v2 migration guide](./.docs/migrations/v1-to-v2.md).
