import {twMerge} from "tailwind-merge";

import assert from "node:assert/strict";

// Keep the TV expectation independent of either reference. cn#23 treats these
// unlabeled values as weights. An upstream fix may converge on the TV result.
const unlabeled = ["font-[Inter]", "font-[Inter_Tight]", "font-[var(--f)]"];
const families = ["font-sans", "font-[family-name:Inter]", "font-(family-name:--x)"];
const weights = [
  "font-medium",
  "font-bold",
  "font-[700]",
  "font-[weight:700]",
  "font-(--x)",
  "font-[number:800]",
];
const tokens = [
  ...families,
  ...weights,
  ...unlabeled,
  "shadow-md",
  "shadow-inner",
  "p-4",
  "px-1",
  "ps-2",
  "pl-4",
  "pr-4",
  "text-xl",
  "text-sm/5",
  "leading-snug",
  "animate-bounce",
  "animate-spin",
  "animate-custom",
  "animate-none",
  "@container",
  "@container/foo",
  "@container-size",
  "bg-red-500",
  "bg-[url(/a)]",
  "bg-[var(--bg)]",
  "bg-[#fff]",
  "text-[var(--x)]",
  "text-red-500",
  "text-lg",
  "text-[14px]",
  "rounded",
  "rounded-sm",
  "shadow-red-500",
  "opacity-50",
  "opacity-40",
  "flex",
  "hidden",
  "block",
];

const knownFontConflict = (a, b) =>
  unlabeled.includes(a) && (families.includes(b) || weights.includes(b));

// Offline tests use tailwind-merge. The benchmark also checks the published cn.
export const checkMergeParity = (tv, reference) => {
  const counts = {pairs: 0, fontDifferences: 0, zeroDifferences: 0};

  for (const prefix of ["", "md:hover:", "dark:"]) {
    for (const a of tokens) {
      for (const b of tokens) {
        const first = prefix + a;
        const last = prefix + b;
        const input = first + " " + last;
        const exception = knownFontConflict(a, b) || knownFontConflict(b, a);
        const family = families.includes(a) || families.includes(b);
        const expected = exception ? (family ? last : input) : twMerge(input);

        counts.pairs++;
        assert.equal(tv.twMerge(input), expected, "TV twMerge: " + input);
        assert.equal(tv.cn(first, last), expected, "TV cn: " + input);
        if (!reference) continue;
        const upstream = reference.twMerge(input);
        assert.equal(reference.cn(first, last), upstream, "cn vs twMerge: " + input);
        if (upstream !== expected) {
          assert.ok(exception, "Unexpected cn difference: " + input);
          assert.equal(upstream, family ? input : last, "Unexpected font result: " + input);
          counts.fontDifferences++;
        }
      }
    }
  }

  for (const zero of [0, 0n]) {
    assert.equal(tv.cn(zero), "0");
    assert.equal(tv.cn("a", zero), "a");
    if (!reference) continue;
    const actual = reference.cn(zero);
    if (actual !== "0") {
      assert.equal(actual, "");
      counts.zeroDifferences++;
    }
    assert.equal(reference.cn("a", zero), "a");
  }

  return counts;
};

// These checks also run against the actual cn/config package in the opt-in suite.
export const checkConfiguredMerge = (createMerge) => {
  const merge = createMerge({
    prefix: "tw",
    extend: {
      theme: {spacing: ["hero"]},
      classGroups: {elevation: ["elevation-high", "elevation-low"]},
    },
  });
  const input = "tw:p-2 tw:p-hero tw:elevation-high tw:elevation-low p-2 p-4";
  const expected = "tw:p-hero tw:elevation-low p-2 p-4";

  assert.equal(merge(input), expected);
  assert.equal(merge(input), expected);
};

export const checkUtilityContract = (api) => {
  for (const [input, expected] of [
    ["px-1\u00a0px-4\u2003py-2", "px-4 py-2"],
    ["hover:focus:px-2 focus:hover:px-4", "focus:hover:px-4"],
    ["[&>*]:p-1 [&>*]:p-3", "[&>*]:p-3"],
    ["p-1! p-2 p-3!", "p-2 p-3!"],
    ["text-sm/4 leading-6 text-xl/7", "text-xl/7"],
    ["leading-snug text-lg", "text-lg"],
    ["bg-gradient-to-r bg-linear-to-r", "bg-gradient-to-r bg-linear-to-r"],
    ["bg-gradient-to-r bg-red-500", "bg-red-500"],
    ["[mask-type:luminance] [mask-type:alpha]", "[mask-type:alpha]"],
  ]) {
    assert.equal(api.twMerge(input), expected);
    assert.equal(api.cn(input), expected);
    assert.equal(api.twMerge(input), expected);
  }
  // Both TV and published cn use the cn grammar here. Check the exact
  // alternative outputs separately so these cases never weaken the matrix.
  for (const [input, expected, tailwind] of [
    ["truncate text-clip", "text-clip", "truncate text-clip"],
    ["overflow-hidden truncate", "overflow-hidden truncate", "truncate"],
    ["transform-border transform-fill", "transform-border transform-fill", "transform-fill"],
    ["translate-3d translate-none", "translate-3d translate-none", "translate-none"],
    ["translate-none translate-x-1", "translate-none translate-x-1", "translate-x-1"],
    [
      "mask-linear-45 mask-linear-[30deg]",
      "mask-linear-45 mask-linear-[30deg]",
      "mask-linear-[30deg]",
    ],
    ["text-[1ric] text-lg", "text-[1ric] text-lg", "text-lg"],
  ]) {
    assert.equal(api.cn(input), expected);
    assert.equal(api.twMerge(input), expected);
    assert.equal(twMerge(input), tailwind);
  }
  const mixed = ["px-1", [false, ["px-4"]], {hidden: true, block: false}];
  assert.equal(api.clsx(...mixed), "px-1 px-4 hidden");
  assert.equal(api.cn(...mixed), "px-4 hidden");
  assert.equal(api.twJoin("px-1", [false, ["px-4"]]), "px-1 px-4");
};
