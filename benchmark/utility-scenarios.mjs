import {utilityScenarioMetadataById} from "./utility-metadata.mjs";
import {
  classInputs,
  cnStableInputs,
  mergeClassInputs,
  mergeTokenInputs,
  tokenInputs,
} from "./workloads.mjs";
import assert from "node:assert/strict";

const metadata = (id) => {
  const value = utilityScenarioMetadataById.get(id);

  if (!value) throw new TypeError(`Missing utility benchmark metadata for ${id}.`);

  return value;
};

let sink;

const consume = (value) => {
  sink = value;
};

export const utilityScenarios = [
  {
    ...metadata("utilities/join-mixed"),
    createTask(adapter) {
      return () => consume(adapter.joinMixed(classInputs));
    },
  },
  {
    ...metadata("utilities/join-tokens"),
    createTask(adapter) {
      return () => consume(adapter.joinTokens(tokenInputs));
    },
  },
  {
    ...metadata("utilities/tw-join"),
    createTask(adapter) {
      return () => consume(adapter.joinDirect(tokenInputs));
    },
  },
  {
    ...metadata("utilities/merge"),
    createTask(adapter) {
      return () => consume(adapter.merge(mergeClassInputs));
    },
  },
  {
    ...metadata("utilities/cn-stable-args"),
    createTask(adapter) {
      const {base, extra, className} = cnStableInputs;
      let on = false;

      return () => {
        on = !on;
        consume(adapter.mergeArgs(base, on && extra, className));
      };
    },
  },
  {
    ...metadata("utilities/cn-arbitrary-arg"),
    createTask(adapter) {
      const {base, extra} = cnStableInputs;
      let on = false;
      let counter = 0;

      return () => {
        on = !on;
        consume(adapter.mergeArgs(base, on && extra, `w-[${counter++}px]`));
      };
    },
  },
  {
    ...metadata("utilities/cn-interpolated-arg"),
    createTask(adapter) {
      const {base} = cnStableInputs;
      let counter = 0;

      return () => {
        // arity 2, the shape `cn(base, className)` takes
        consume(adapter.merge([base, `translate-x-[${counter++ & 511}px]`]));
      };
    },
  },
  {
    ...metadata("utilities/cn-merge"),
    createTask(adapter) {
      const run = adapter.mergeCurried(classInputs, {twMerge: true});

      return () => consume(run());
    },
  },
  {
    ...metadata("utilities/tw-merge"),
    createTask(adapter) {
      return () => consume(adapter.mergeDirect(mergeTokenInputs));
    },
  },
];

export const assertEquivalentUtilityOutputs = (adapters) => {
  const tv = adapters.find((adapter) => adapter.id === "tv");
  const released = adapters.find((adapter) => adapter.id === "released");
  const cn = adapters.find((adapter) => adapter.id === "cn");

  assert(tv, "TV utility implementation is required.");
  assert(released, "Released TV utility implementation is required.");
  assert(cn, "shadcn-ui/cn implementation is required.");

  // Replaying a sample can admit it to cn's argument cache and teach it
  // a successor. Give each implementation the same sequence before timing.
  const compare = (method, ...args) => {
    const current = tv[method](...args);

    // Only the standalone twJoin/twMerge methods can be absent on older releases.
    const optional = method === "joinDirect" || method === "mergeDirect";

    if (!optional || released[method]) {
      assert.equal(current, released[method](...args), `TV and released ${method} outputs differ.`);
    }
    assert.equal(current, cn[method](...args), `TV and cn ${method} outputs differ.`);
  };

  compare("joinMixed", classInputs);
  compare("joinTokens", tokenInputs);
  compare("merge", mergeClassInputs);
  compare("joinDirect", tokenInputs);
  compare("mergeDirect", mergeTokenInputs);

  const {base, extra, className} = cnStableInputs;

  compare("mergeArgs", base, extra, className);
  compare("mergeArgs", base, false, className);
  compare("mergeArgs", base, extra, "w-[1px]");

  for (const x of [0, 1, 511]) {
    compare("merge", [base, `translate-x-[${x}px]`]);
  }

  assert.equal(
    tv.mergeCurried(classInputs, {twMerge: true})(),
    released.mergeCurried(classInputs, {twMerge: true})(),
    "TV and released cnMerge outputs differ.",
  );
};

export const hasRetainedUtilityResult = () => sink !== undefined;
