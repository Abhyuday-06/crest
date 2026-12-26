import { reportedTool } from "./panelModel.ts";
import { providerId } from "./reports.ts";
import { test } from "node:test";
import assert from "node:assert/strict";
import { catalogue, screenPrefs, forScreen, skyDate, usageCards } from "./catalogue.ts";
import { normalizeZones, normalizeTaskbar, TASKBAR_DEFAULTS, WIDGET_VARIANTS } from "./model.ts";

test("reference inventory and every mapped item survive normalization", () => {
  const counts = new Map<string, number>();
  assert.equal(catalogue.length, 115);
  assert.equal(new Set(catalogue.map((r) => r.id)).size, 115);
  for (const r of catalogue) {
    counts.set(r.category, (counts.get(r.category) ?? 0) + 1);
    assert.match(r.id, /^[a-z0-9-]+$/);
    if (r.item) {
      assert.ok(
        normalizeZones({ left: [r.item] }).left.some((x) => x === r.item),
        r.id,
      );
      if (r.variant) assert.ok((WIDGET_VARIANTS[r.item as keyof typeof WIDGET_VARIANTS] as readonly string[]).includes(r.variant), r.id);
    } else if (r.status === "dashboard-only") assert.match(r.url ?? "", /^https:\/\//);
    else assert.equal(r.status, "blocked", r.id);
  }
  assert.deepEqual([...counts.values()], [15, 9, 11, 4, 4, 16, 30, 4, 8, 7, 3, 4]);
});
test("older settings do not take over Windows and screen rules cannot remove the apps", () => {
  const bar = normalizeTaskbar({ enabled: true });
  for (const value of [bar.hideWindows, bar.winTap, bar.altTab, bar.unified]) assert.equal(value, false);
  assert.deepEqual(screenPrefs({ version: 2, hidden: { taskbar: ["weather"] } }), screenPrefs(null));
  const zones = TASKBAR_DEFAULTS.zones;
  const prefs = screenPrefs({ version: 1, hidden: { "taskbar-1": ["weather", "apps"] } });
  assert.deepEqual(forScreen(zones, prefs, "taskbar"), zones);
  assert.equal(forScreen(zones, prefs, "taskbar-1").right.includes("weather"), false);
  assert.deepEqual(prefs.hidden["taskbar-1"], ["weather"]);
  const sky = skyDate(new Date(2021, 0, 1));
  assert.deepEqual([sky.week, sky.year], [53, 2020]);
});

test("expanded sources are individually mapped and disconnected by default", () => {
  const extras = catalogue.filter((r) => r.item?.startsWith("tool:extra_"));
  assert.equal(new Set(extras.map((r) => r.item)).size, extras.length);
  for (const id of Object.keys(usageCards)) {
    assert.ok(extras.some((r) => r.item === "tool:" + id));
    assert.equal(reportedTool({ kind: "extra", id }), "usage");
  }
  for (const r of catalogue.filter((r) => r.id.endsWith("-chart") && r.item)) {
    assert.ok(providerId(r.id));
    assert.equal(providerId(r.id), providerId(r.id.slice(0, -6)));
  }
  assert.equal(normalizeTaskbar({ readingOnly: "private" }).readingOnly, null);
  assert.equal(normalizeTaskbar({ readingOnly: "gpu" }).readingOnly, "gpu");
});
