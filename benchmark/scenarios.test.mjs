import {expect, test, vi} from "vitest";

import * as tv from "../src/index";

import {createAdapter, createUtilityAdapter} from "./harness.mjs";
import {assertEquivalentOutputs, scenarios} from "./scenarios.mjs";
import {assertEquivalentUtilityOutputs} from "./utility-scenarios.mjs";
import {buttonProps, cnStableInputs, mergeClassInputs} from "./workloads.mjs";

test.each([2, 8])("alternates %i overrides per core in five-call batches", (count) => {
  const adapter = createAdapter({id: "tv", kind: "tv", module: tv});
  const invoke = vi.fn(adapter.invoke);
  const task = scenarios
    .find((row) => row.id === `invocation/overrides-${count}`)
    .createTask({
      ...adapter,
      invoke,
    });

  invoke.mockClear();
  for (let i = 0; i <= count; i++) task();
  for (let i = 0; i <= count; i++) {
    const batch = invoke.mock.calls.slice(i * buttonProps.length, (i + 1) * buttonProps.length);

    expect(batch.map(([, props]) => props)).toEqual(
      buttonProps.map((props) => ({...props, className: `test-override-${i % count}`})),
    );
  }
  expect(invoke).toHaveBeenCalledTimes((count + 1) * buttonProps.length);
});

test("rejects shared cores in the two-override SSR workload", () => {
  const adapter = createAdapter({id: "tv", kind: "tv", module: tv});
  const row = scenarios.find((scenario) => scenario.id === "invocation/unique-classname-warm-two");

  expect(() =>
    row.createTask({
      ...adapter,
      invoke: (...args) => adapter.invoke(...args).replace(/^unique-two /, ""),
    }),
  ).toThrow("Expected an isolated override core");
});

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
