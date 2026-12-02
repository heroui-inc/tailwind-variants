import type {VariantProps} from "../../index.js";
import type {Assert, Extends, IsEqual} from "./test-utils.js";

import {defineVariants, tv} from "../../index.js";
import {tv as liteTV} from "../../lite.js";

const focusRing = tv({
  base: "outline-offset-2",
  variants: {
    isFocusVisible: {true: "outline-2", false: "outline-0"},
  },
});

const sized = tv({
  variants: {size: {sm: "text-sm", md: "text-base"}},
});

const sizedWide = tv({
  variants: {size: {lg: "text-lg"}},
});

const menuBase = tv({
  slots: {base: "", item: ""},
  variants: {dense: {true: {item: "py-1"}}},
});

// Case: a slot map adds its key as a slot and the recipe's axes as props.
const toggle = tv({
  extend: {track: focusRing},
  slots: {base: "flex", handle: "size-3"},
  variants: {
    isSelected: {true: {track: "bg-blue-600", handle: "translate-x-3"}},
  },
});

type ToggleProps = VariantProps<typeof toggle>;
type ToggleSlots = keyof ReturnType<typeof toggle>;

type ToggleChecks = [
  Assert<IsEqual<NonNullable<ToggleProps["isFocusVisible"]>, boolean>>,
  Assert<IsEqual<NonNullable<ToggleProps["isSelected"]>, boolean>>,
  Assert<IsEqual<ToggleSlots, "base" | "track" | "handle">>,
  Assert<Extends<typeof toggle.extend, {track: typeof focusRing}>>,
];

const toggleChecks: ToggleChecks = [true, true, true, true];

void toggleChecks;

toggle({isFocusVisible: true, isSelected: false}).track();

// @ts-expect-error axes come only from the slotted recipe and the child
toggle({tone: "neutral"});

// Case: the child styles the slot it gained from the map, and defaults its axes.
tv({
  extend: {track: focusRing},
  slots: {handle: ""},
  variants: {
    isFocusVisible: {true: {track: "ring-2", handle: "scale-110"}},
  },
  defaultVariants: {isFocusVisible: true},
  compoundVariants: [{isFocusVisible: true, class: {track: "ring-offset-1"}}],
});

tv({
  extend: {track: focusRing},
  // @ts-expect-error slot names outside the map and the child's slots are rejected
  variants: {isFocusVisible: {true: {thumb: "ring-2"}}},
});

// Case: several recipes in one map; a shared axis unions its options.
const pair = tv({
  extend: {label: sized, hint: sizedWide},
});

type PairSize = NonNullable<VariantProps<typeof pair>["size"]>;
type PairChecks = [
  Assert<IsEqual<PairSize, "sm" | "md" | "lg">>,
  Assert<IsEqual<keyof ReturnType<typeof pair>, "base" | "label" | "hint">>,
];

const pairChecks: PairChecks = [true, true];

void pairChecks;

// Case: a slot map mixes with recipe parents in an extend list.
const menu = tv({
  extend: [menuBase, {item: focusRing}],
  slots: {list: ""},
});

type MenuProps = VariantProps<typeof menu>;
type MenuChecks = [
  Assert<IsEqual<keyof MenuProps, "dense" | "isFocusVisible">>,
  Assert<IsEqual<keyof ReturnType<typeof menu>, "base" | "item" | "list">>,
];

const menuChecks: MenuChecks = [true, true];

void menuChecks;

// Case: a recipe with slots has no single slot to land on.
tv({
  // @ts-expect-error only a recipe without slots can extend a slot
  extend: {item: menuBase},
});

// Case: a recipe built from a slot map has slots, so it cannot be slotted again;
// extending it as a whole keeps its slot and props.
tv({
  // @ts-expect-error the slotted recipe has slots of its own
  extend: {item: toggle},
});

const grandToggle = tv({extend: toggle, slots: {label: ""}});

type GrandToggleChecks = [
  Assert<IsEqual<keyof ReturnType<typeof grandToggle>, "base" | "track" | "handle" | "label">>,
  Assert<IsEqual<keyof VariantProps<typeof grandToggle>, "isFocusVisible" | "isSelected">>,
];

const grandToggleChecks: GrandToggleChecks = [true, true];

void grandToggleChecks;

// Case: a recipe without slots stays slottable when it extends another one.
const ringChild = tv({extend: focusRing, base: "rounded"});

tv({extend: {track: ringChild}})({isFocusVisible: true}).track();

// Case: a recipe without variants adds a slot and no props.
const rounded = tv({base: "rounded"});
const plainSlot = tv({extend: {track: rounded}});

type PlainSlotChecks = [
  Assert<IsEqual<keyof VariantProps<typeof plainSlot>, never>>,
  Assert<IsEqual<keyof ReturnType<typeof plainSlot>, "base" | "track">>,
];

const plainSlotChecks: PlainSlotChecks = [true, true];

void plainSlotChecks;

// Case: compoundSlots may name the mapped slot, and nothing unknown.
tv({
  extend: {track: focusRing},
  slots: {handle: ""},
  compoundSlots: [{slots: ["track", "handle"], isFocusVisible: true, class: "z-10"}],
});

tv({
  extend: {track: focusRing},
  slots: {handle: ""},
  // @ts-expect-error unknown slot names are rejected
  compoundSlots: [{slots: ["thumb"], class: "z-10"}],
});

// Case: defineVariants keeps the slot map through tv() and VariantProps.
const toggleTheme = defineVariants({
  extend: {track: focusRing},
  slots: {base: ""},
  defaultVariants: {isFocusVisible: true},
});
const themedToggle = tv(toggleTheme);

type ThemeChecks = [
  Assert<IsEqual<keyof VariantProps<typeof toggleTheme>, "isFocusVisible">>,
  Assert<IsEqual<keyof VariantProps<typeof themedToggle>, "isFocusVisible">>,
];

const themeChecks: ThemeChecks = [true, true];

void themeChecks;

themedToggle({isFocusVisible: false}).track();

// Case: the lite entry accepts the same slot map.
const liteRing = liteTV({variants: {isFocusVisible: {true: "outline-2"}}});
const liteToggle = liteTV({
  extend: {track: liteRing},
  slots: {base: ""},
});

liteToggle({isFocusVisible: true}).track();
