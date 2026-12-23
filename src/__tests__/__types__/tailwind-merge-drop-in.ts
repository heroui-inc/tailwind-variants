import type {ClassNameValue} from "../../index.js";

import {
  type AnyConfig,
  type ConfigExtension,
  createTailwindMerge,
  createTwMerge,
  type Engine,
  extendTailwindMerge,
  fromTheme,
  getDefaultConfig,
  mergeConfigs,
  twJoin,
  twMerge,
  validators,
} from "../../config-entry.js";
import defaultClsx, {
  clsx,
  cn,
  twJoin as defaultTwJoin,
  twMerge as defaultTwMerge,
} from "../../index.js";
import {twJoin as mergeTwJoin, twMerge as mergeTwMerge} from "../../merge-entry.js";

/*
 * Local copies of tailwind-merge's public signatures (3.x). Assigning our
 * exports to them proves an alias of `tailwind-merge` to this package keeps
 * type-checking.
 */
type TwMergeShape = (...classLists: ClassNameValue[]) => string;
type TwJoinShape = (...classLists: ClassNameValue[]) => string;
type ExtendShape = (
  configExtension: Parameters<typeof extendTailwindMerge>[0],
) => (...classLists: ClassNameValue[]) => string;
type ClsxShape = (...inputs: Parameters<typeof clsx>) => string;

const twMergeDropIn: TwMergeShape = twMerge;
const twJoinDropIn: TwJoinShape = twJoin;
const defaultTwMergeDropIn: TwMergeShape = defaultTwMerge;
const defaultTwJoinDropIn: TwJoinShape = defaultTwJoin;
const mergeTwMergeDropIn: TwMergeShape = mergeTwMerge;
const mergeTwJoinDropIn: TwJoinShape = mergeTwJoin;
const extendDropIn: ExtendShape = extendTailwindMerge;
const clsxDropIn: ClsxShape = clsx;
const defaultClsxDropIn: ClsxShape = defaultClsx;

// createTailwindMerge takes config factories like tailwind-merge's.
const created = createTailwindMerge(getDefaultConfig, (config) =>
  mergeConfigs(config, {extend: {classGroups: {custom: ["foo-a", "foo-b"]}}}),
);
const createdOut: string = created("foo-a", ["foo-b", false], null);

// fromTheme and validators are usable inside class group definitions.
const extended = extendTailwindMerge({
  extend: {
    theme: {spacing: ["unit"]},
    classGroups: {custom: [{foo: [fromTheme("spacing"), validators.isArbitraryValue]}]},
  },
});
const extendedOut: string = extended("foo-unit foo-[1px]");

// twMerge rejects clsx object syntax; cn accepts it.
// @ts-expect-error twMerge takes strings and nested arrays only
twMerge("px-2", {"px-4": true});
const objectOut: string = cn("px-2", {"px-4": true});

void twMergeDropIn;
void twJoinDropIn;
void defaultTwMergeDropIn;
void defaultTwJoinDropIn;
void mergeTwMergeDropIn;
void mergeTwJoinDropIn;
void extendDropIn;
void clsxDropIn;
void defaultClsxDropIn;
void createdOut;
void extendedOut;
void objectOut;

// Like cn/config, both factories stay open unless callers supply their custom ids.
const typedMerge: Engine["merge"] = extendTailwindMerge<"heading", "brand">({
  extend: {
    theme: {brand: ["hero"], spacing: ["unit"]},
    classGroups: {heading: ["h1", "h2"], "font-size": ["text-hero"]},
    conflictingClassGroups: {heading: ["font-size"]},
  },
});
const typedConfig: ConfigExtension<"heading", "brand"> = {
  override: {classGroups: {heading: ["h3"]}},
};
createTwMerge<"heading", "brand">(typedConfig);
createTwMerge<"heading">({
  // @ts-expect-error undeclared group id
  extend: {classGroups: {headng: ["h3"]}},
});
extendTailwindMerge<"heading", "brand">({
  // @ts-expect-error undeclared theme id
  override: {theme: {brnad: ["hero"]}},
});
createTwMerge<"heading">({
  // @ts-expect-error conflict targets must be default or declared group ids
  extend: {conflictingClassGroups: {heading: ["font-szie"]}},
});
void typedMerge;

// Previously accepted partial configs may have sparse conflict maps.
declare const partial: Partial<AnyConfig>;
createTwMerge({extend: partial, override: partial});
extendTailwindMerge({extend: partial, override: partial});
