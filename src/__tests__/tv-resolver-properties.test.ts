import type {AnyRecord, MergeAdapter, RuntimeTV} from "../internal/types.js";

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

const wideRecipe = (width: number) => ({
  base: "root",
  variants: Object.fromEntries(
    Array.from({length: width}, (_, i) => ["axis" + i, {false: "option-" + i}]),
  ),
});

const inspect = (options: AnyRecord, parts: MergeAdapter["parts"]) =>
  createClassResolver(resolveOptions(options), {parts, override: (core) => core});

describe("scratch list ownership", () => {
  test("a failed merge never returns its partial list to the pool", () => {
    const failed = new WeakSet<readonly string[]>();
    const error = new Error("merge");
    const fail = (list: readonly string[]) => {
      failed.add(list);
      throw error;
    };

    for (const options of [{base: "plain"}, wideRecipe(5), {slots: {base: "slot"}}]) {
      expect(inspect(options, fail)).toThrow(error);
      expect(
        inspect({base: "ok"}, (list) => {
          expect(failed.has(list)).toBe(false);

          return list[0];
        })(),
      ).toBe("ok");
    }
  });

  test("clears the used prefix and reuses up to 256 entries, including the base", () => {
    const previous = new WeakSet<readonly string[]>();
    const oversized = new WeakSet<readonly string[]>();

    inspect(wideRecipe(255), (list, count) => {
      previous.add(list);
      expect(count).toBe(256);

      return "";
    })();
    inspect({base: "short"}, (list, count) => {
      expect(previous.has(list)).toBe(true);
      expect(count).toBe(1);
      expect(list).toHaveLength(256);
      expect(list.slice(count).every((value) => value === "")).toBe(true);

      return list[0];
    })();
    inspect(wideRecipe(256), (list, count) => {
      expect(count).toBe(257);
      oversized.add(list);

      return "";
    })();
    inspect({}, (list, count) => {
      expect(oversized.has(list)).toBe(false);
      expect(count).toBe(0);

      return "";
    })();
  });
});

describe.each(entries)("%s resolver properties", (_, make) => {
  test("long, short, and empty merges only use the current prefix", () => {
    for (const width of [0, 1, 3, 17, 64, 255, 256, 1024]) {
      const expected = Array.from({length: width}, (_, i) => "option-" + i);
      const recipe = make(wideRecipe(width));

      expect(recipe()).toBe(["root", ...expected].join(" "));
      expect(make({base: "short"})()).toBe("short");
      expect(make({})()).toBe("");
      const slots = make({slots: {base: "base", icon: "icon", empty: ""}})();

      if (typeof slots === "string") throw new Error("Expected slot functions");
      expect([slots.base(), slots.icon(), slots.empty()]).toEqual(["base", "icon", ""]);
    }
  });

  test("failed reads during collection preserve the exception and allow retry", () => {
    const error = new Error("read");
    let fail = true;
    const recipe = make({
      base: "root",
      variants: {
        active: {true: "enabled"},
        tone: {
          get primary() {
            if (fail) {
              fail = false;
              throw error;
            }

            return "primary";
          },
        },
      },
    });
    const run = () => recipe({active: true, tone: "primary"});

    expect(run).toThrow(error);
    expect(make({base: "short"})()).toBe("short");
    expect(run()).toBe("root enabled primary");
    expect(run()).toBe("root enabled primary");
  });
});

