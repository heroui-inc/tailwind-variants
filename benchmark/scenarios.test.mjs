import {expect, test, vi} from "vitest";

import * as tv from "../src/index";

import {createAdapter, createUtilityAdapter} from "./harness.mjs";
import {assertEquivalentOutputs} from "./scenarios.mjs";
import {assertEquivalentUtilityOutputs} from "./utility-scenarios.mjs";
import {buttonProps, cnStableInputs, mergeClassInputs} from "./workloads.mjs";

test("benchmark parity checks expose both TV builds to the same overrides exactly once", () => {
  // Use identical implementations so this only tests how validation calls them.
  const makeAdapter = (id) => {
    const adapter = createAdapter({
      id,
      kind: "tv",
      module: tv,
      capabilities: {compoundRetarget: true},
    });

    return {...adapter, invoke: vi.fn(adapter.invoke)};
  };
  const current = makeAdapter("tv");
  const released = makeAdapter("released");

  const adapters = [current, released, makeAdapter("cva")];
  const expected = buttonProps.map((props, index) => ({
    ...props,
    className: `w-[${index}px] px-1`,
  }));

  assertEquivalentOutputs(adapters);
  for (const adapter of adapters) {
    const calls = adapter.invoke.mock.calls.map(([, props]) => props);

    expect(calls.filter((props) => props.className !== undefined)).toEqual(expected);
  }
});

test("utility checks replay each cn sample once in the same order for every implementation", () => {
  const adapters = ["tv", "released", "cn"].map((id) => {
    const adapter = createUtilityAdapter({id, kind: "tv-utils", module: tv});
    const calls = [];

    for (const name of ["merge", "mergeArgs"]) {
      const invoke = adapter[name];

      adapter[name] = (...args) => {
        calls.push([name, ...args]);

        return invoke(...args);
      };
    }

    return {...adapter, calls};
  });

  assertEquivalentUtilityOutputs(adapters);
  const {base, extra, className} = cnStableInputs;

  for (const {calls} of adapters) {
    expect(calls).toEqual([
      ["merge", mergeClassInputs],
      ["mergeArgs", base, extra, className],
      ["mergeArgs", base, false, className],
      ["mergeArgs", base, extra, "w-[1px]"],
      ...[0, 1, 511].map((x) => ["merge", [base, `translate-x-[${x}px]`]]),
    ]);
  }
});

test("utility checks support releases without standalone twJoin and twMerge", () => {
  const adapter = (id, module) => createUtilityAdapter({id, kind: "tv-utils", module});
  const released = adapter("released", {...tv, twJoin: undefined, twMerge: undefined});

  assertEquivalentUtilityOutputs([adapter("tv", tv), released, adapter("cn", tv)]);
});
