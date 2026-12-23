import type {TVLiteConfig, TwMergeFn} from "./config.js";
import type {MergeAdapter, MergeAdapterFactory} from "./internal/types.js";
import type {CnOptions, CnReturn, TVLite} from "./types.js";

import {defineVariants} from "./define-variants.js";
import {defaultConfig as runtimeDefaultConfig} from "./internal/default-config.js";
import {createFunctionAdapter, joinParts} from "./internal/join-adapter.js";
import {getTailwindVariants} from "./internal/tv.js";
import {cx, normalizeClassString} from "./utils.js";

export type {TVConfig, TVLiteConfig, TWMConfig, TWMergeConfig, TwMergeFn} from "./config.js";
export type * from "./types.js";

// After `cx`, tokens are space-separated; a single token has nothing to conflict.
const applyMerge = (joined: string, merge: TwMergeFn): string =>
  joined.includes(" ") ? merge(joined) : joined;

/**
 * Joins class names with `cx`; the returned function applies an injected
 * `twMerge` when the config carries one.
 */
export const cn = <T extends CnOptions>(
  ...classnames: T
): ((config?: TVLiteConfig) => CnReturn) => {
  return (config) => {
    const joined = cx(classnames);

    return typeof config?.twMerge === "function" && joined.includes(" ")
      ? config.twMerge(joined)
      : joined;
  };
};

/** @internal */
export const cnAdapter = cn;

const joinAdapter: MergeAdapter = {
  parts: (list, count) => normalizeClassString(joinParts(list, count)),
  override: cx as MergeAdapter["override"],
};

// Join, then hand multi-token strings to the injected merge function.
const createMergeAdapter: MergeAdapterFactory = ({twMerge}) => {
  return typeof twMerge === "function"
    ? createFunctionAdapter(joinAdapter.parts, (joined) => applyMerge(joined, twMerge))
    : joinAdapter;
};

const runtime = getTailwindVariants(createMergeAdapter);

/**
 * Creates a variant-aware component function without a built-in merger.
 * Pass a merge function as `twMerge` to resolve Tailwind conflicts.
 * @see https://www.tailwind-variants.org/docs/getting-started
 */
export const tv = runtime.tv as TVLite;

/** Creates a configured lite `tv` instance. */
export const createTV = runtime.createTV as (config?: TVLiteConfig) => TVLite;

/**
 * Bound `cn` for the lite entry. `createTV` does not bind the exported `cn`.
 * With no merge function this is `cx` itself.
 */
export const createCN = (
  config?: TVLiteConfig,
): (<T extends CnOptions>(...classnames: T) => CnReturn) => {
  const merge = config?.twMerge;

  return typeof merge === "function" ? (...classnames) => applyMerge(cx(classnames), merge) : cx;
};

/** @internal */
export const defaultConfig = runtimeDefaultConfig;

/**
 * `clsx/lite` shape: strings only, everything else ignored, no merging. Lets
 * an alias of `clsx` cover code that imports the `/lite` subpath too.
 */
export const clsx = function (): string {
  let str = "";

  for (let i = 0; i < arguments.length; i++) {
    const tmp = arguments[i];

    if (tmp && typeof tmp === "string") {
      if (str) str += " ";
      str += tmp;
    }
  }

  return str;
} as (...inputs: unknown[]) => string;

export {cx, defineVariants};

export default clsx;
