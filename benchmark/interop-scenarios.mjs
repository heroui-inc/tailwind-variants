import {slotsConfig, slotsProps} from "./workloads.mjs";
import assert from "node:assert/strict";

// Approximate discussion #321. Keep six axes but vary only size, so a
// five-call cycle revisits the same five cores regardless of override count.
export const button = {
  base: "inline-flex items-center justify-center font-medium transition-colors focus-visible:outline-none disabled:opacity-50",
  variants: {
    size: {
      xs: "px-1 h-6 text-xs",
      sm: "px-2 h-8 text-sm",
      md: "px-3 h-9 text-base",
      lg: "px-4 h-10 text-lg",
      xl: "px-5 h-12 text-xl",
    },
    intent: {
      primary: "bg-blue-500 text-white hover:bg-blue-600",
      secondary: "bg-gray-500 text-black",
    },
    radius: {sm: "rounded-sm", lg: "rounded-lg"},
    shadow: {true: "shadow-sm"},
    busy: {true: "pointer-events-none"},
    disabled: {true: "opacity-50"},
  },
  defaultVariants: {radius: "sm", intent: "primary", disabled: false, busy: false, shadow: true},
};

const sizes = Object.keys(button.variants.size);
export const batchSize = 500;
let sink;
const retain = (value) => {
  sink = value;
};
export const hasInteropResult = () => typeof sink === "string" && sink.length > 0;

const buttons = (id, count) => ({
  id: "interop/" + id,
  implementations: ["tv"],
  createTask({tv}, consume = retain) {
    const render = tv({...button, base: id + " " + button.base});
    const inputs = Array.from({length: count || sizes.length}, (_, i) => {
      const size = sizes[i % sizes.length];
      return count ? {size, class: `px-[${i}px]`} : {size};
    });
    let index = 0;
    return () => {
      for (let i = 0; i < batchSize; i++) {
        consume(render(inputs[index]));
        index = (index + 1) % inputs.length;
      }
    };
  },
});

// Allocate the same props shape in both rows. Only the starting offset
// changes, so the SSR counter never rewinds between warmups or rounds.
const dynamicButtons = (repeat) => ({
  id: repeat ? "interop/repeated-classname" : "interop/unique-classname",
  implementations: ["tv"],
  createTask({tv}, consume = retain) {
    const render = tv({...button, base: (repeat ? "repeat " : "unique ") + button.base});
    let offset = 0;
    return () => {
      for (let i = 0; i < batchSize; i++) {
        consume(render({size: sizes[i % sizes.length], className: `px-[${offset + i}px]`}));
      }
      if (!repeat) offset += batchSize;
    };
  },
});

const slots = (override) => ({
  id: override ? "interop/slot-overrides" : "interop/slots",
  implementations: ["tv"],
  createTask({tv}, consume = retain) {
    const render = tv(slotsConfig);
    const extra = override ? {className: "px-8"} : undefined;
    return () => {
      for (let i = 0; i < batchSize; i++) {
        const result = render(slotsProps[i % slotsProps.length]);
        consume(result.base(extra));
        consume(result.icon());
        consume(result.label());
      }
    };
  },
});

export const interopScenarios = [
  buttons("lite-inject-cn", 0),
  buttons("stable-override", sizes.length),
  buttons("rotating-overrides", 8 * sizes.length),
  buttons("500-overrides", batchSize),
  dynamicButtons(true),
  dynamicButtons(false),
  slots(false),
  slots(true),
];

// Two batches cover reuse, rotation across the batch boundary and SSR misses.
export const validateInterop = (apps) => {
  for (const scenario of interopScenarios) {
    let expected;
    for (const app of apps) {
      const results = [];
      const invoke = scenario.createTask(app, (value) => results.push(value));
      invoke();
      invoke();
      if (!expected) expected = results;
      assert.deepEqual(results, expected, `${scenario.id} output differs for ${app.id}`);
    }
  }
};
