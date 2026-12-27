import { test } from "node:test";
import assert from "node:assert/strict";
import { normalizeClosed } from "./parts.ts";
import { foldBattery, nextFace, rotationOrder, ROTATION_MS } from "./rotation.ts";

test("the compact status rotates through charge, the music wave and date without an unread total", () => {
  const order = rotationOrder(true, true, false);
  assert.deepEqual(order, ["battery", "equalizer", "date"]);
  assert.equal(ROTATION_MS, 6000);
  assert.equal(nextFace(order, "battery", false), "equalizer");
  assert.equal(nextFace(order, "equalizer", false), "date");
  assert.equal(nextFace(order, "date", false), "battery");
  assert.equal(nextFace(order, "battery", true), null);
});

test("skip missing battery, stopped playback and a date already shown beside the clock", () => {
  assert.deepEqual(rotationOrder(false, true, false), ["equalizer", "date"]);
  assert.deepEqual(rotationOrder(true, false, false), ["battery", "date"]);
  assert.deepEqual(rotationOrder(true, true, true), ["battery", "equalizer"]);
  assert.deepEqual(rotationOrder(false, false, true), []);
  assert.equal(nextFace([], "battery", false), null);
  assert.equal(nextFace(["date"], "date", false), null);
  assert.equal(nextFace(["battery", "date"], "equalizer", false), "battery");
});

test("the preset battery moves into the rotation but custom readings stay visible", () => {
  assert.ok(foldBattery([{ id: "battery" }]));
  assert.ok(!foldBattery([]));
  assert.ok(!foldBattery([{ id: "cpu" }]));
  assert.ok(!foldBattery([{ id: "battery", reserveTime: true }]));
  assert.ok(!foldBattery([{ id: "battery" }, { id: "ram" }]));
});

test("compact rotation is on for existing profiles and a saved opt-out restores the original parts", () => {
  const profile = { order: ["clock", "gmail"], parts: { gmail: true, clock: true } };
  const closed = normalizeClosed(profile);
  assert.equal(closed.rotateMail, true);
  assert.equal(normalizeClosed({ rotateMail: "false" }).rotateMail, true);
  assert.deepEqual(normalizeClosed({ ...profile, rotateMail: false }), { ...closed, rotateMail: false });
});
