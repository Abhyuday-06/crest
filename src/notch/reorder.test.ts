import { test } from "node:test";
import assert from "node:assert/strict";
import { edgeSpeed, insertion, reorder } from "./reorder.ts";

const slots = [
  { id: "a", start: 0, end: 42 },
  { id: "b", start: 44, end: 126 },
  { id: "c", start: 128, end: 170 },
];
test("dock insertion accounts for a wide active name, both directions, and a release at the centre", () => {
  assert.deepEqual(insertion(slots, "a", 85), { to: 1, at: 126 });
  assert.deepEqual(insertion(slots, "c", 85), { to: 1, at: 44 });
  assert.deepEqual(insertion(slots, "a", 169), { to: 2, at: 170 });
  assert.deepEqual(insertion(slots, "c", 1), { to: 0, at: 0 });
  assert.equal(insertion(slots, "b", 80), null);
  assert.equal(insertion(slots, "gear", 45), null);
  assert.equal(insertion(slots.slice(0, 1), "a", 10), null);
  assert.equal(insertion(slots, "a", Number.NaN), null);
});
test("moving visible widgets retains hidden slots, data and immutable settings", () => {
  const list = ["a", "hidden", "b", "c"].map((id) => ({ id, enabled: id !== "hidden" }));
  const key = (item: (typeof list)[number]) => item.id;
  const after = reorder(list, ["a", "b", "c"], "a", 2, key);
  assert.deepEqual(after.map(key), ["b", "hidden", "c", "a"]);
  assert.equal(after[1], list[1]);
  assert.equal(after[3], list[0]);
  assert.equal(reorder(list, ["a", "b", "c"], "b", 1, key), list);
  assert.equal(reorder(list, ["b", "a", "c"], "b", 2, key), list);
  assert.equal(reorder(list, ["b", "b", "c"], "b", 2, key), list);
  assert.equal(reorder(list, ["b", "c"], "b", -1, key), list);
  assert.deepEqual(
    reorder(["clock", "music", "gmail"], ["clock", "gmail"], "gmail", 0, (id) => id),
    ["gmail", "music", "clock"],
  );
});
test("only the inside edges of crowded strips scroll during drag", () => {
  assert.equal(edgeSpeed(0, 10, 210), 0);
  assert.equal(edgeSpeed(110, 10, 210), 0);
  assert.equal(edgeSpeed(12, 10, 210), -10);
  assert.equal(edgeSpeed(208, 10, 210), 10);
});
