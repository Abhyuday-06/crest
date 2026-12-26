import { test } from "node:test";
import assert from "node:assert/strict";
import { configureDock, dockSnapshot } from "./frosted.ts";
import type { Settings } from "./store.ts";

test("dock settings are reversible and limited to appearance, tools and task switching", () => {
  const s = {
    behavior: { island: false },
    dock: { edge: "bottom" },
    display: { idleStyle: "line" },
    taskbar: { enabled: true, zones: { left: ["custom"] } },
    themes: { glass: false },
    music: { closedMusicOnly: true },
    closed: { order: ["timer", "readings", "clock"], parts: { clock: false, readings: false, timer: true }, readings: { cpu: true } },
    tools: [
      { id: "scratchpad", enabled: false },
      { id: "music", enabled: true },
    ],
    ask: { token: "private" },
  } as unknown as Settings;
  const first = configureDock(s);
  assert.deepEqual(configureDock(first), first);
  assert.equal(first.display.idleStyle, "capsule");
  assert.deepEqual(first.closed.order, ["clock", "readings", "timer"]);
  assert.ok(first.closed.readings.battery && first.closed.parts.clock && first.closed.parts.readings && first.tools[0].enabled);
  assert.ok(first.taskbar.autoHide && first.taskbar.hideAlways && first.taskbar.altTab && first.taskbar.glass && first.themes.glass);
  assert.ok(!first.taskbar.unified && first.behavior.island);
  const backup = dockSnapshot(s);
  assert.ok(!JSON.stringify(backup).includes("private"));
  const restored = configureDock(first, backup);
  assert.deepEqual(JSON.stringify(dockSnapshot(restored)), JSON.stringify(backup));
  assert.equal(restored.taskbar.zones, s.taskbar.zones);
  assert.equal(restored.ask, s.ask);
});
