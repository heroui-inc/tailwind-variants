import {extendTailwindMerge} from "tailwind-merge";

import {scenarioMetadataById} from "./metadata.mjs";
import {
  activeProps,
  animatedConfig,
  baseOverride,
  buttonConfig,
  buttonProps,
  classInputs,
  compoundClassValues,
  compoundHeavyConfig,
  compoundHeavyProps,
  compoundSnapshotConfig,
  customButtonConfig,
  customMergeConfig,
  explicitNullProps,
  focusableConfig,
  hotButtonProps,
  hotClassNameText,
  hotSlotsProps,
  iconOverride,
  manyCompoundsConfig,
  manyCompoundsProps,
  manySlotTargetsConfig,
  multiExtendChildConfig,
  multiExtendProps,
  nullDefaultConfig,
  slotsConfig,
  slotsProps,
  surfacedConfig,
} from "./workloads.mjs";
import assert from "node:assert/strict";

const metadata = (id) => {
  const value = scenarioMetadataById.get(id);

  if (!value) throw new TypeError(`Missing benchmark metadata for ${id}.`);

  return value;
};

let sink;
let currentCustomMergeOutput;

const consume = (value) => {
  sink = value;
};

const callButtonBatch = (adapter, component) => {
  for (let i = 0; i < buttonProps.length; i++) {
    consume(adapter.invoke(component, buttonProps[i]));
  }
};

const callSlotsBatch = (component) => {
  for (let i = 0; i < slotsProps.length; i++) {
    const slots = component(slotsProps[i]);

    consume(slots.base());
    consume(slots.icon());
    consume(slots.label());
  }
};

// Same five props, each carrying a className no earlier call has seen.
const callUniqueClassNameBatch = (adapter, component, counter) => {
  for (let i = 0; i < buttonProps.length; i++) {
    consume(adapter.invoke(component, {...buttonProps[i], className: `w-[${counter.next++}px]`}));
  }
};

// A distinct base per scenario keeps the override histories independent.
const prepareOverrides = (adapter, prefix, count) => {
  const original = adapter.prepare(buttonConfig)();
  const component = adapter.prepare({...buttonConfig, base: `${prefix} ${buttonConfig.base}`})();
  const batches = Array.from({length: count}, (_, i) =>
    buttonProps.map((props) => ({...props, className: `test-override-${i}`})),
  );

  for (const [i, input] of buttonProps.entries()) {
    const core = `${prefix} ${adapter.invoke(original, input)}`;

    assert.equal(adapter.invoke(component, input), core, "Expected an isolated override core");
    for (const batch of batches) {
      const props = batch[i];
      const expected = `${core} ${props.className}`;

      assert.equal(adapter.invoke(component, props), expected);
      assert.equal(adapter.invoke(component, props), expected);
    }
  }

  return {component, batches};
};

const callMultiExtendBatch = (adapter, component) => {
  for (let i = 0; i < multiExtendProps.length; i++) {
    consume(adapter.invoke(component, multiExtendProps[i]));
  }
};

// Compose three independent mixins via array extend. Only implementations that
// expose the `arrayExtend` capability (probed at load time) run these
// scenarios, so the released branch that used an equivalent single-extend
// chain is no longer needed — a released version gains the baseline as soon as
// it actually supports the API.
const createMultiExtended = (adapter, options) => {
  const focusable = adapter.create(focusableConfig, options);
  const animated = adapter.create(animatedConfig, options);
  const surfaced = adapter.create(surfacedConfig, options);

  return adapter.create(
    {
      extend: [focusable, animated, surfaced],
      ...multiExtendChildConfig,
    },
    options,
  );
};

// V8 inline caches go megamorphic once a `tv` has seen many config shapes.
// Capability-gated scenarios would feed the multi-extend shapes to one module
// only, leaving the other in a faster state, so every TV adapter is warmed
// with the same shapes up front (single-parent extend where arrays are
// unsupported).
export const equalizeConfigShapeExposure = (adapters) => {
  const options = {twMerge: false};

  for (const adapter of adapters) {
    if (adapter.kind !== "tv") continue;

    for (let i = 0; i < 50; i++) {
      const focusable = adapter.create(focusableConfig, options);
      const animated = adapter.create(animatedConfig, options);
      const surfaced = adapter.create(surfacedConfig, options);
      const extend = adapter.capabilities?.arrayExtend
        ? [focusable, animated, surfaced]
        : focusable;
      const child = adapter.create({extend, ...multiExtendChildConfig}, options);

      adapter.invoke(child, {size: "sm"});
    }
  }
};

