import type {
  AnyRecord,
  CompiledCompound,
  CompiledVariant,
  MergeAdapter,
  NormalizedOption,
  ResolvedOptions,
  RuntimeComponent,
  RuntimeResult,
} from "./types.js";

import {falsyToString} from "../utils.js";

import {
  CACHE_MISS,
  COMPOUNDS_UNCHANGED,
  COMPOUNDS_UNSAFE,
  type CompoundsGuard,
  type CompoundsState,
  createCompoundsGuard,
  createLazyOverrideMerge,
  createPropsCache,
  readOwn,
  resolvePropValue,
  UNCACHEABLE,
} from "./cache.js";
import {
  compileResolvedOptions,
  indexCompoundSlotsBySlot,
  invalidateCompoundClasses,
  normalizeClassValue,
  normalizeCompoundClasses,
  normalizeCompoundSlotClasses,
  normalizeVariantOption,
} from "./resolve-options.js";
import {setOwn} from "./set-own.js";

const EMPTY_ARRAY: never[] = [];

// Keep one idle list. Getters and merge callbacks can synchronously render
// another recipe, so a borrowed list must stay private until the merge returns.
let partsScratch: string[] | undefined = [];

const takeParts = () => {
  const list = partsScratch ?? [];

  partsScratch = undefined;

  return list;
};

// Keep the ordinary backing store but never pin a very large recipe's array.
// If collection or merging throws, the private list is simply abandoned.
const MAX_REUSABLE_PARTS = 256;

const mergeParts = (merge: MergeAdapter, list: string[], count: number): string => {
  const result = merge.parts(list, count);

  if (count <= MAX_REUSABLE_PARTS) {
    for (let i = 0; i < count; i++) list[i] = "";
    partsScratch = list;
  }

  return result;
};

export const getCompleteProps = (
  defaultVariants: AnyRecord,
  props?: AnyRecord,
  slotProps?: AnyRecord,
): AnyRecord => {
  const result: AnyRecord = Object.create(null);

  for (const key in defaultVariants) {
    result[key] = defaultVariants[key];
  }

  if (props) {
    for (const key in props) {
      if (props[key] !== undefined) result[key] = props[key];
    }
  }

  if (slotProps) {
    for (const key in slotProps) {
      if (slotProps[key] !== undefined) result[key] = slotProps[key];
    }
  }

  return result;
};

// Option key a variant value selects: false / "false" / "" / unset -> "false",
// true -> "true", 1 -> "1". Static props and the props cache compare by it.
const toOptionKey = (value: unknown): string => `${falsyToString(value) || "false"}`;

const isOptionValue = (value: unknown): boolean => {
  if (value == null) return true;

  const type = typeof value;

  return type === "string" || type === "boolean" || type === "number";
};

// Compound conditions compare primitives by option key, like variant lookup.
const matchesOptionValue = (expected: unknown, actual: unknown): boolean => {
  if (expected === actual) return true;
  // A non-empty string is its own option key, so two different ones never
  // match. Only "" normalizes (to "false"), so it takes the slow path.
  if (typeof expected === "string" && typeof actual === "string" && expected && actual) {
    return false;
  }

  return (
    isOptionValue(expected) &&
    isOptionValue(actual) &&
    toOptionKey(expected) === toOptionKey(actual)
  );
};

const matchesCompoundValue = (expected: any, actual: any): boolean => {
  if (!Array.isArray(expected)) return matchesOptionValue(expected, actual);

  for (let i = 0; i < expected.length; i++) {
    if (matchesOptionValue(expected[i], actual)) return true;
  }

  return false;
};

// Option key a variant resolves to when its prop is unset (its default).
const defaultOptionKey = (defaultVariants: AnyRecord, key: string): string =>
  toOptionKey(readOwn(defaultVariants, key));

