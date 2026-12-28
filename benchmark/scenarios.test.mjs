import {expect, test, vi} from "vitest";

import * as tv from "../src/index";

import {probeTvCapabilities} from "./capabilities.mjs";
import {createAdapter, createUtilityAdapter} from "./harness.mjs";
import {assertEquivalentOutputs, scenarios} from "./scenarios.mjs";
import {assertEquivalentUtilityOutputs} from "./utility-scenarios.mjs";
import {
  buttonProps,
  cnStableInputs,
  hotSlotsProps,
  mergeClassInputs,
  slotsConfig,
} from "./workloads.mjs";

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

test.each([
  ["lifecycle/slots", [{}]],
  ["lifecycle/slots-omitted", []],
])("%s constructs a fresh component and reads all slots per call", (id, args) => {
  const slots = {base: vi.fn(), icon: vi.fn(), label: vi.fn()};
  const parent = vi.fn(() => slots);
  const createSlots = vi.fn(() => parent);
  const task = scenarios.find((row) => row.id === id).createTask({createSlots});

  expect(createSlots).not.toHaveBeenCalled();
  task();
  task();
  expect(createSlots.mock.calls).toEqual([[slotsConfig], [slotsConfig]]);
  expect(parent.mock.calls).toStrictEqual([args, args]);
  if (args.length) expect(parent.mock.calls[0][0]).not.toBe(parent.mock.calls[1][0]);
  for (const slot of Object.values(slots)) expect(slot).toHaveBeenCalledTimes(2);
});

test.each(["invocation/slot-overrides", "invocation/slot-overrides-many"])(
  "%s reuses the parent and inherits its intent on the icon",
  (id) => {
    const row = scenarios.find((scenario) => scenario.id === id);
    const createSlots = vi.fn((config) => {
      const component = tv.tv(config);

      return vi.fn((props) => {
        const slots = component(props);

        return {base: vi.fn(slots.base), icon: vi.fn(slots.icon)};
      });
    });
    const task = row.createTask({createSlots});

    expect(createSlots).toHaveBeenCalledTimes(1);
    const [config] = createSlots.mock.calls[0];
    const parent = createSlots.mock.results[0].value;

    expect(parent).toHaveBeenCalledTimes(1);
    const {base, icon} = parent.mock.results[0].value;

    if (id.endsWith("-many")) {
      const extra = config.compoundSlots.slice(slotsConfig.compoundSlots.length);

      expect(extra).toHaveLength(32);
      expect(extra.every((rule) => rule.slots.length === 1 && rule.slots[0] === "label")).toBe(
        true,
      );
    } else expect(config).toBe(slotsConfig);

    task();
    task();
    expect(parent).toHaveBeenCalledTimes(1);
    expect(parent).toHaveBeenCalledWith(hotSlotsProps);
    expect(base).toHaveBeenCalledTimes(2);
    expect(base).toHaveBeenCalledWith({intent: "primary", size: "md", disabled: false});
    expect(icon).toHaveBeenCalledTimes(2);
    expect(icon.mock.calls[0][0]).toStrictEqual({intent: undefined, size: "sm", disabled: false});
    expect(icon.mock.results[0].value).toBe("shrink-0 text-gray-500 size-3");
  },
);

test.each([1, 2])(
  "rejects a build that drops null only on the first %i calls with null",
  (limit) => {
    const broken = {
      tv: () => {
        let calls = 0;

        return (props) =>
          props?.active === null && ++calls <= limit ? "item muted" : "item off muted";
      },
    };

    expect(probeTvCapabilities(broken).explicitNull).toBe(false);
  },
);

test("the null-default scenario alternates explicit null and omission", () => {
  const row = scenarios.find((scenario) => scenario.id === "invocation/null-default");

  expect(row.requiresCapabilities).toContain("explicitNull");
  expect(probeTvCapabilities(tv).explicitNull).toBe(true);

  const adapter = createAdapter({id: "tv", kind: "tv", module: tv});
  const invoke = vi.fn(adapter.invoke);
  const task = row.createTask({...adapter, invoke});

  task();
  task();
  expect(invoke.mock.results.map(({value}) => value)).toEqual([
    "item muted",
    "item off muted",
    "item muted",
    "item off muted",
  ]);
});

test("benchmark parity checks expose both TV builds to the same overrides exactly once", () => {
  // Use identical implementations so this only tests how validation calls them.
  const makeAdapter = (id) => {
    const adapter = createAdapter({
      id,
      kind: "tv",
      module: tv,
      capabilities: probeTvCapabilities(tv),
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