export const scenarios = [
  {
    ...metadata("construction/no-slots"),
    createTask(adapter) {
      const create = adapter.prepare(buttonConfig, {twMerge: false});

      return () => consume(create());
    },
  },
  {
    ...metadata("lifecycle/no-slots"),
    createTask(adapter) {
      const create = adapter.prepare(buttonConfig);

      return () => {
        const component = create();

        consume(adapter.invoke(component, {}));
      };
    },
  },
  {
    ...metadata("invocation/defaults"),
    createTask(adapter) {
      const component = adapter.prepare(buttonConfig)();

      return () => consume(adapter.invoke(component, {}));
    },
  },
  {
    ...metadata("invocation/variants"),
    createTask(adapter) {
      const component = adapter.prepare(buttonConfig)();

      return () => callButtonBatch(adapter, component);
    },
  },
  {
    ...metadata("invocation/hot-same-props"),
    createTask(adapter) {
      const component = adapter.prepare(buttonConfig)();

      return () => consume(adapter.invoke(component, hotButtonProps));
    },
  },
  {
    ...metadata("invocation/hot-fresh-classname"),
    createTask(adapter) {
      const component = adapter.prepare(buttonConfig)();
      const {intent, size, disabled} = hotButtonProps;

      return () =>
        consume(
          adapter.invoke(component, {
            intent,
            size,
            disabled,
            // slice() of a longer string yields a new instance with the same text
            className: `x${hotClassNameText}`.slice(1),
          }),
        );
    },
  },
  {
    ...metadata("invocation/unique-classname"),
    createTask(adapter) {
      const component = adapter.prepare(buttonConfig)();
      const counter = {next: 0};

      return () => callUniqueClassNameBatch(adapter, component, counter);
    },
  },
  {
    ...metadata("invocation/compounds-heavy"),
    createTask(adapter) {
      const component = adapter.prepare(compoundHeavyConfig)();

      return () => {
        for (let i = 0; i < compoundHeavyProps.length; i++) {
          consume(adapter.invoke(component, compoundHeavyProps[i]));
        }
      };
    },
  },
  {
    ...metadata("invocation/many-compounds"),
    createTask(adapter) {
      const component = adapter.prepare(manyCompoundsConfig)();

      return () => {
        for (let i = 0; i < manyCompoundsProps.length; i++) {
          consume(adapter.invoke(component, manyCompoundsProps[i]));
        }
      };
    },
  },
  {
    ...metadata("invocation/lite-inject"),
    createTask(adapter) {
      const component = adapter.createLite(buttonConfig);

      return () => callButtonBatch(adapter, component);
    },
  },
  {
    ...metadata("invocation/variants-no-merge"),
    createTask(adapter) {
      const component = adapter.prepare(buttonConfig, {twMerge: false})();

      return () => callButtonBatch(adapter, component);
    },
  },
  {
    ...metadata("utilities/cx"),
    createTask(adapter) {
      return () => consume(adapter.join(classInputs));
    },
  },
  {
    ...metadata("construction/slots"),
    createTask(adapter) {
      return () => consume(adapter.createSlots(slotsConfig, {twMerge: false}));
    },
  },
  {
    ...metadata("lifecycle/slots"),
    createTask(adapter) {
      return () => {
        const component = adapter.createSlots(slotsConfig);
        const slots = component({});

        consume(slots.base());
        consume(slots.icon());
        consume(slots.label());
      };
    },
  },
  {
    ...metadata("lifecycle/slots-omitted"),
    createTask(adapter) {
      return () => {
        const component = adapter.createSlots(slotsConfig);
        const slots = component();

        consume(slots.base());
        consume(slots.icon());
        consume(slots.label());
      };
    },
  },
  {
    ...metadata("invocation/slots"),
    createTask(adapter) {
      const component = adapter.createSlots(slotsConfig);

      return () => callSlotsBatch(component);
    },
  },
  {
    ...metadata("invocation/slots-hot"),
    createTask(adapter) {
      const component = adapter.createSlots(slotsConfig);

      return () => {
        const slots = component(hotSlotsProps);

        consume(slots.base());
        consume(slots.icon());
        consume(slots.label());
      };
    },
  },
  {
    ...metadata("invocation/slots-no-merge"),
    createTask(adapter) {
      const component = adapter.createSlots(slotsConfig, {twMerge: false});

      return () => callSlotsBatch(component);
    },
  },
  {
    ...metadata("composition/extend"),
    createTask(adapter) {
      return () => {
        const parent = adapter.create(buttonConfig, {twMerge: false});
        const child = adapter.create(
          {
            extend: parent,
            variants: {
              density: {
                compact: "gap-1",
                comfortable: "gap-2",
              },
            },
            defaultVariants: {density: "comfortable"},
          },
          {twMerge: false},
        );

        consume(adapter.invoke(child, {intent: "secondary", density: "compact"}));
      };
    },
  },
  {
    ...metadata("composition/extend-multi"),
    createTask(adapter) {
      return () => {
        const component = createMultiExtended(adapter, {twMerge: false});

        consume(adapter.invoke(component, {focus: "none", tone: "muted", size: "sm"}));
      };
    },
  },
  {
    ...metadata("construction/extend-multi"),
    createTask(adapter) {
      return () => consume(createMultiExtended(adapter, {twMerge: false}));
    },
  },
  {
    ...metadata("invocation/extend-multi"),
    createTask(adapter) {
      const component = createMultiExtended(adapter, {twMerge: false});

      return () => callMultiExtendBatch(adapter, component);
    },
  },
  {
    ...metadata("utilities/cn-merge"),
    createTask(adapter) {
      const run = adapter.bindMerge(classInputs, {twMerge: true});

      return () => consume(run());
    },
  },
  {
    ...metadata("invocation/custom-merge"),
    createTask(adapter) {
      const expectedMerge = extendTailwindMerge({extend: customMergeConfig});
      const component = adapter.create(customButtonConfig, {
        twMergeConfig: customMergeConfig,
      });
      const output = component({size: "md"});

      assert.equal(
        output,
        expectedMerge(output),
        `${adapter.id} custom merge output is not stable`,
      );
      if (adapter.id === "tv") {
        currentCustomMergeOutput = output;
      } else if (adapter.id === "released") {
        assert.equal(output, currentCustomMergeOutput, "TV custom merge outputs differ.");
      }

      return () => callButtonBatch(adapter, component);
    },
  },
  ...Object.keys(compoundClassValues).map((kind) => ({
    ...metadata(`invocation/compound-${kind}`),
    createTask(adapter) {
      const component = adapter.createSlots(compoundSnapshotConfig(kind));

      // Check both the cold result and the snapshot before measuring cache hits.
      for (let i = 0; i < 3; i++) {
        assert.equal(component(activeProps).base(), "flex px-2");
      }

      return () => consume(component(activeProps).base());
    },
  })),
  {
    ...metadata("invocation/compound-retarget"),
    createTask(adapter) {
      const component = adapter.createSlots({
        slots: {title: "heading", icon: "glyph"},
        compoundSlots: [{slots: ["title"], class: "active"}],
      });
      const targets = component.compoundSlots[0].slots;
      const move = () => {
        targets[0] = targets[0] === "title" ? "icon" : "title";

        return component();
      };

      component();
      const icon = move();

      assert.deepEqual([icon.title(), icon.icon()], ["heading", "glyph active"]);
      const title = move();

      assert.deepEqual([title.title(), title.icon()], ["heading active", "glyph"]);

      return () => {
        const slots = move();

        consume(slots.title());
        consume(slots.icon());
      };
    },
  },
  {
    ...metadata("invocation/unique-classname-warm"),
    createTask(adapter) {
      // The original outputs have already been checked across implementations.
      // Verify the extra class keeps these cores out of the original SSR cache.
      const original = adapter.prepare(buttonConfig)();
      const component = adapter.prepare({...buttonConfig, base: `group ${buttonConfig.base}`})();
      const counter = {next: 0};

      for (const props of buttonProps) {
        const core = adapter.invoke(component, props);
        const recurring = {...props, className: "shadow-sm"};

        assert.equal(core, `group ${adapter.invoke(original, props)}`);
        assert.equal(adapter.invoke(component, recurring), `${core} shadow-sm`);
        assert.equal(adapter.invoke(component, recurring), `${core} shadow-sm`);
        assert.equal(
          adapter.invoke(component, {...props, className: "w-[1rem]"}),
          `${core} w-[1rem]`,
        );
      }

      return () => callUniqueClassNameBatch(adapter, component, counter);
    },
  },
  {
    ...metadata("invocation/compound-class-edit"),
    createTask(adapter) {
      const component = adapter.createSlots({
        slots: {title: "heading", icon: "glyph"},
        compoundSlots: [{slots: ["title"], class: "active"}],
      });
      const rule = component.compoundSlots[0];
      const edit = () => {
        rule.class = rule.class === "active" ? "inactive" : "active";

        return component();
      };

      component();
      for (const expected of ["heading inactive", "heading active"]) {
        const slots = edit();

        assert.deepEqual([slots.title(), slots.icon()], [expected, "glyph"]);
      }

      return () => {
        const slots = edit();

        consume(slots.title());
        consume(slots.icon());
      };
    },
  },
  ...[2, 8].map((count) => ({
    ...metadata(`invocation/overrides-${count}`),
    createTask(adapter) {
      const {component, batches} = prepareOverrides(adapter, `recurring-${count}`, count);
      let next = 0;

      return () => {
        for (const props of batches[next]) consume(adapter.invoke(component, props));
        next = (next + 1) % count;
      };
    },
  })),
  {
    ...metadata("invocation/unique-classname-warm-two"),
    createTask(adapter) {
      const {component} = prepareOverrides(adapter, "unique-two", 2);
      const counter = {next: 0};

      for (const props of buttonProps) {
        const core = adapter.invoke(component, props);

        assert.equal(
          adapter.invoke(component, {...props, className: "w-[1rem]"}),
          `${core} w-[1rem]`,
        );
      }

      return () => callUniqueClassNameBatch(adapter, component, counter);
    },
  },
  ...[
    ["invocation/slot-overrides", slotsConfig],
    ["invocation/slot-overrides-many", manySlotTargetsConfig],
  ].map(([id, config]) => ({
    ...metadata(id),
    createTask(adapter) {
      const slots = adapter.createSlots(config)(hotSlotsProps);

      return () => {
        consume(slots.base(baseOverride));
        consume(slots.icon(iconOverride));
      };
    },
  })),
  {
    ...metadata("invocation/null-default"),
    createTask(adapter) {
      const component = adapter.prepare(nullDefaultConfig)();

      return () => {
        consume(adapter.invoke(component, explicitNullProps));
        consume(adapter.invoke(component));
      };
    },
  },
];

