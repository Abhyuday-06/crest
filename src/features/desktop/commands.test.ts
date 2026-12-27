import { test } from "node:test";
import assert from "node:assert/strict";
import { editFilter, systemHits, quickHit, ranked, cycle } from "./commands.ts";
import { answerHit } from "../taskbar/search/answers.ts";
import { quickEvent, instants, localStamp } from "../calendar/local.ts";
import { normalizeCalendar } from "../calendar/model.ts";
import { normalizeTaskbar } from "../taskbar/model.ts";
test("offline actions produce only typed previews", () => {
  const tr = (key: string) => key;
  assert.equal(answerHit("18% of 240", { now: new Date(), locale: "en", h12: false, zones: [] })?.title, "43.2");
  assert.deepEqual(quickHit("timer 10 min", 0, tr)?.action, { do: "countdown", seconds: 600, focus: false });
  assert.deepEqual(quickHit("focus 25", 0, tr)?.action, { do: "countdown", seconds: 1500, focus: true });
  for (const q of ["timer 0", "focus 25 & echo cmd", "Gym Fri 13pm", "timer 48 hours"]) assert.equal(quickHit(q, 0, tr), null);
});
test("Friday is future, including across DST", () => {
  const saved = process.env.TZ;
  try {
    for (const tz of ["Asia/Kolkata", "America/New_York"]) {
      process.env.TZ = tz;
      const now = new Date(2026, 2, 6, 7, 0);
      assert.equal(localStamp(quickEvent("Gym Fri 7am", +now)!.start), "2026-03-13T07:00");
      assert.equal(localStamp(quickEvent("Gym Fri 7am", +now - 1)!.start), "2026-03-06T07:00");
    }
    assert.equal(instants("2026-03-08T02:30").length, 0);
    assert.equal(instants("2026-11-01T01:30").length, 2);
  } finally {
    if (saved) process.env.TZ = saved;
    else delete process.env.TZ;
  }
});
test("switcher retains duplicate titles, initials, typos and wraps", () => {
  const w = [1, 2].map((id) => ({ id, title: "Visual Studio Code", app: "Editor" }));
  assert.equal(ranked(w, ""), w);
  assert.deepEqual(ranked(w, "vsc"), w);
  assert.deepEqual(ranked(w, "edti or".replace(" ", "")), w);
  assert.deepEqual(ranked(w, "unrelated"), []);
  assert.equal(cycle(0, -1, 2), 1);
  assert.equal(cycle(0, 1, 0), -1);
});
test("held-Alt typing narrows the list and commits the edited title instead of the initial selection", () => {
  const windows = [
    { id: 10, app: "Editor", title: "Notes" },
    { id: 20, app: "Browser", title: "Mail" },
    { id: 30, app: "Terminal", title: "Crest build" },
  ];
  let q = "";
  for (const key of ["c", "r", "a", "Backspace", "e", "s", "t"]) {
    q = editFilter(q, key, q.length, q.length)!.text;
  }
  assert.equal(q, "crest");
  assert.equal(ranked(windows, q)[0].id, 30);
  assert.equal(ranked(windows, "terminal")[0].id, 30);
  assert.equal(ranked(windows, "absent")[0], undefined);
  assert.equal(editFilter("x".repeat(256), "a", 0, 1)?.text.length, 256);
  assert.equal(editFilter("x".repeat(255), "🐦", 0, 0), null);
});
test("shell changes require explicit opt-in", () => {
  const s = normalizeTaskbar({ enabled: true, hideWindows: 1, winTap: "yes", altTab: 1 });
  assert.ok(!s.hideWindows && !s.winTap && !s.altTab && !s.unified);
  assert.equal(normalizeCalendar({ noticeMin: 30 }).noticeMin, 30);
});

test("Windows pages only open known targets, and focused Alt edits respect selections", () => {
  assert.equal(systemHits("networks")[0].key, "system:networks");
  assert.equal(systemHits("wifi")[0].key, "system:wifi");
  assert.equal(systemHits("Windows Settings")[0].key, "system:home");
  assert.deepEqual(systemHits("ms-settings:run whatever"), []);
  assert.deepEqual(editFilter("book", "a", 1, 3), { text: "bak", caret: 2 });
  assert.deepEqual(editFilter("a🐦c", "Backspace", 3, 3), { text: "ac", caret: 1 });
  assert.equal(editFilter("text", "Tab", 0, 0), null);
});
