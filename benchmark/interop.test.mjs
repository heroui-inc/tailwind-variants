import {extendTailwindMerge} from "tailwind-merge";
import {expect, test} from "vitest";

import {createTwMerge} from "../src/config-entry";
import * as current from "../src/index";
import {engine} from "../src/internal/engine-instance";
import {createTV} from "../src/lite";

import {batchSize, interopScenarios, validateInterop} from "./interop-scenarios.mjs";
import {checkConfiguredMerge, checkMergeParity, checkUtilityContract} from "./merge-parity.mjs";

test("keeps the offline merge matrix aligned with tailwind-merge except for reviewed cases", () => {
  const {pairs} = checkMergeParity(current);

  expect(pairs).toBe(6075);
  const uncached = checkMergeParity({...current, twMerge: engine.mergeUncached});
  expect(uncached.pairs).toBe(pairs);
  checkUtilityContract(current);
  checkConfiguredMerge(createTwMerge);
  checkConfiguredMerge(extendTailwindMerge);
});

test("rejects a previously unknown difference even when both upstream methods agree", () => {
  const wrong = () => "unexpected";
  expect(() => checkMergeParity(current, {cn: wrong, twMerge: wrong})).toThrow(
    "Unexpected cn difference",
  );
});

test.each([
  ["lite-inject-cn", 0],
  ["stable-override", 1],
  ["rotating-overrides", 8],
  ["500-overrides", 100],
  ["repeated-classname", 100],
  ["unique-classname", 200],
])("%s has the intended override count per core over two batches", (id, count) => {
  const bySize = new Map();
  let calls = 0;
  const scenario = interopScenarios.find((row) => row.id === "interop/" + id);
  const invoke = scenario.createTask({
    tv: () => (props) => {
      const values = bySize.get(props.size) ?? new Set();
      if (props.class || props.className) values.add(props.class ?? props.className);
      bySize.set(props.size, values);
      calls++;
      return "out";
    },
  });
  invoke();
  invoke();
  expect(calls).toBe(2 * batchSize);
  expect([...bySize.values()].map((set) => set.size)).toEqual(Array(5).fill(count));
});

test("slot overrides only replace the base padding and all three slots are consumed", () => {
  const collect = (id) => {
    const outputs = [];
    interopScenarios
      .find((row) => row.id === "interop/" + id)
      .createTask(current, (value) => outputs.push(value))();
    return outputs;
  };
  const plain = collect("slots");
  const extra = collect("slot-overrides");

  expect(plain).toHaveLength(batchSize * 3);
  expect(extra).toEqual(
    plain.map((value, i) => (i % 3 === 0 ? current.twMerge(value, "px-8") : value)),
  );
  expect(extra[0]).not.toBe(plain[0]);
});

test("validates injected deployments before timing, including the override path", () => {
  const injected = {id: "injected", tv: createTV({twMerge: current.twMerge})};
  validateInterop([current, injected]);
  const broken = {
    id: "bad",
    tv: createTV({twMerge: (s) => current.twMerge(s).replace("px-[7px]", "broken")}),
  };
  expect(() => validateInterop([current, broken])).toThrow(
    /rotating-overrides output differs for bad/,
  );
});
