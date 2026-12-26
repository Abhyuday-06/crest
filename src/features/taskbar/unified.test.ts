import { test } from "node:test";
import assert from "node:assert/strict";
import { activity, unifiedZones } from "./unified.ts";
import { enqueue } from "../notices/burst.ts";
import { fitBar } from "./fit.ts";
test("interruptions expire back to the timer then the song", () => {
  const s = { drop: false, finished: false, notice: false, reminder: false, device: false, timer: false, playing: true };
  assert.equal(activity({ ...s, reminder: true, timer: true }), "reminder");
  assert.equal(activity({ ...s, notice: true, reminder: true }), "notice");
  assert.equal(activity({ ...s, timer: true }), "timer");
  assert.equal(activity(s), "playing");
});
test("unified bar budgets each half instead of shifting the centre", () => {
  assert.deepEqual(unifiedZones({ left: [], center: ["start", "apps", "clock"], right: ["crest", "status"] }), {
    left: ["start", "apps"],
    center: ["crest"],
    right: ["clock", "status"],
  });
  const fit = fitBar(
    {
      balanced: true,
      split: null,
      inner: 800,
      gap: 0,
      row: false,
      apps: "left",
      count: 20,
      full: 40,
      compact: 30,
      zones: {
        left: [{ id: "start", w: 40 }],
        center: [{ id: "crest", w: 200 }],
        right: [
          { id: "status", w: 60 },
          { id: "weather", w: 260, gives: "widget" },
        ],
      },
      more: 30,
    },
    null,
  );
  assert.deepEqual(fit.hide, ["weather"]);
  assert.equal(fit.visible, 7);
});

test("a burst is bounded, forgets withdrawn notices and expires stale cards", () => {
  const ids = new Set(["a", "b", "c", "d", "e"]);
  let list: ReturnType<typeof enqueue> = [];
  for (const id of ids) list = enqueue(list, id, 0, ids);
  assert.deepEqual(
    list.map((r) => r.id),
    ["b", "c", "d", "e"],
  );
  ids.delete("d");
  list = enqueue(list, "c", 1, ids);
  assert.deepEqual(
    list.map((r) => r.id),
    ["b", "e", "c"],
  );
  assert.deepEqual(
    enqueue(list, "a", 25001, ids).map((r) => r.id),
    ["a"],
  );
});
