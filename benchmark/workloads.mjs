export const buttonConfig = {
  base: "button inline-flex items-center rounded border font-semibold",
  variants: {
    intent: {
      primary: "bg-blue-500 text-white border-transparent hover:bg-blue-600",
      secondary: "bg-white text-gray-800 border-gray-400 hover:bg-gray-100",
      warning: "bg-yellow-500 text-black border-transparent hover:bg-yellow-600",
      danger: [
        "bg-red-500",
        ["text-white", {hidden: false}],
        "border-transparent hover:bg-red-600",
      ],
    },
    disabled: {
      true: "cursor-not-allowed opacity-50",
      false: "cursor-pointer opacity-100",
    },
    size: {
      sm: "h-8 px-2 text-sm",
      md: "h-10 px-4 text-base",
      lg: "h-12 px-6 text-lg",
    },
  },
  compoundVariants: [
    {intent: "primary", size: "md", className: "uppercase tracking-wide"},
    {intent: "warning", disabled: false, className: "ring-1"},
    {intent: "warning", disabled: true, className: "ring-2"},
    {intent: ["warning", "danger"], className: "border-red-500"},
  ],
  defaultVariants: {
    disabled: false,
    intent: "primary",
    size: "md",
  },
};

export const buttonProps = [
  {},
  {intent: "primary", disabled: true},
  {intent: "secondary", size: "md"},
  {intent: "warning", size: "md", disabled: true},
  {intent: "danger", size: "lg"},
];

export const slotsConfig = {
  slots: {
    base: "inline-flex items-center rounded border",
    icon: "shrink-0",
    label: "truncate",
  },
  variants: {
    intent: {
      primary: {
        base: "bg-blue-500 text-white",
        icon: "text-blue-100",
      },
      secondary: {
        base: "bg-white text-gray-800",
        icon: "text-gray-500",
      },
      danger: {
        base: "bg-red-500 text-white",
        icon: "text-red-100",
      },
    },
    size: {
      sm: {base: "h-8 px-2", icon: "size-3", label: "text-sm"},
      md: {base: "h-10 px-4", icon: "size-4", label: "text-base"},
      lg: {base: "h-12 px-6", icon: "size-5", label: "text-lg"},
    },
    disabled: {
      true: {base: "cursor-not-allowed opacity-50"},
      false: {base: "cursor-pointer opacity-100"},
    },
  },
  compoundVariants: [
    {intent: "primary", size: "md", class: {base: "ring-2", label: "font-medium"}},
    {intent: ["danger", "secondary"], disabled: true, class: {icon: "opacity-60"}},
  ],
  compoundSlots: [{slots: ["icon", "label"], size: ["md", "lg"], class: "leading-none"}],
  defaultVariants: {
    disabled: false,
    intent: "primary",
    size: "md",
  },
};

// Keep the measured base/icon work identical while increasing the number
// of mutable target lists that a held override might need to inspect.
export const manySlotTargetsConfig = {
  ...slotsConfig,
  compoundSlots: [
    ...slotsConfig.compoundSlots,
    ...Array.from({length: 32}, (_, i) => ({slots: ["label"], size: "sm", class: "label-" + i})),
  ],
};

export const slotsProps = [
  {},
  {intent: "primary", disabled: true},
  {intent: "secondary", size: "md"},
  {intent: "secondary", size: "lg", disabled: true},
  {intent: "danger", size: "lg"},
];

// One stable props object for hot-path scenarios (same props every call).
export const hotButtonProps = {intent: "secondary", size: "lg", disabled: true};

// One stable props object for the hot slots scenario.
export const hotSlotsProps = {intent: "secondary", size: "lg", disabled: true};

// Both calls must recompute the slot. The icon inherits the parent's intent.
export const baseOverride = {intent: "primary", size: "md", disabled: false};
export const iconOverride = {intent: undefined, size: "sm", disabled: false};

export const nullDefaultConfig = {
  base: "item",
  variants: {active: {false: "off"}},
  defaultVariants: {active: null},
  compoundVariants: [{active: false, class: "muted"}],
};
export const explicitNullProps = {active: null};