// Normalized classes of the option a variant resolves to, or "" when nothing
// applies. Slot mode may return a per-slot map.
const getVariantValue = (
  variant: CompiledVariant,
  defaultVariants: AnyRecord,
  props: AnyRecord | undefined,
  slotProps: AnyRecord | undefined,
  slotMode: boolean,
): NormalizedOption => {
  if (variant.isEmpty) return "";

  const slotProp = readOwn(slotProps, variant.key);
  // Only `undefined` falls back to props, so a slot-level `null` drops the variant.
  const variantProp = slotProp !== undefined ? slotProp : readOwn(props, variant.key);

  if (variantProp === null) return "";

  const variantKey = falsyToString(variantProp);

  if (typeof variantKey === "object") return "";

  const key =
    variantKey != null ? variantKey : falsyToString(readOwn(defaultVariants, variant.key));
  const optionKey = (key || "false") as string;
  const raw = variant.values[optionKey];

  if (!raw) return "";
  // A string option is already normalized and keeps its identity for as long
  // as the recipe holds that instance, so the merge layer's argument cache can
  // hit on it directly. Only arrays and slot objects need a normalized copy.
  if (typeof raw === "string") return raw;

  // Same raw value as last time: reuse the normalized copy (stable identity).
  // A replaced value re-normalizes, so in-place option edits stay visible.
  const from = variant.normalizedFrom;

  if (from !== null && from[optionKey] === raw) return variant.normalized![optionKey]!;

  return normalizeVariantOption(variant, optionKey, raw, slotMode);
};

// Classes of a slot-mode option for one slot ("" when none).
const optionForSlot = (option: NormalizedOption, slotKey: string): string => {
  if (typeof option === "string") return slotKey === "base" ? option : "";

  return option[slotKey] ?? "";
};

// Compound conditions against the effective props, without building a props object.
export const matchesConditions = (
  compound: {conditionKeys: string[]; source: AnyRecord},
  defaultVariants: AnyRecord,
  props?: AnyRecord,
  slotProps?: AnyRecord,
): boolean => {
  const {conditionKeys, source} = compound;

  for (let i = 0; i < conditionKeys.length; i++) {
    const key = conditionKeys[i];

    if (
      !matchesCompoundValue(source[key], resolvePropValue(key, defaultVariants, props, slotProps))
    ) {
      return false;
    }
  }

  return true;
};

export const pushCompoundClassForSlot = (result: any[], slotKey: string, classValue: any): void => {
  if (typeof classValue === "string") {
    if (slotKey === "base") result.push(classValue);
  } else if (Array.isArray(classValue)) {
    if (slotKey === "base") result.push(...classValue);
  } else if (classValue && typeof classValue === "object" && Object.hasOwn(classValue, slotKey)) {
    result.push(classValue[slotKey]);
  }
};

// Append the normalized classes of every applicable variant (variants mode). Returns the new count.
export const pushVariantClasses = (
  list: string[],
  count: number,
  variants: CompiledVariant[],
  defaultVariants: AnyRecord,
  props?: AnyRecord,
  keyedOut?: Record<string, string> | null,
): number => {
  for (let i = 0; i < variants.length; i++) {
    const variant = variants[i];
    const value = getVariantValue(variant, defaultVariants, props, undefined, false) as string;

    if (value) {
      list[count++] = value;
      if (keyedOut) keyedOut[variant.key] = value;
    }
  }

  return count;
};

// Append the normalized classes of every applicable variant for one slot. Returns the new count.
export const pushVariantClassesBySlot = (
  list: string[],
  count: number,
  slotKey: string,
  variants: CompiledVariant[],
  defaultVariants: AnyRecord,
  props?: AnyRecord,
  slotProps?: AnyRecord,
  keyedOut?: Record<string, string> | null,
): number => {
  for (let i = 0; i < variants.length; i++) {
    const variant = variants[i];
    const value = optionForSlot(
      getVariantValue(variant, defaultVariants, props, slotProps, true),
      slotKey,
    );

    if (value) {
      list[count++] = value;
      if (keyedOut) keyedOut[variant.key] = value;
    }
  }

  return count;
};

