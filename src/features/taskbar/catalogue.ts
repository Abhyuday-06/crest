import rows from "./catalogue.json" with { type: "json" };
import type { BarItem, Zone } from "./model.ts";

export const catalogue = rows;
export const extraNames = Object.fromEntries(rows.filter((r) => r.item?.startsWith("tool:extra_")).map((r) => [r.item!.slice(5), r.label]));

export interface ScreenPrefs {
  version: 1;
  hidden: Record<string, BarItem[]>;
}
export function screenPrefs(raw: unknown): ScreenPrefs {
  const result: ScreenPrefs = { version: 1, hidden: {} };
  const prefs = raw as ScreenPrefs | null;
  if (prefs?.version === 1 && prefs.hidden)
    for (const [screen, list] of Object.entries(prefs.hidden)) {
      if (/^taskbar(?:-[1-9]\d?)?$/.test(screen) && Array.isArray(list))
        result.hidden[screen] = [...new Set(list.filter((id) => rows.some((r) => r.item === id)))];
    }
  return result;
}

export function forScreen(zones: Record<Zone, BarItem[]>, prefs: ScreenPrefs, screen: string) {
  const hidden = screenPrefs(prefs).hidden[screen];
  if (!hidden?.length) return zones;
  const show = (id: BarItem) => !hidden.includes(id);
  return { left: zones.left.filter(show), center: zones.center.filter(show), right: zones.right.filter(show) };
}

export function skyDate(date: Date) {
  const day = new Date(Date.UTC(date.getFullYear(), date.getMonth(), date.getDate()));
  day.setUTCDate(day.getUTCDate() + 4 - (day.getUTCDay() || 7));
  const year = day.getUTCFullYear();
  const week = 1 + Math.floor((day.valueOf() - Date.UTC(year, 0, 1)) / 604800000);
  const phase = (date.valueOf() - Date.UTC(2000, 0, 6, 18, 14)) / 86400000 / 29.530589;
  return {
    week,
    year,
    phase: ["🌑", "🌒", "🌓", "🌔", "🌕", "🌖", "🌗", "🌘"][((Math.round(phase * 8) % 8) + 8) % 8],
    light: Math.round(50 * (1 - Math.cos(2 * Math.PI * phase))),
  };
}

export const usageCards: Record<string, "codex" | "gemini" | "deepseek" | "zai"> = {
  "extra_codex-usage": "codex",
  extra_gemini: "gemini",
  "extra_deepseek-balance": "deepseek",
  extra_glm: "zai",
};
