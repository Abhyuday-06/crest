import { test } from "node:test";
import assert from "node:assert/strict";
import { restWhenStill } from "./rest.ts";

test("still glass can trim, moving glass stays awake without per-frame timers, and teardown restores memory", () => {
  let now = 0,
    serial = 0;
  let frame: (() => void) | undefined;
  const pending = new Map<number, { at: number; fn: () => void }>();
  const levels: boolean[] = [];
  const advance = (n: number) => {
    now += n;
    for (const [key, { at, fn }] of pending)
      if (at <= now) {
        pending.delete(key);
        fn();
      }
  };
  const stop = restWhenStill(
    20,
    (low) => levels.push(low),
    (cb) => {
      frame = cb;
      return () => {
        frame = undefined;
      };
    },
    {
      now: () => now,
      later(fn, delay) {
        pending.set(++serial, { at: now + delay, fn });
        return serial;
      },
      cancel(id) {
        pending.delete(id);
      },
    },
  );
  for (let i = 0; i < 100; i++) {
    advance(1);
    frame!();
  }
  assert.ok(serial <= 7);
  assert.equal(pending.size, 1);
  assert.deepEqual(levels, []);
  advance(20);
  assert.deepEqual(levels, [true]);
  assert.equal(pending.size, 0);
  frame!();
  assert.deepEqual(levels, [true, false]);
  advance(20);
  stop();
  assert.equal(frame, undefined);
  assert.equal(pending.size, 0);
  assert.deepEqual(levels, [true, false, true, false]);
});