const outputsFor = (adapter, options) => {
  const component = adapter.prepare(buttonConfig, options)();

  return buttonProps.map((props) => adapter.invoke(component, props));
};

const classNameOutputsFor = (adapter) => {
  const component = adapter.prepare(buttonConfig)();

  return [
    adapter.invoke(component, hotButtonProps),
    ...buttonProps.map((props, index) =>
      adapter.invoke(component, {...props, className: `w-[${index}px] px-1`}),
    ),
  ];
};

const compoundHeavyOutputsFor = (adapter) => {
  const component = adapter.prepare(compoundHeavyConfig)();

  return compoundHeavyProps.map((props) => adapter.invoke(component, props));
};

const manyCompoundsOutputsFor = (adapter) => {
  const component = adapter.prepare(manyCompoundsConfig)();

  return manyCompoundsProps.map((props) => adapter.invoke(component, props));
};

const slotOutputsFor = (adapter, options) => {
  const component = adapter.createSlots(slotsConfig, options);

  return slotsProps.map((props) => {
    const slots = component(props);

    return [slots.base(), slots.icon(), slots.label()];
  });
};

const slotOverrideOutputsFor = (adapter, config) => {
  const slots = adapter.createSlots(config)(hotSlotsProps);

  return [slots.base(baseOverride), slots.icon(iconOverride)];
};

