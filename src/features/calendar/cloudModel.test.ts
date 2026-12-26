import { test } from "node:test";
import assert from "node:assert/strict";
import { toEvent, upload } from "./cloudModel.ts";
import { mergeAgenda } from "./local.ts";

test("Outlook UTC and Google offsets produce the same instant and one feed entry", () => {
  const input = {
    id: "42",
    title: "Gym",
    start: "2027-01-01T07:00:00+05:30",
    end: "2027-01-01T08:00:00+05:30",
    url: null,
    location: null,
    allDay: false,
  };
  const g = toEvent("google", input)!;
  const ms = toEvent("outlook", { ...input, start: "2027-01-01T01:30:00.0000000", end: "2027-01-01T02:30:00.0000000" })!;
  assert.equal(ms.start, g.start);
  assert.equal(mergeAgenda({ events: [g, ms], calendars: [], sources: [], fetchedAt: 1 }, []).events.length, 1);
  assert.equal(toEvent("google", { ...input, end: "bad" }), null);
  assert.deepEqual(upload(g), upload(g));
});
test("all-day dates retain exclusive local end dates across DST", () => {
  const e = toEvent("google", { id: "day", title: null, start: "2026-03-08", end: "2026-03-09", url: null, location: null, allDay: true })!;
  assert.equal(upload(e).end, "2026-03-09");
  assert.equal(upload(e).start, "2026-03-08");
});