// className text for the fresh-instance scenario; a new string instance is built per call.
export const hotClassNameText = "px-6 shadow-sm";

// A recipe where compound matching dominates: three axes and twelve compound
// variants, several of which match for every prop set below.
export const compoundHeavyConfig = {
  base: "inline-flex items-center rounded",
  variants: {
    intent: {
      primary: "bg-blue-500 text-white",
      secondary: "bg-white text-gray-800",
      danger: "bg-red-500 text-white",
    },
    size: {sm: "h-8 px-2", md: "h-10 px-4", lg: "h-12 px-6"},
    disabled: {true: "opacity-50", false: "opacity-100"},
  },
  compoundVariants: [
    {intent: "primary", size: "sm", class: "text-xs"},
    {intent: "primary", size: "md", class: "text-sm"},
    {intent: "primary", size: "lg", class: "text-base"},
    {intent: "secondary", size: "sm", class: "text-xs border"},
    {intent: "secondary", size: "md", class: "text-sm border"},
    {intent: "secondary", size: "lg", class: "text-base border"},
    {intent: ["primary", "danger"], disabled: true, class: "cursor-not-allowed"},
    {intent: ["primary", "secondary", "danger"], disabled: false, class: "cursor-pointer"},
    {size: ["sm", "md"], disabled: false, class: "hover:brightness-95"},
    {intent: "danger", size: ["md", "lg"], class: "font-semibold"},
    {intent: "danger", disabled: false, class: "hover:bg-red-600"},
    {intent: "secondary", disabled: true, class: "border-gray-200"},
  ],
  defaultVariants: {intent: "primary", size: "md", disabled: false},
};

export const compoundHeavyProps = [
  {},
  {intent: "secondary", size: "sm"},
  {intent: "danger", size: "lg", disabled: true},
  {intent: "secondary", disabled: true},
  {intent: "danger", size: "md"},
];

// Same slot output and condition across all four snapshot representations.
export const compoundClassValues = {
  primitive: "px-2",
  array: ["px-2"],
  object: {base: "px-2"},
  nested: {base: ["px-2"]},
};

export const compoundSnapshotConfig = (kind) => ({
  slots: {base: "flex"},
  variants: {active: {true: {}}},
  compoundVariants: [{active: true, class: compoundClassValues[kind]}],
});

export const activeProps = {active: true};

// Stable string instances for the `cn` argument-identity scenarios.
export const cnStableInputs = {
  base: "inline-flex items-center justify-center rounded-md border px-4 py-2 text-sm font-medium",
  extra: "bg-blue-500 text-white hover:bg-blue-600",
  className: "px-6 shadow-sm",
};

export const customMergeConfig = {
  theme: {
    spacing: ["unit-2", "unit-4", "unit-6"],
  },
  classGroups: {
    "font-size": [{text: ["tiny", "small", "medium", "large"]}],
  },
};

export const customButtonConfig = {
  ...buttonConfig,
  variants: {
    ...buttonConfig.variants,
    size: {
      sm: "h-unit-2 px-unit-2 text-small",
      md: "h-unit-4 px-unit-4 text-medium",
      lg: "h-unit-6 px-unit-6 text-large",
    },
  },
};

export const classInputs = [
  "button",
  ["px-2", "py-2", ["rounded", false, ["shadow"]]],
  {active: true, disabled: false},
  undefined,
  null,
  "trailing",
];

// String/falsy tokens shared by TV `cx` and shadcn-ui/cn `twJoin`.
export const tokenInputs = ["px-2", false, null, undefined, "py-2", "", "rounded", "shadow"];

// Mixed inputs that exercise join + conflict resolution (`cn`).
export const mergeClassInputs = [
  "button px-2 py-2 text-sm",
  ["px-4", {active: true, hidden: false}],
  undefined,
  "text-lg trailing",
];

// Token inputs for direct `twMerge` (no object dictionaries).
export const mergeTokenInputs = [
  "button px-2 py-2 text-sm",
  false,
  null,
  "px-4",
  "text-lg trailing",
];

