import type {AnyRecord, RuntimeComponent, RuntimeTV} from "../internal/types.js";

import {describe, expect, test} from "vitest";

import {tv as configTV} from "../config-entry";
import {tv} from "../index";
import {createClassResolver} from "../internal/class-resolver.js";
import {resolveOptions} from "../internal/resolve-options.js";
import {tv as liteTV} from "../lite";

const entries: [string, RuntimeTV][] = [
  ["default", tv as RuntimeTV],
  ["lite", liteTV as RuntimeTV],
  ["config", configTV as RuntimeTV],
];

const variants = {size: {sm: "small", md: "medium", lg: "large"}};

const render = (recipe: RuntimeComponent, props?: AnyRecord, slotProps?: AnyRecord) => {
  const result = recipe(props);

  return typeof result === "string" ? result : result.base(slotProps);
};

test("a merge adapter can read the entire prefix after a nested call", () => {
  const nested = liteTV({base: "inner"});
  const plain = createClassResolver(resolveOptions({base: "outer"}), {
    parts(list, count) {
      nested();

      return list.slice(0, count).join(" ");
    },
    override: (core) => core,
  });

  expect(plain()).toBe("outer");
});

describe.each(entries)("%s resolver reentrancy", (_, make) => {
  // Exhaustively generate all flat/slot call chains through depth four. Each
  // call must be observationally equivalent to rendering the same props alone.
  test("nested reads cannot replace any prefix or poison the next render", () => {
    const visit = (path: string) => {
      const name = "root-" + path;
      const slots = path.endsWith("s");
      const recipe = make({
        ...(slots ? {slots: {base: name}} : {base: name}),
        variants: {active: {true: "active"}, ...variants},
      });
      let nested = false;
      const props = {
        // Make classification stop at the first axis, before reading size.
        active: true,
        get size() {
          if (!nested && path.length < 4) {
            nested = true;
            visit(path + "f");
            visit(path + "s");
            make({base: "inner"})();
          }

          return "lg";
        },
      };

      const expected = name + " active large";

      expect(slots ? render(recipe, undefined, props) : render(recipe, props)).toBe(expected);
      expect(render(recipe, {active: true, size: "lg"})).toBe(expected);
    };

    visit("f");
    visit("s");
  });

  test("a slot getter can invalidate compounds for another slot during normalization", () => {
    const rule = {size: ["sm", "lg"], class: "old"};
    const recipe = make({
      slots: {base: "root", icon: "other"},
      variants,
      defaultVariants: {size: "sm"},
      compoundVariants: [rule],
    });

    render(recipe);
    render(recipe);
    recipe.slots.icon = {
      get fresh() {
        rule.class = "new";
        expect(render(recipe, {size: "lg"})).toBe("root large new");

        return true;
      },
    };
    expect(render(recipe)).toBe("root small old");
    expect(render(recipe)).toBe("root small new");
  });

  test.each([false, true])(
    "a nested slot publication survives its caller (dynamic=%s)",
    (dynamic) => {
      let armed = false;
      const props = dynamic ? {bold: true} : undefined;
      const suffix = dynamic ? " bold" : "";
      const recipe = make(
        {slots: {base: "old root"}, variants: {bold: {true: "bold"}}},
        {
          twMerge(value) {
            if (armed) {
              armed = false;
              recipe.slots.base = "new root";
              expect(render(recipe, props)).toBe("new root" + suffix);
            }

            return value;
          },
        },
      );

      recipe({bold: true});
      armed = true;
      expect(render(recipe, props)).toBe("old root" + suffix);
      expect(armed).toBe(false);
      expect(render(recipe, props)).toBe("new root" + suffix);
      expect(recipe(props)).toBe(recipe(props));
    },
  );

  test("a temporary slot source cannot become the cached core", () => {
    let armed = true;
    const recipe = make(
      {slots: {base: "base root", icon: "old glyph"}},
      {
        twMerge(value) {
          if (armed) {
            const first = value === "base root";

            recipe.slots.icon = first ? "new glyph" : "old glyph";
            armed = first;
          }

          return value;
        },
      },
    );

    recipe();
    expect(armed).toBe(false);
    const result = recipe();

    if (typeof result === "string") throw new Error("Expected slots");
    expect(result.icon()).toBe("old glyph");
  });

  test.each([false, true])(
    "a default changed and restored between slots cannot leak (dynamic=%s)",
    (dynamic) => {
      let armed = false;
      const recipe = make(
        {
          slots: {base: "root", icon: "glyph"},
          variants: {
            size: {
              sm: {base: "small", icon: "small-icon"},
              lg: {base: "large", icon: "large-icon"},
            },
            bold: {true: "bold"},
          },
          defaultVariants: {size: "sm"},
        },
        {
          twMerge(value) {
            if (armed) {
              const first = value.startsWith("root ");

              recipe.defaultVariants.size = first ? "lg" : "sm";
              armed = first;
            }

            return value;
          },
        },
      );

      recipe({size: "lg"});
      armed = true;
      const props = dynamic ? {bold: true} : undefined;

      recipe(props);
      expect(armed).toBe(false);
      const result = recipe(props);

      if (typeof result === "string") throw new Error("Expected slots");
      expect(result.icon()).toBe("glyph small-icon");
      expect(recipe(props)).toBe(result);
    },
  );

  describe.each([false, true])("slots=%s", (slots) => {
    const base = slots ? {slots: {base: "root"}} : {base: "root"};

    test.each([false, true])(
      "merge edits cannot change the key of a miss (dynamic=%s)",
      (dynamic) => {
        for (const nested of [false, true]) {
          let armed = false;
          const props = dynamic ? {bold: true} : undefined;
          const suffix = dynamic ? " bold" : "";
          const recipe = make(
            {
              ...base,
              variants: {...variants, bold: {true: "bold"}},
              defaultVariants: {size: "sm"},
            },
            {
              twMerge(value) {
                if (armed) {
                  armed = false;
                  recipe.defaultVariants.size = "lg";
                  if (nested) expect(render(recipe, props)).toBe("root large" + suffix);
                }

                return value;
              },
            },
          );

          render(recipe, {size: "md"});
          armed = true;
          expect(render(recipe, props)).toBe("root small" + suffix);
          expect(armed).toBe(false);
          for (const size of ["lg", "sm", "lg"] as const) {
            recipe.defaultVariants.size = size;
            expect(render(recipe, props)).toBe("root " + variants.size[size] + suffix);
            expect(recipe(props)).toBe(recipe(props));
          }
        }
      },
    );

    test("changing explicit props in a merger cannot overwrite a nested entry", () => {
      const props = {size: "sm"};
      let armed = false;
      const recipe = make(
        {...base, variants},
        {
          twMerge(value) {
            if (armed) {
              armed = false;
              props.size = "lg";
              expect(render(recipe, props)).toBe("root large");
            }

            return value;
          },
        },
      );

      recipe();
      armed = true;
      expect(render(recipe, props)).toBe("root small");
      expect(render(recipe, props)).toBe("root large");
    });

    test.each([
      ["static", "static"],
      ["static", "dynamic"],
      ["dynamic", "static"],
      ["dynamic", "dynamic"],
    ])("a %s miss cannot repopulate caches invalidated by a %s call", (outer, inner) => {
      const rule = {size: ["sm", "md", "lg"], class: "old"};
      const props = outer === "static" ? undefined : {size: "lg"};
      const nested = inner === "static" ? undefined : {size: "md"};
      const prefix = outer === "static" ? "root small " : "root large ";
      let armed = false;
      const recipe = make(
        {...base, variants, defaultVariants: {size: "sm"}, compoundVariants: [rule]},
        {
          twMerge(value) {
            if (armed) {
              armed = false;
              rule.class = "new";
              expect(render(recipe, nested)).toBe(
                inner === "static" ? "root small new" : "root medium new",
              );
            }

            return value;
          },
        },
      );

      render(recipe, {size: "md"});
      render(recipe, {size: "md"});
      armed = true;
      expect(render(recipe, props)).toBe(prefix + "old");
      expect(armed).toBe(false);
      expect(render(recipe, props)).toBe(prefix + "new");
      expect(render(recipe, {size: "md"})).toBe("root medium new");
    });

    // Generate every three-step history over a small state space. Use an
    // independent model, including A -> B -> A edits and a failed nested merge.
    test("cache history cannot affect the result after nested edits", () => {
      const actions = ["static", "dynamic", "throw", "keep"] as const;
      const histories = actions.flatMap((a) =>
        actions.flatMap((b) => actions.map((c) => [a, b, c])),
      );

      for (const history of histories) {
        const rule = {size: ["sm", "md", "lg"], class: "a"};
        let onMerge: (() => void) | undefined;
        const recipe = make(
          {...base, variants, defaultVariants: {size: "sm"}, compoundVariants: [rule]},
          {
            twMerge(value) {
              const run = onMerge;

              onMerge = undefined;
              run?.();

              return value;
            },
          },
        );

        render(recipe);
        render(recipe);
        for (const action of history) {
          // Force a miss even when the previous step warmed all keys.
          rule.class = "start";
          onMerge = () => {
            if (action === "keep") return;
            rule.class = action === "static" ? "a" : "b";
            if (action === "throw") {
              onMerge = () => {
                throw new Error("nested");
              };
              expect(() => render(recipe)).toThrow("nested");
            } else {
              render(recipe, action === "static" ? undefined : {size: "lg"});
            }
          };

          expect(render(recipe, {size: "md"}), history.join("/")).toBe("root medium start");
          expect(onMerge).toBeUndefined();
          for (const size of ["sm", "md", "lg"] as const) {
            const props = size === "sm" ? undefined : {size};

            expect(render(recipe, props), history.join("/")).toBe(
              "root " + variants.size[size] + " " + rule.class,
            );
            expect(recipe(props)).toBe(recipe(props));
          }
          rule.class = "a";
          render(recipe);
        }
      }
    });

    test("a nested call during first normalization cannot publish an unfinished base", () => {
      const source = {
        get root(): boolean {
          render(recipe, {size: "lg"});

          return true;
        },
      };
      const recipe = make({...(slots ? {slots: {base: source}} : {base: source}), variants});

      expect(render(recipe, {size: "sm"})).toBe("root small");
      expect(render(recipe, {size: "lg"})).toBe("root large");
    });

    test("normalizing a compound cannot restore an invalidated class", () => {
      let value = "old";
      const rule = {
        size: ["sm", "lg"],
        get class(): string {
          const current = value;

          if (current === "old") {
            value = "new";
            expect(render(recipe, {size: "lg"})).toBe("root large new");
          }

          return current;
        },
      };
      const recipe = make({...base, variants, compoundVariants: [rule]});

      expect(render(recipe, {size: "sm"})).toBe("root small old");
      expect(render(recipe, {size: "sm"})).toBe("root small new");
    });

    test("a caught nested error leaves the outer prefix intact", () => {
      const error = new Error("merge failed");
      const inner = make(
        {base: "inner class"},
        {
          twMerge: () => {
            throw error;
          },
        },
      );
      const recipe = make({
        ...base,
        variants: {
          size: {
            sm: [
              {
                get small() {
                  expect(inner).toThrow(error);

                  return true;
                },
              },
            ],
          },
        },
      });

      expect(render(recipe, {size: "sm"})).toBe("root small");
    });

    test("a failed normalization retries on the next call and keeps compounds", () => {
      const error = new Error("read failed");
      let reads = 0;
      const source = {
        get root() {
          if (++reads === 1) throw error;

          return true;
        },
      };
      const rule = {size: "sm", class: "old"};
      const recipe = make({
        ...(slots ? {slots: {base: source}} : {base: source}),
        variants,
        compoundVariants: [rule],
      });
      const call = () => render(recipe, {size: "sm"});

      expect(call).toThrow(error);
      expect(reads).toBe(1);
      expect(call()).toBe("root small old");
      rule.class = "new";
      expect(call()).toBe("root small new");
      expect(reads).toBe(2);
    });
  });
});