// Flat recipes and compoundSlots both resolve a single class string per rule.
const pushCompoundClasses = (
  list: string[],
  count: number,
  compounds: CompiledCompound[],
  defaultVariants: AnyRecord,
  props?: AnyRecord,
  slotProps?: AnyRecord,
): number => {
  for (let i = 0; i < compounds.length; i++) {
    const compound = compounds[i];
    let classes = compound.classes;

    if (classes === "") continue;
    if (!matchesConditions(compound, defaultVariants, props, slotProps)) continue;
    // Normalized on first match only, so unused compounds cost nothing.
    if (classes === null) {
      const {revision} = compound;

      classes = normalizeCompoundClasses(compound.source);
      if (revision === compound.revision) compound.classes = classes;
    }
    if (classes) list[count++] = classes;
  }

  return count;
};

const pushCompoundVariantClassesBySlot = (
  list: string[],
  count: number,
  slotKey: string,
  compoundVariants: CompiledCompound[],
  defaultVariants: AnyRecord,
  props?: AnyRecord,
  slotProps?: AnyRecord,
): number => {
  for (let i = 0; i < compoundVariants.length; i++) {
    const compoundVariant = compoundVariants[i];
    let slotClasses = compoundVariant.slotClasses;

    if (slotClasses !== null && !slotClasses[slotKey]) continue;
    if (!matchesConditions(compoundVariant, defaultVariants, props, slotProps)) continue;
    // Normalized on first match only, so unused compounds cost nothing.
    if (slotClasses === null) {
      const {revision} = compoundVariant;

      slotClasses = normalizeCompoundSlotClasses(compoundVariant.source);
      if (revision === compoundVariant.revision) compoundVariant.slotClasses = slotClasses;
    }

    const classes = slotClasses[slotKey];

    if (classes) list[count++] = classes;
  }

  return count;
};

// How an invocation relates to the recipe's defaults.
const DYNAMIC = 0;
const STATIC = 1;
const STATIC_WITH_OVERRIDE = 2;

type PropsKind = typeof DYNAMIC | typeof STATIC | typeof STATIC_WITH_OVERRIDE;

// Compound condition keys, built on the first call that carries a key outside
// the variants or needs the props cache keys.
type ConditionKeys = Record<string, 1>;

const collectConditionKeys = (
  compoundVariants: CompiledCompound[],
  compoundSlots: CompiledCompound[],
): ConditionKeys => {
  const conditions: ConditionKeys = Object.create(null);

  for (let i = 0; i < compoundVariants.length; i++) {
    const keys = compoundVariants[i].conditionKeys;

    for (let j = 0; j < keys.length; j++) conditions[keys[j]] = 1;
  }
  for (let i = 0; i < compoundSlots.length; i++) {
    const keys = compoundSlots[i].conditionKeys;

    for (let j = 0; j < keys.length; j++) conditions[keys[j]] = 1;
  }

  return conditions;
};

// Prop keys that can change a recipe's classes: the variant axes plus the
// compound condition keys outside them.
const collectPropKeys = (variantKeys: string[], conditions: ConditionKeys): string[] => {
  const keys = variantKeys.slice();

  for (const key in conditions) {
    if (!keys.includes(key)) keys.push(key);
  }

  return keys;
};

// Own copy of the prop values passed for `keys`, taken at call time. A slot
// result recomputes slot overrides from it, so later edits of the caller's
// props object cannot reach a held (or cached) result. Defaults are not
// copied; they stay live like on every other path.
const snapshotProps = (props: AnyRecord | undefined, keys: string[]): AnyRecord | undefined => {
  if (props == null) return undefined;

  let snapshot: AnyRecord | undefined;

  for (let i = 0; i < keys.length; i++) {
    const value = readOwn(props, keys[i]);

    if (value !== undefined) (snapshot ??= Object.create(null))[keys[i]] = value;
  }

  return snapshot;
};

