import {tv} from "../dist/index.js";

import assert from "node:assert/strict";

// Run in a fresh process. Heap measurements should never warm the timed suites.
if (!global.gc) throw new Error("Run node --expose-gc benchmark/override-retention.mjs");

const button = tv({base: "inline-flex"});
const hot = {className: "shadow-sm"};
const heapUsed = () => {
  global.gc();
  global.gc();

  return process.memoryUsage().heapUsed;
};

// The second sighting admits each override. Keep one entry hot across rotations.
const run = (start, end) => {
  for (let i = start; i < end; i++) {
    const props = {className: `w-[${i}px]`};
    const expected = `inline-flex ${props.className}`;

    assert.equal(button(props), expected);
    assert.equal(button(props), expected);
    assert.equal(button(hot), "inline-flex shadow-sm");
  }
};

run(-5000, 0);
const initial = heapUsed();
let start = 0;

for (const end of [10_000, 50_000, 100_000]) {
  run(start, end);
  console.log(`${end} distinct overrides, heap change after GC (bytes) = ${heapUsed() - initial}`);
  start = end;
}

// Keep the recipe reachable through the last collection.
assert.equal(button(hot), "inline-flex shadow-sm");