test("a failed slot index build can be retried", () => {
  let fail = true;
  const recipe = liteTV({
    slots: {base: "root"},
    compoundSlots: [
      {
        get slots(): ["base"] {
          if (fail) {
            fail = false;
            throw new Error("targets");
          }

          return ["base"];
        },
        class: "compound",
      },
    ],
  });

  expect(recipe).toThrow("targets");
  expect(recipe().base()).toBe("root compound");
});

test("a failed slot reindex cannot leave the new guard paired with the old targets", () => {
  let target: "base" | "icon" = "base";
  let reads = 0;
  const recipe = liteTV({
    slots: {base: "root", icon: "other"},
    compoundSlots: [
      {
        get slots(): ("base" | "icon")[] {
          // Comparison and recording succeed. Rechecking the old index fails.
          if (target === "icon" && ++reads === 3) throw new Error("reindex");

          return [target];
        },
        class: "compound",
      },
    ],
  });

  recipe();
  const held = recipe();

  target = "icon";
  expect(recipe).toThrow("reindex");
  expect(held.base()).toBe("root compound");
  expect(recipe().icon()).toBe("other compound");
  expect(recipe().base()).toBe("root");
});

test("a nested cold call during base normalization cannot leave a stale compound", () => {
  const rule = {size: "sm", class: "old"};
  const recipe = (liteTV as RuntimeTV)({
    base: {
      get root(): boolean {
        recipe({size: "sm"});
        rule.class = "new";

        return true;
      },
    },
    variants,
    compoundVariants: [rule],
  });

  expect(recipe({size: "sm"})).toBe("root small new");
});