const extendOutputFor = (adapter) => {
  const parent = adapter.create(buttonConfig, {twMerge: false});
  const child = adapter.create(
    {
      extend: parent,
      variants: {
        density: {
          compact: "gap-1",
          comfortable: "gap-2",
        },
      },
      defaultVariants: {density: "comfortable"},
    },
    {twMerge: false},
  );

  return adapter.invoke(child, {intent: "secondary", density: "compact"});
};

const multiExtendOutputsFor = (adapter) => {
  const component = createMultiExtended(adapter, {twMerge: false});

  return multiExtendProps.map((props) => adapter.invoke(component, props));
};

export const assertEquivalentOutputs = (adapters) => {
  const tv = adapters.find((adapter) => adapter.id === "tv");
  const released = adapters.find((adapter) => adapter.id === "released");
  const cva = adapters.find((adapter) => adapter.id === "cva");

  assert(tv, "TV implementation is required.");
  assert(tv.capabilities.compoundRetarget, "Current TV must refresh compound slot targets.");
  assert(tv.capabilities.explicitNull, "Current TV must distinguish explicit null from omission.");
  assert(released, "Released TV implementation is required.");
  assert(cva, "CVA implementation is required.");
  // The second sighting admits an override to the cache. Reuse the result
  // across comparisons so validation warms every implementation equally.
  const compare = (collect, label) => {
    const current = collect(tv);

    assert.deepEqual(current, collect(released), `TV and released ${label} outputs differ.`);
    assert.deepEqual(current, collect(cva), `TV and CVA ${label} outputs differ.`);

    return current;
  };

  const defaults = compare(outputsFor, "variant");

  compare((adapter) => outputsFor(adapter, {twMerge: false}), "no-merge");
  compare(classNameOutputsFor, "className");
  compare(compoundHeavyOutputsFor, "compound-heavy");
  compare(manyCompoundsOutputsFor, "many-compound");
  for (const adapter of [tv, released]) {
    if (!adapter.createLite) continue;
    assert.deepEqual(
      buttonProps.map((props) => adapter.invoke(adapter.createLite(buttonConfig), props)),
      defaults,
      `${adapter.id} lite + injected twMerge outputs differ from the default entry.`,
    );
  }
  for (const adapter of [tv, released]) {
    const omitted = adapter.createSlots(slotsConfig)();
    const empty = adapter.createSlots(slotsConfig)({});

    assert.deepEqual(
      [omitted.base(), omitted.icon(), omitted.label()],
      [empty.base(), empty.icon(), empty.label()],
      "Omitting slot props must match an empty props object.",
    );
  }
  assert.deepEqual(slotOutputsFor(tv), slotOutputsFor(released), "TV slots outputs differ.");
  const expectedOverrides = slotOverrideOutputsFor(tv, slotsConfig);

  assert.deepEqual(
    expectedOverrides,
    slotOverrideOutputsFor(released, slotsConfig),
    "TV slot override outputs differ.",
  );
  for (const adapter of [tv, released]) {
    assert.deepEqual(
      slotOverrideOutputsFor(adapter, manySlotTargetsConfig),
      expectedOverrides,
      "Label-only rules changed the base or icon override.",
    );
  }
  assert.deepEqual(
    slotOutputsFor(tv, {twMerge: false}),
    slotOutputsFor(released, {twMerge: false}),
    "TV no-merge slots outputs differ.",
  );
  assert.equal(extendOutputFor(tv), extendOutputFor(released), "TV extend outputs differ.");

  // Multi-extend output parity is only meaningful when the released module
  // actually supports array extend; otherwise it silently drops every parent
  // and the comparison would fail for the wrong reason.
  if (released.capabilities?.arrayExtend) {
    assert.deepEqual(
      multiExtendOutputsFor(tv),
      multiExtendOutputsFor(released),
      "TV multi-extend (array) and released outputs differ.",
    );
  }
  assert.equal(
    tv.bindMerge(classInputs, {twMerge: true})(),
    released.bindMerge(classInputs, {twMerge: true})(),
    "TV cnMerge outputs differ.",
  );
};

export const hasRetainedResult = () => sink !== undefined;