// Static props resolve exactly like no props at all: every declared variant is
// unset or equals its default, and no compound condition key is present. Keys
// that are neither variants nor conditions cannot change the classes and are
// ignored. A `class` / `className` override does not make props dynamic; it
// is merged onto the static core afterwards. Nothing is allocated here, and a
// plain string or boolean mismatch bails out on a single compare.
const classifyProps = (
  props: AnyRecord,
  variants: AnyRecord,
  defaultVariants: AnyRecord,
  getConditions: () => ConditionKeys,
): PropsKind => {
  let kind: PropsKind = STATIC;

  for (const key in props) {
    const value = props[key];

    if (key === "class" || key === "className") {
      if (value != null && value !== "") kind = STATIC_WITH_OVERRIDE;
      continue;
    }
    if (value === undefined) continue;
    if (readOwn(variants, key) === undefined) {
      if (getConditions()[key]) return DYNAMIC;
      continue;
    }

    // Explicit null drops the variant. A null default can still select "false".
    if (value === null) return DYNAMIC;

    const fallback = readOwn(defaultVariants, key);

    if (value === fallback) continue;

    const type = typeof value;

    if (type === typeof fallback && (type === "string" || type === "boolean")) {
      // same type, different value: only "" and a missing default can still
      // meet on the "false" option key, everything else is a real difference
      if (value !== "" && fallback !== "") return DYNAMIC;
    }

    if (typeof value === "object") return DYNAMIC;
    if (toOptionKey(value) !== toOptionKey(fallback)) return DYNAMIC;
  }

  return kind;
};

const createPlainResolver = (resolved: ResolvedOptions, merge: MergeAdapter): RuntimeComponent => {
  const {base, deferredError} = resolved;
  let core: string | typeof CACHE_MISS = CACHE_MISS;
  const mergeOverride = createLazyOverrideMerge(merge);

  return ((props?: AnyRecord): RuntimeResult => {
    if (deferredError) throw deferredError;

    if (core === CACHE_MISS) {
      const baseClasses = normalizeClassValue(base);

      const list = takeParts();

      list[0] = baseClasses;
      core = mergeParts(merge, list, baseClasses ? 1 : 0);
    }

    return mergeOverride(core, props);
  }) as RuntimeComponent;
};

type SlotsResult = Record<string, (slotProps?: AnyRecord) => string>;
type ClassComputer = (propsRef?: AnyRecord, slotProps?: AnyRecord) => string;

export const hasVariantOverride = (slotProps: AnyRecord): boolean => {
  for (const key in slotProps) {
    if (key !== "class" && key !== "className" && slotProps[key] !== undefined) return true;
  }

  return false;
};