test("reentrant compilation keeps slot targets and compiled rules together", () => {
  let nested = false;
  const rule = {
    get slots(): ["base"] {
      if (!nested) {
        nested = true;
        expect(recipe().base()).toBe("root old");
      }

      return ["base"];
    },
    class: "old",
  };
  const recipe = liteTV({slots: {base: "root"}, compoundSlots: [rule]});

  expect(recipe().base()).toBe("root old");
  rule.class = "new";
  expect(recipe().base()).toBe("root new");
  expect(recipe().base()).toBe("root new");
});

test("a nested slot retarget invalidates both the index and the outer static result", () => {
  const rule: {slots: ("base" | "icon")[]; class: string} = {slots: ["base"], class: "old"};
  let armed = false;
  const recipe = liteTV(
    {slots: {base: "root", icon: "other"}, variants, compoundSlots: [rule]},
    {
      twMerge(value) {
        if (armed) {
          armed = false;
          rule.slots = ["icon"];
          rule.class = "new";
          expect(recipe({size: "sm"}).icon()).toBe("other new");
        }

        return value;
      },
    },
  );

  recipe({size: "lg"});
  recipe({size: "lg"});
  armed = true;
  expect(recipe().base()).toBe("root old");
  expect(recipe().base()).toBe("root");
  expect(recipe().icon()).toBe("other new");
});