// Independent style primitives for multi-parent `extend` benchmarks.
export const focusableConfig = {
  base: "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500",
  variants: {
    focus: {
      visible: "ring-2",
      none: "ring-0",
    },
  },
  defaultVariants: {focus: "visible"},
};

export const animatedConfig = {
  base: "transition-all duration-150 ease-out",
  variants: {
    motion: {
      normal: "duration-150",
      slow: "duration-300",
    },
  },
  defaultVariants: {motion: "normal"},
};

export const surfacedConfig = {
  base: "bg-white border border-gray-200 shadow-sm",
  variants: {
    tone: {
      neutral: "bg-white text-gray-900",
      muted: "bg-gray-50 text-gray-700",
    },
  },
  defaultVariants: {tone: "neutral"},
};

export const multiExtendChildConfig = {
  base: "inline-flex items-center rounded-md px-3 py-2 font-medium",
  variants: {
    size: {
      sm: "text-sm h-8",
      md: "text-base h-10",
      lg: "text-lg h-12",
    },
  },
  defaultVariants: {size: "md"},
};

export const multiExtendProps = [
  {},
  {focus: "none", motion: "slow"},
  {tone: "muted", size: "sm"},
  {focus: "visible", motion: "normal", tone: "neutral", size: "lg"},
  {focus: "none", tone: "muted", size: "md"},
];

// Ported from #317: 36 overlapping compound variants across four axes.
const manyCompoundIntents = ["primary", "secondary", "warning", "danger"];
const manyCompoundSizes = ["sm", "md", "lg"];
const manyCompoundRounded = ["none", "sm", "md", "lg", "full"];

const manyCompoundIntentClass = {
  primary: "border-blue-600",
  secondary: "border-gray-500",
  warning: "border-yellow-600",
  danger: "border-red-600",
};
const manyCompoundSizeClass = {
  sm: "leading-4",
  md: "leading-5",
  lg: "leading-6",
};
const manyCompoundRoundedClass = {
  none: "rounded-none",
  sm: "rounded-sm",
  md: "rounded-md",
  lg: "rounded-lg",
  full: "rounded-full",
};

export const manyCompoundsConfig = {
  base: "inline-flex items-center rounded border font-semibold",
  variants: {
    intent: {
      primary: "bg-blue-500 text-white",
      secondary: "bg-white text-gray-800",
      warning: "bg-yellow-500 text-black",
      danger: "bg-red-500 text-white",
    },
    size: {
      sm: "h-8 px-2 text-sm",
      md: "h-10 px-4 text-base",
      lg: "h-12 px-6 text-lg",
    },
    disabled: {
      true: "cursor-not-allowed opacity-50",
      false: "cursor-pointer opacity-100",
    },
    rounded: {
      none: "rounded-none",
      sm: "rounded-sm",
      md: "rounded-md",
      lg: "rounded-lg",
      full: "rounded-full",
    },
  },
  compoundVariants: [
    ...manyCompoundIntents.flatMap((intent) =>
      manyCompoundSizes.map((size) => ({
        intent,
        size,
        className: `${manyCompoundIntentClass[intent]} ${manyCompoundSizeClass[size]}`,
      })),
    ),
    ...manyCompoundIntents.map((intent) => ({
      intent,
      disabled: true,
      className: `${manyCompoundIntentClass[intent]} opacity-75`,
    })),
    ...manyCompoundIntents.flatMap((intent) =>
      manyCompoundRounded.map((rounded) => ({
        intent,
        rounded,
        className: `${manyCompoundIntentClass[intent]} ${manyCompoundRoundedClass[rounded]}`,
      })),
    ),
  ],
  defaultVariants: {
    disabled: false,
    intent: "primary",
    rounded: "md",
    size: "md",
  },
};

export const manyCompoundsProps = [
  {},
  {intent: "primary", size: "sm", disabled: true},
  {intent: "secondary", size: "md", rounded: "full"},
  {intent: "warning", size: "lg", disabled: true, rounded: "none"},
  {intent: "danger", size: "sm", rounded: "lg"},
];