describe.each(entries)("%s cache properties", (_, make) => {
  test("cold slot overrides keep explicit values and follow omitted defaults", () => {
    const cases = [
      [undefined, "negative"],
      [null, ""],
      [false, "negative"],
      [true, "positive"],
      [0, "zero"],
      ["", "negative"],
    ] as const;

    for (const [value, expected] of cases) {
      for (const props of value === undefined
        ? [undefined, {}, {id: "ignored"}, {tone: value}]
        : [{tone: value}]) {
        const recipe = make({
          slots: {base: "root", icon: "glyph"},
          variants: {
            tone: {false: "negative", true: "positive", 0: "zero"},
            active: {true: "active"},
          },
          defaultVariants: {tone: false},
          compoundSlots: [{slots: ["icon"], active: true, class: "lit"}],
        });
        const held = recipe(props);

        if (typeof held === "string") throw new Error("Expected slots");
        if (props && "tone" in props) Object.assign(props, {tone: "changed"});
        recipe.defaultVariants.tone = true;

        expect(held.base()).toBe(["root", expected].filter(Boolean).join(" "));
        expect(held.base({active: true})).toBe(
          ["root", value === undefined ? "positive" : expected, "active"].filter(Boolean).join(" "),
        );
        expect(held.icon({active: true})).toBe("glyph lit");
      }
    }
  });

  test.each([false, true])("slot overrides can pin a default (compounds=%s)", (compounds) => {
    const recipe = make({
      slots: {base: "root"},
      variants: {
        tone: {soft: {base: "soft"}, bold: {base: "bold"}},
        active: {true: {base: "active"}},
      },
      defaultVariants: {tone: "soft"},
      compoundSlots: compounds
        ? [{slots: ["base"], tone: "soft", active: true, class: "ring"}]
        : [],
    });
    const first = recipe({tone: "soft"});
    const held = recipe();

    if (typeof first === "string" || typeof held === "string") throw new Error("Expected slots");
    expect(recipe({})).toBe(held);
    expect(recipe({tone: undefined})).toBe(held);
    expect(recipe({tone: "soft"})).toBe(held);

    recipe.defaultVariants.tone = "bold";
    expect(held.base()).toBe("root soft");
    expect(held.base({className: "extra"})).toBe("root soft extra");
    expect(held.base({active: true})).toBe("root bold active");
    const expected = compounds ? "root soft active ring" : "root soft active";

    expect(first.base({tone: "soft", active: true})).toBe(expected);
    expect(held.base({tone: "soft", active: true})).toBe(expected);
  });

  test("dynamic slot overrides track explicit and omitted defaults independently per axis", () => {
    const recipe = make({
      slots: {base: "root"},
      variants: {
        tone: {false: "negative", true: "positive"},
        size: {sm: "small", lg: "large"},
        active: {true: "active"},
      },
      defaultVariants: {tone: false, size: "sm"},
    });

    recipe();
    const held = [];

    // All four selections initially render alike. Only omitted axes follow later edits.
    for (const tone of [undefined, false]) {
      for (const size of [undefined, "sm"]) {
        const slots = recipe({
          active: true,
          ...(tone === undefined ? {} : {tone}),
          ...(size === undefined ? {} : {size}),
        });

        if (typeof slots === "string") throw new Error("Expected slots");
        expect(recipe({active: true, tone, size})).toBe(slots);
        held.push({slots, tone, size});
      }
    }

    recipe.defaultVariants.tone = true;
    recipe.defaultVariants.size = "lg";
    for (const {slots, tone, size} of held) {
      const expectedTone = tone === undefined ? "positive" : "negative";
      const expectedSize = size === undefined ? "large" : "small";

      expect(slots.base()).toBe("root negative small active");
      expect(slots.base({active: false})).toBe(`root ${expectedTone} ${expectedSize}`);
      expect(slots.base({size: "sm"})).toBe(`root ${expectedTone} small active`);
    }
  });

  test("rebuilding a theme updates extended slots without changing the original recipe", () => {
    const createBadge = (accent: string) => {
      const parent = make({
        slots: {base: "inline-flex"},
        variants: {tone: {accent: {base: accent}}},
      });

      return make({extend: parent, slots: {base: "rounded"}});
    };
    const props = {tone: "accent"};
    const original = createBadge("bg-blue-600");

    original(props);
    const held = original(props);

    if (typeof held === "string") throw new Error("Expected slots");
    expect(held.base()).toBe("inline-flex rounded bg-blue-600");

    const updated = createBadge("bg-green-600");

    updated(props);
    const next = updated(props);

    if (typeof next === "string") throw new Error("Expected slots");
    expect(next.base()).toBe("inline-flex rounded bg-green-600");
    expect(updated(props)).toBe(next);
    expect(original(props)).toBe(held);
    expect(held.base()).toBe("inline-flex rounded bg-blue-600");
    expect(held.base(props)).toBe("inline-flex rounded bg-blue-600");
  });

  test("sparse calls include condition-only keys after the variant axes", () => {
    const recipe = make({
      slots: {base: "root", icon: "glyph"},
      variants: {size: {sm: "small"}, tone: {light: "light"}},
      defaultVariants: {size: "sm"},
      compoundVariants: [{size: "sm", selected: true, class: "picked"}],
      compoundSlots: [{slots: ["icon"], selected: true, flagged: true, class: "flag"}],
    });

    recipe({});
    const inputs = [undefined, false, true];
    for (const selected of inputs) {
      for (const flagged of inputs) {
        const props = {selected, flagged, id: "ignored"};
        const slots = recipe(props);

        if (typeof slots === "string") throw new Error("Expected slots");
        expect(slots.base()).toBe(selected ? "root small picked" : "root small");
        expect(slots.icon()).toBe(selected && flagged ? "glyph flag" : "glyph");
        expect(recipe({...props, id: "another"})).toBe(slots);
      }
    }
  });

  test("a condition still reads an axis with an undefined option map", () => {
    const recipe = make({
      slots: {base: "root"},
      variants: {active: undefined},
      compoundVariants: [{active: true, class: "enabled"}],
    });

    recipe();
    const result = recipe({active: true});

    if (typeof result === "string") throw new Error("Expected slots");
    expect(result.base()).toBe("root enabled");
  });

  test("an option getter cannot fill an absent default mid-computation", () => {
    const defaults: AnyRecord = {};
    const recipe = make({
      slots: {base: "root"},
      variants: {
        active: {
          get true() {
            defaults.size = "lg";

            return "active";
          },
        },
        size: {lg: "large"},
      },
      defaultVariants: defaults,
    });

    recipe();
    const before = recipe({active: true});
    const after = recipe({active: true});

    if (typeof before === "string" || typeof after === "string") throw new Error("Expected slots");
    expect(before.base()).toBe("root active");
    expect(after.base()).toBe("root active large");
    delete defaults.size;
    expect(recipe({active: true})).toBe(before);
  });

  test("a missing default stays absent from the dynamic key across a merge", () => {
    let armed = false;
    const recipe = make(
      {
        slots: {base: "root", icon: "glyph"},
        variants: {active: {true: "active"}, size: {lg: "large"}},
      },
      {
        twMerge(input) {
          if (armed) {
            armed = false;
            recipe.defaultVariants.size = "lg";
          }
          return input;
        },
      },
    );

    recipe();
    armed = true;
    const before = recipe({active: true});
    const after = recipe({active: true});

    if (typeof before === "string" || typeof after === "string") throw new Error("Expected slots");
    expect(before.base()).toBe("root active");
    expect(after.base()).toBe("root active large");
    delete recipe.defaultVariants.size;
    expect(recipe({active: true})).toBe(before);
  });

  // Compare all three-step input histories with an independent class model.
  // In particular, null as a default can select "false", while an explicit
  // null suppresses the axis. Both still satisfy a false compound condition.
  test.each([false, true])("null, omitted and literal keys stay distinct (slots=%s)", (slotted) => {
    const inputs = [null, undefined, "null", false, true] as const;
    const histories = inputs.flatMap((a) => inputs.flatMap((b) => inputs.map((c) => [a, b, c])));

    for (const history of histories) {
      const rule = {tone: false, class: "muted"};
      const recipe = make({
        ...(slotted ? {slots: {base: "root"}} : {base: "root"}),
        variants: {tone: {false: "off", true: "on", null: "literal"}},
        defaultVariants: {tone: null},
        compoundVariants: [rule],
      });

      for (const tone of history) {
        const option = tone === null ? "" : tone === "null" ? "literal" : tone ? "on" : "off";
        const compound = tone == null || tone === false ? rule.class : "";
        const expected = ["root", option, compound].filter(Boolean).join(" ");
        const props = tone === undefined ? undefined : {tone};
        const result = recipe(props);

        expect(typeof result === "string" ? result : result.base()).toBe(expected);
        expect(recipe(props)).toBe(recipe(props));
      }
    }
  });

  test("edits and retargeting agree with the live rule for every short history", () => {
    const actions = ["keep", "edit", "move", "both"] as const;
    const histories = actions.flatMap((a) => actions.flatMap((b) => actions.map((c) => [a, b, c])));

    for (const history of histories) {
      const rule = {slots: ["base"], class: "first"};
      const recipe = make({
        slots: {base: "root", icon: "glyph"},
        variants: {active: {false: "off"}},
        defaultVariants: {active: null},
        compoundSlots: [rule],
      });
      const check = (drop: boolean) => {
        const result = drop ? recipe({active: null}) : recipe();

        if (typeof result === "string") throw new Error("Expected slot functions");
        const suffix = (key: string) => (rule.slots[0] === key ? " " + rule.class : "");

        expect(result.base()).toBe((drop ? "root" : "root off") + suffix("base"));
        expect(result.icon()).toBe("glyph" + suffix("icon"));

        return result;
      };

      check(false);
      for (const action of history) {
        if (action === "move" || action === "both") {
          rule.slots[0] = rule.slots[0] === "base" ? "icon" : "base";
        }
        if (action === "edit" || action === "both") {
          rule.class = rule.class === "first" ? "second" : "first";
        }
        const dynamic = check(true);
        const defaults = check(false);

        expect(recipe({active: null})).toBe(dynamic);
        expect(recipe()).toBe(defaults);
      }
    }
  });

  test.each([false, true])(
    "merge-time default edits preserve every input history (slots=%s)",
    (slotted) => {
      const inputs = [null, undefined, "null", true, false] as const;
      const expected = (value: (typeof inputs)[number]) =>
        value === "null" ? "literal" : value ? "on" : "off";

      for (const before of inputs) {
        for (const after of inputs) {
          let armed = false;
          const recipe = make(
            {
              ...(slotted ? {slots: {base: "root"}} : {base: "root"}),
              variants: {active: {false: "off", true: "on", null: "literal"}, bold: {true: "bold"}},
              defaultVariants: {active: before},
            },
            {
              twMerge(value) {
                if (armed) {
                  armed = false;
                  recipe.defaultVariants.active = after;
                }

                return value;
              },
            },
          );
          const render = (active?: null) => {
            const result = recipe({bold: true, active});

            return typeof result === "string" ? result : result.base();
          };

          recipe();
          armed = true;
          expect(render()).toBe("root " + expected(before) + " bold");
          expect(armed).toBe(false);
          for (const current of [after, before, after]) {
            recipe.defaultVariants.active = current;
            expect(render()).toBe("root " + expected(current) + " bold");
            expect(render(null)).toBe("root bold");
          }
        }
      }
    },
  );

  test("overrides never read inactive classes or conditions on unrelated targets", () => {
    const fail = () => {
      throw new Error("inactive read");
    };
    const recipe = make({
      slots: {base: "root", icon: "glyph"},
      variants: {size: {sm: "small", lg: "large"}},
      compoundVariants: [
        {
          size: "lg",
          get class() {
            return fail();
          },
        },
      ],
      compoundSlots: [{slots: ["icon"], size: "lg", class: "lit"}],
    });
    const held = recipe();

    if (typeof held === "string") throw new Error("Expected slots");
    Object.defineProperty(recipe.compoundSlots[0], "size", {get: fail});
    expect(held.base({size: "sm"})).toBe("root small");
    expect(held.base({className: "extra"})).toBe("root extra");
  });

  test("held overrides preserve rule order across repeated live target edits", () => {
    const lists = [[], ["base"], ["icon", "base"], ["icon", "icon"], ["base", "icon", "base"]];
    const targets = ["label"];
    const recipe = make(
      {
        slots: {base: "root", icon: "glyph", label: "other"},
        variants: {active: {true: "on"}},
        compoundSlots: [
          {slots: ["base", "icon"], active: true, class: "first"},
          ...Array.from({length: 32}, () => ({slots: ["label"], active: true, class: "unrelated"})),
          {slots: targets, active: true, class: "hit"},
          {slots: ["base", "icon"], active: true, class: "last"},
        ],
      },
      {twMerge: false},
    );
    const held = recipe();

    if (typeof held === "string") throw new Error("Expected slots");
    for (const first of lists) {
      for (const second of lists) {
        for (const next of [first, second, first]) {
          targets.splice(0, targets.length, ...next);
          for (const key of ["base", "icon"]) {
            const prefix = key === "base" ? "root on" : "glyph";
            const hits = next.filter((target) => target === key).length;

            expect(held[key]({active: true})).toBe(
              prefix + " first" + " hit".repeat(hits) + " last",
            );
          }
        }
      }
    }
  });

  test("held overrides follow numeric and repeated targets and own enumerable classes", () => {
    const targets = [1, 1];
    const classes = Object.create({1: "inherited"});

    Object.defineProperty(classes, "1", {value: "hidden", enumerable: false});
    const recipe = make(
      {
        slots: {1: "item"},
        variants: {active: {true: {1: "on"}}},
        compoundVariants: [{active: true, class: classes, className: {1: "own"}}],
        compoundSlots: [{slots: targets, active: true, class: "hit"}],
      },
      {twMerge: false},
    );
    const held = recipe();

    if (typeof held === "string") throw new Error("Expected slots");
    expect(held[1]({active: true})).toBe("item on own hit hit");
    targets.pop();
    expect(held[1]({active: true})).toBe("item on own hit");
  });

  test.each(["compoundVariants", "compoundSlots"])(
    "held overrides and parent calls agree after every short %s edit history",
    (field) => {
      const actions = ["keep", "edit", "move", "both"] as const;

      for (const first of actions) {
        for (const second of actions) {
          const targets = ["base"];
          const rule = {size: "lg", class: "a", ...(field === "compoundSlots" && {slots: targets})};
          const recipe = make({
            slots: {base: "root", icon: "glyph"},
            variants: {size: {lg: "large"}},
            [field]: [rule],
          });

          recipe();
          const held = recipe();

          if (typeof held === "string") throw new Error("Expected slots");
          for (const action of [first, second]) {
            if (action === "edit" || action === "both") rule.class = rule.class === "a" ? "b" : "a";
            if (action === "move" || action === "both") {
              if (field === "compoundSlots") targets[0] = targets[0] === "base" ? "icon" : "base";
              else rule.size = rule.size === "lg" ? "sm" : "lg";
            }
            const suffix = (key: string) =>
              rule.size === "lg" && targets[0] === key ? " " + rule.class : "";

            expect(held.base({size: "lg"})).toBe("root large" + suffix("base"));
            expect(held.icon({size: "lg"})).toBe("glyph" + suffix("icon"));
            expect(held.base({class: "extra"})).toBe("root extra");
          }

          // Restore without a parent call in between. A lazy first match on
          // the held result must never seed the parent with transient classes.
          rule.size = "lg";
          rule.class = "a";
          targets[0] = "base";
          const result = recipe({size: "lg"});

          if (typeof result === "string") throw new Error("Expected slots");
          expect(result.base()).toBe("root large a");
          expect(result.icon()).toBe("glyph");
          expect(recipe({size: "lg"})).toBe(result);
        }
      }
    },
  );

  test("static snapshots track all axes, extra condition defaults and each slot", () => {
    const defaults = {tone: "light", size: "sm", active: true};
    const sizes = {sm: "small", lg: "large"};
    const recipe = make({
      slots: {base: "root", icon: "glyph"},
      variants: {empty: {}, tone: {light: "day", dark: "night"}, size: sizes},
      defaultVariants: defaults,
      compoundVariants: [{active: true, class: "selected"}],
    });

    const check = (base: string, icon: string) => {
      const result = recipe();

      if (typeof result === "string") throw new Error("Expected slot functions");
      expect([result.base(), result.icon()]).toEqual([base, icon]);
      expect(recipe()).toBe(result);
    };

    recipe();
    check("root day small selected", "glyph");
    defaults.tone = "dark";
    check("root night small selected", "glyph");
    sizes.sm = "compact";
    check("root night compact selected", "glyph");
    defaults.active = false;
    check("root night compact", "glyph");
    recipe.slots.icon = "symbol";
    check("root night compact", "symbol");
    defaults.size = "lg";
    check("root night large", "symbol");
  });

  test("an interrupted static snapshot cannot pair the old result with new defaults", () => {
    let armed = false;
    const rule = {active: true, class: "old"};
    const recipe = make(
      {
        base: "root",
        variants: {size: {sm: "small", lg: "large"}},
        defaultVariants: {
          size: "sm",
          get active(): boolean {
            if (armed) {
              armed = false;
              rule.class = "new";
              recipe.defaultVariants.size = "lg";
              expect(recipe()).toBe("root large new");
            }

            return true;
          },
        },
        compoundVariants: [rule],
      },
      {
        twMerge(classes) {
          if (classes === "root small old") armed = true;

          return classes;
        },
      },
    );

    recipe({size: "lg"});
    expect(recipe()).toBe("root small old");
    expect(recipe()).toBe("root large new");
    expect(recipe()).toBe("root large new");
  });

  test("an unchanged nested comparison preserves the cached slot result", () => {
    let armed = false;
    const recipe = make({
      slots: {base: "root"},
      compoundVariants: [
        {
          get class(): string {
            if (armed) {
              armed = false;
              recipe();
            }

            return "stable";
          },
        },
      ],
    });

    recipe();
    const cached = recipe();

    armed = true;
    expect(recipe()).toBe(cached);
    expect(armed).toBe(false);
  });

  test.each([
    [false, "initial"],
    [true, "initial"],
    [false, "nested"],
    [true, "nested"],
  ] as const)(
    "guard recording cannot pin the wrong class (slots=%s, nested class=%s)",
    (slotted, nested) => {
      let armed = false;
      const first = {tone: "x", class: "initial"};
      const second = {
        tone: "x",
        get class(): string {
          if (armed) {
            armed = false;
            first.class = nested;
            expect(render()).toBe("root tone " + nested + " suffix");
          }

          return "suffix";
        },
      };
      const recipe = make({
        ...(slotted ? {slots: {base: "root"}} : {base: "root"}),
        variants: {tone: {x: "tone"}},
        compoundVariants: [first, second],
      });
      const render = (): string => {
        const result = recipe({tone: "x"});

        return typeof result === "string" ? result : result.base();
      };

      render();
      render();
      first.class = "outer";
      armed = true;
      expect(render()).toBe("root tone " + nested + " suffix");
      first.class = "outer";
      expect(render()).toBe("root tone outer suffix");
      expect(render()).toBe("root tone outer suffix");
    },
  );

  test("a slot retarget during guard recording cannot revive the old index", () => {
    const first = {slots: ["base"], class: "moved"};
    let armed = false;
    const second = {
      slots: ["icon"],
      get class(): string {
        if (armed) {
          armed = false;
          first.slots[0] = "label";
          expect(render()).toEqual(["root", "glyph fixed", "text moved"]);
        }

        return "fixed";
      },
    };
    const recipe = make({
      slots: {base: "root", icon: "glyph", label: "text"},
      compoundSlots: [first, second],
    });
    const render = (): string[] => {
      const result = recipe();

      if (typeof result === "string") throw new Error("Expected slots");

      return [result.base(), result.icon(), result.label()];
    };

    render();
    render();
    first.slots[0] = "icon";
    armed = true;
    expect(render()).toEqual(["root", "glyph fixed", "text moved"]);
    first.slots[0] = "icon";
    expect(render()).toEqual(["root", "glyph moved fixed", "text"]);
  });
});