test("unsafe nested metadata drops the old cache and can become cacheable again", () => {
  const rule: {class: (string | number)[]} = {class: ["old"]};
  let armed = false;
  const recipe = liteTV(
    {slots: {base: "root"}, variants, compoundVariants: [rule]},
    {
      twMerge(value) {
        if (armed) {
          armed = false;
          // A non-finite array member makes the compound snapshot unsafe.
          rule.class = ["temporary", Number.NaN];
          expect(recipe().base()).toBe("root temporary");
        }

        return value;
      },
    },
  );

  recipe();
  recipe();
  armed = true;
  expect(recipe({size: "sm"}).base()).toBe("root small old");
  expect(recipe({size: "sm"}).base()).toBe("root small temporary");
  rule.class = ["new"];
  expect(recipe({size: "sm"}).base()).toBe("root small new");
  expect(recipe()).toBe(recipe());
});

test("a reentrant class map getter cannot replace the nested slot classes", () => {
  let current = "old";
  const rule = {
    class: {
      get base(): string {
        const value = current;

        if (value === "old") {
          current = "new";
          expect(recipe().base()).toBe("root new");
        }

        return value;
      },
      icon: "extra",
    },
  };
  const recipe = liteTV({slots: {base: "root", icon: "other"}, compoundVariants: [rule]});

  expect(recipe().base()).toBe("root old");
  expect(recipe().base()).toBe("root new");
  expect(recipe().icon()).toBe("other extra");
});

test.each([
  ["static", false],
  ["static", true],
  ["dynamic", false],
  ["dynamic", true],
] as const)("%s reentry during a slot reindex, retarget=%s", (mode, retarget) => {
  const props = mode === "dynamic" ? {size: "lg" as const} : undefined;
  type Target = "base" | "icon" | "extra";
  let target: Target = "base";
  let reads = 0;
  let nested: string | undefined;
  const rule = {
    get slots(): Target[] {
      const next = target;

      // Reenter during the index build, after the guard has taken its snapshot.
      if (next === "icon" && ++reads === (retarget ? 4 : 3)) {
        if (retarget) target = "extra";
        nested = recipe(props).icon();
      }

      return [next];
    },
    class: "rule",
  };
  const recipe = liteTV({
    slots: {base: "root", icon: "other", extra: "more"},
    variants,
    compoundSlots: [rule],
  });

  recipe(props);
  recipe(props);
  target = "icon";
  recipe(props);
  expect(nested).toBe(retarget ? "other" : "other rule");
  expect(recipe(props).extra()).toBe(retarget ? "more rule" : "more");
  target = "icon";
  expect(recipe(props).icon()).toBe("other rule");
  expect(recipe(props).extra()).toBe("more");
});

test.each(["static", "dynamic"])("%s nested reads never see partially updated targets", (mode) => {
  const props = mode === "dynamic" ? {size: "lg" as const} : undefined;
  const first: {slots: ("base" | "icon")[]; class: string} = {slots: ["base"], class: "moved"};
  let reads = 0;
  let nested: string | undefined;
  const second = {
    get slots(): ["icon"] {
      // The first read records the guard, the next builds the index.
      if (first.slots[0] === "icon" && ++reads === 2) {
        nested = recipe(props).icon();
      }

      return ["icon"];
    },
    class: "fixed",
  };
  const recipe = liteTV({
    slots: {base: "root", icon: "other"},
    variants,
    compoundSlots: [first, second],
  });

  recipe(props);
  expect(recipe(props).icon()).toBe("other fixed");
  first.slots = ["icon"];
  const result = recipe(props);

  expect(nested).toBe("other moved fixed");
  expect(result.icon()).toBe("other moved fixed");
  expect(recipe(props).icon()).toBe("other moved fixed");
  expect(recipe(props).base()).toBe(props ? "root large" : "root");
});
