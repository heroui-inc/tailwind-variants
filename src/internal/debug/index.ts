/*
 * Development-only debug wiring. Only reachable from the development branch
 * selected in `./decorate.ts`, so a production build drops this module together
 * with the console reporter it imports.
 */

import type {AnyRecord, ResolvedOptions, RuntimeComponent, RuntimeResult} from "../types.js";

import {IS_BROWSER, logSlotTrace, logTrace} from "./format.js";
import {collectTrace, traceSlot} from "./trace.js";

// Wraps a recipe so each invocation logs how it resolved. The wrapper keeps the
// call signature intact — consumers never change how they render.
//
// Logging is browser-only so SSR passes stay silent. Debug data is collected
// from the actual output of the underlying resolver, so the printed `result` is
// always exactly what the caller received.
export const createDebugComponent = (
  component: RuntimeComponent,
  resolved: ResolvedOptions,
): RuntimeComponent => {
  const shouldLog = IS_BROWSER;

  if (shouldLog && resolved.mode === "slots") resolved.debugSlotProps = new WeakMap();

  return ((props?: AnyRecord): RuntimeResult => {
    const output = component(props);
    const trace = shouldLog ? collectTrace(resolved, props, output) : undefined;

    if (trace) logTrace(trace);

    if (typeof output === "string") return output;

    // Shared static results use live defaults. Other results may have captured
    // explicit props on a previous parent call.
    const captured = resolved.debugSlotProps?.get(output);
    const slots = {...output};

    for (const slotKey in output) {
      const slot = output[slotKey];
      const parentSlot = trace?.slots?.[slotKey];

      slots[slotKey] = (slotProps) => {
        const value = slot(slotProps);

        if (slotProps != null && parentSlot) {
          logSlotTrace(
            traceSlot(resolved, slotKey, captured, slotProps, value, parentSlot),
            slotKey,
          );
        }

        return value;
      };
    }

    return slots;
  }) as RuntimeComponent;
};
