import {describe, expect, test} from "vitest";

import {falsyToString, joinObjects} from "../utils";

test("joinObjects preserves the target and treats prototype names as own keys", () => {
  const target = {icon: "one"};
  const joined = joinObjects(target, {icon: "two", constructor: "label", ["__proto__"]: "own"});

  expect(joined).toBe(target);
  expect(joined.icon).toBe("one two");
  expect(joined.constructor).toBe("label");
  expect(joined.__proto__).toBe("own");
  expect(Object.getPrototypeOf(joined)).toBe(Object.prototype);
});

describe("falsyToString", () => {
  test("returns a string when given a boolean", () => {
    expect(falsyToString(true)).toBe("true");
    expect(falsyToString(false)).toBe("false");
  });

  test("returns 0 when given 0", () => {
    expect(falsyToString(0)).toBe("0");
  });

  test("returns the original value when given a value other than 0 or a boolean", () => {
    expect(falsyToString("test")).toBe("test");
    expect(falsyToString(4)).toBe(4);
    expect(falsyToString(null)).toBe(null);
  });
});