// Flat and slotted recipes share one invalidation boundary. A nested render
// may replace the current caches while its caller is still producing a result.
const createRecipeResolver = (resolved: ResolvedOptions, merge: MergeAdapter): RuntimeComponent => {
  const {base, defaultVariants, slots, variantKeys, variants: variantMap} = resolved;

  const variants = resolved.compiledVariants!;
  const compoundVariants = resolved.compiledCompoundVariants!;
  const compoundSlots = resolved.compiledCompoundSlots!;
  const slotted = resolved.mode === "slots";
  const keys = slotted ? resolved.slotKeys! : EMPTY_ARRAY;
  const hasCompounds = compoundVariants.length > 0 || compoundSlots.length > 0;
  const mergeOverride = createLazyOverrideMerge(merge);
  let conditionKeys: ConditionKeys | null = null;
  let propKeys: string[] | null = null;
  let compoundsGuard: CompoundsGuard | null = null;
  let cold = true;
  let revision = 0;
  let cache: ReturnType<typeof createPropsCache<RuntimeResult>> | null = null;
  let staticResult: RuntimeResult | null = null;
  let staticSnapshot: unknown[] = EMPTY_ARRAY;
  let normalizing = 0;
  let baseClasses: string | undefined;

  const getConditionKeys = (): ConditionKeys =>
    (conditionKeys ??= collectConditionKeys(compoundVariants, compoundSlots));

  const getPropKeys = (): string[] =>
    (propKeys ??= collectPropKeys(variantKeys, getConditionKeys()));

  const createComputer = (slotKey?: string): ClassComputer => {
    let source: unknown;
    let slotClasses = "";
    let reading = false;

    return (props, slotProps) => {
      if (slotKey !== undefined && !reading) {
        const next = slots[slotKey];

        // A getter can call this same slot. Let that call use the last
        // completed value, but never memoize a partially built result.
        if (next !== source) {
          reading = true;
          normalizing++;
          try {
            slotClasses = normalizeClassValue(next);
            source = next;
          } finally {
            normalizing--;
            reading = false;
          }
        }
      }

      const classes = slotKey === undefined ? baseClasses : slotClasses;
      const list = takeParts();

      let count = 0;

      if (classes) list[count++] = classes;
      if (slotKey === undefined) {
        count = pushVariantClasses(list, count, variants, defaultVariants, props);
        if (compoundVariants.length) {
          count = pushCompoundClasses(list, count, compoundVariants, defaultVariants, props);
        }
      } else {
        count = pushVariantClassesBySlot(
          list,
          count,
          slotKey,
          variants,
          defaultVariants,
          props,
          slotProps,
        );
        if (hasCompounds) {
          count = pushCompoundVariantClassesBySlot(
            list,
            count,
            slotKey,
            compoundVariants,
            defaultVariants,
            props,
            slotProps,
          );
          count = pushCompoundClasses(
            list,
            count,
            resolved.compiledCompoundSlotsBySlot![slotKey] ?? EMPTY_ARRAY,
            defaultVariants,
            props,
            slotProps,
          );
        }
      }

      return mergeParts(merge, list, count);
    };
  };

  const createSlotsComputer = () => {
    const computers = keys.map((key) => createComputer(key));

    return (props?: AnyRecord): SlotsResult => {
      const result: SlotsResult = {};
      // Held slot functions keep the parent's values, not the caller's object.
      const values = snapshotProps(props, getPropKeys());

      resolved.debugSlotProps?.set(result, values);
      for (let i = 0; i < keys.length; i++) {
        const compute = computers[i];
        const core = compute(values);

        setOwn(result, keys[i], (slotProps?: AnyRecord) => {
          if (slotProps == null) return core;

          return mergeOverride(
            hasVariantOverride(slotProps) ? compute(values, slotProps) : core,
            slotProps,
          );
        });
      }

      return result;
    };
  };

  const compute = slotted ? createSlotsComputer() : createComputer();

  const invalidateCompounds = (state: CompoundsState): boolean => {
    revision++;
    cache = null;
    staticResult = null;
    invalidateCompoundClasses(compoundVariants, compoundSlots);
    if (slotted && compoundSlots.length) {
      // The guard has accepted new targets but the old index is still live.
      // A nested call must build its own consistent pair before caching.
      const start = revision;
      const guard = compoundsGuard;

      compoundsGuard = null;
      try {
        const index = indexCompoundSlotsBySlot(compoundSlots, resolved.compiledCompoundSlotsBySlot);

        if (start === revision) {
          resolved.compiledCompoundSlotsBySlot = index;
          compoundsGuard = guard;
        }
      } finally {
        // An interrupted or superseded build may have written partial targets.
        if (compoundsGuard !== guard) {
          for (const rule of compoundSlots) delete rule.targets;
        }
      }
    }

    return state !== COMPOUNDS_UNSAFE;
  };

  const syncCompounds = (): boolean => {
    const state = (compoundsGuard ??= createCompoundsGuard())(compoundVariants, compoundSlots);

    return state === COMPOUNDS_UNCHANGED || invalidateCompounds(state);
  };

  // One snapshot per static miss. Each axis contributes its default, option
  // key and raw option. Extra condition defaults and slot sources follow.
  // Keep the snapshot local across getters that may reenter this recipe.
  const isStaticFresh = (snapshot: unknown[], propNames: string[]): boolean => {
    let cursor = 0;

    for (let i = 0; i < variants.length; i++) {
      const variant = variants[i];

      if (defaultVariants[variant.key] !== snapshot[cursor++]) return false;
      const key = snapshot[cursor++] as string;
      const value = snapshot[cursor++];

      if (!variant.isEmpty && variant.values[key] !== value) return false;
    }
    for (let i = variants.length; i < propNames.length; i++) {
      if (defaultVariants[propNames[i]] !== snapshot[cursor++]) return false;
    }
    for (let i = 0; i < keys.length; i++) {
      if (slots[keys[i]] !== snapshot[cursor++]) return false;
    }

    return true;
  };

  const getStaticResult = (): RuntimeResult => {
    const start = revision;
    const previous = staticResult;

    if (previous !== null && isStaticFresh(staticSnapshot, propKeys!)) return previous;

    const result = compute();
    const snapshot: unknown[] = [];
    const propNames = getPropKeys();

    for (let i = 0; i < variants.length; i++) {
      const variant = variants[i];
      const key = defaultOptionKey(defaultVariants, variant.key);

      snapshot.push(
        defaultVariants[variant.key],
        key,
        variant.isEmpty ? undefined : variant.values[key],
      );
    }
    for (let i = variants.length; i < propNames.length; i++)
      snapshot.push(defaultVariants[propNames[i]]);
    for (let i = 0; i < keys.length; i++) snapshot.push(slots[keys[i]]);

    if (start === revision) {
      staticSnapshot = snapshot;
      staticResult = result;
    }

    return result;
  };

  const getDynamicResult = (props?: AnyRecord): RuntimeResult => {
    // A nested invalidation detaches this particular cache, including during
    // reads of prop getters in get/set. Never write into a newer generation.
    const active = (cache ??= createPropsCache<RuntimeResult>(getPropKeys()));
    const cached = active.get(defaultVariants, props);

    if (cached === UNCACHEABLE) return compute(props);
    if (cached !== CACHE_MISS) return cached;

    const result = compute(props);

    if (cache === active) active.set(defaultVariants, props, result);

    return result;
  };

  return ((props?: AnyRecord): RuntimeResult => {
    if (!slotted && baseClasses === undefined && !normalizing) {
      normalizing++;
      try {
        baseClasses = normalizeClassValue(base);
      } finally {
        normalizing--;
      }
    }

    const kind =
      props == null ? STATIC : classifyProps(props, variantMap, defaultVariants, getConditionKeys);
    let uncached: boolean;

    if (cold) {
      // No compound result is reusable before the first metadata snapshot.
      cold = false;
      uncached = kind === DYNAMIC || hasCompounds;
    } else {
      uncached = hasCompounds && !syncCompounds();
    }

    // Nested reads need live compounds, but must not cache a partial base or slot.
    const result =
      uncached || normalizing
        ? compute(props)
        : kind === DYNAMIC
          ? getDynamicResult(props)
          : getStaticResult();

    // Parent overrides never reach a slot.
    return slotted || kind === STATIC ? result : mergeOverride(result as string, props);
  }) as RuntimeComponent;
};

export const createClassResolver = (
  resolved: ResolvedOptions,
  merge: MergeAdapter,
): RuntimeComponent => {
  if (resolved.mode === "plain") return createPlainResolver(resolved, merge);

  let resolver: RuntimeComponent | undefined;

  // Defer slots/variants resolver setup until first call so tv() construction stays cheap.
  return ((props?: AnyRecord): RuntimeResult => {
    if (!resolver) {
      if (resolved.deferredError) throw resolved.deferredError;

      compileResolvedOptions(resolved);
      // A getter may have installed the resolver while compiling.
      resolver ??= createRecipeResolver(resolved, merge);
    }

    return resolver(props);
  }) as RuntimeComponent;
};
