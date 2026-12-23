import type {JoinClassValue} from "./join-class-value.js";
import type {MergeAdapter} from "./types.js";

import {cx, normalizeClassString} from "../utils.js";

// The resolver passes a shared scratch array. Read only the populated prefix.
export const joinParts = (list: readonly string[], count: number): string => {
  if (count === 0) return "";

  let joined = list[0]!;

  for (let i = 1; i < count; i++) joined += " " + list[i];

  return joined;
};

// All override cores come from parts(). Check each new core once, before the
// resolver caches it. If a custom merger ever emits irregular whitespace,
// fall back to cx for the rest of this recipe. Never cache the merger's result.
export const createFunctionAdapter = (
  parts: MergeAdapter["parts"],
  apply: (joined: string) => string,
): MergeAdapter => {
  let cleanCores = true;

  return {
    parts(list, count) {
      const core = apply(parts(list, count));

      cleanCores &&= normalizeClassString(core) === core;

      return core;
    },
    override(core, first, second) {
      const value = first == null ? second : second == null ? first : null;

      if (
        cleanCores &&
        core &&
        typeof value === "string" &&
        value &&
        normalizeClassString(value) === value
      ) {
        return apply(core + " " + value);
      }

      return apply(cx(core, first as JoinClassValue, second as JoinClassValue));
    },
  };
};
