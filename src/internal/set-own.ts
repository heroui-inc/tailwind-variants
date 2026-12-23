// Public slot objects retain Object.prototype. Assignment to __proto__
// would invoke its setter instead of creating a slot.
export const setOwn = (target: Record<string, any>, key: string, value: unknown): void => {
  if (key === "__proto__") {
    Object.defineProperty(target, key, {
      value,
      writable: true,
      enumerable: true,
      configurable: true,
    });
  } else {
    target[key] = value;
  }
};
