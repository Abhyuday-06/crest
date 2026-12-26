import { test } from "node:test";
import assert from "node:assert/strict";
import { wallpaperTheme, wallDefaults } from "./palette.ts";
import { contrast, parseColor } from "./color.ts";
test("palette contrast on dark and light displays", () => {
  for (const seed of ["#000000", "#ffffff", "#ff0", "#ff0000", "#888888", "#10f080", "#0042af"]) {
    for (const dark of [true, false])
      for (const strength of [0, 58, 100]) {
        const p = wallpaperTheme(seed, { ...wallDefaults, strength }, dark).colors;
        for (const text of [p.foreground, p.tertiary, p.accent])
          for (const bg of [p.background, p.elevated]) {
            assert.ok(contrast(parseColor(text)!, parseColor(bg)!) >= 4.5);
          }
      }
  }
});
