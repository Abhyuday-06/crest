import { BLACK, WHITE, ensureContrast, mix, parseColor, toHex } from "./color.ts";
import type { ThemeFile } from "./themes.ts";

export interface WallpaperPrefs {
  enabled: boolean;
  strength: number;
  side: "system" | "light" | "dark";
  manual: string;
  frozen: boolean;
}
export const wallDefaults: WallpaperPrefs = { enabled: false, strength: 58, side: "system", manual: "", frozen: false };

export function wallpaperTheme(seed: string, pref: WallpaperPrefs, systemDark: boolean): ThemeFile {
  const dark = pref.side === "system" ? systemDark : pref.side === "dark";
  const hue = parseColor(seed) ?? parseColor("#518cb0")!;
  const ink = dark ? WHITE : BLACK;
  const bg = mix(dark ? BLACK : WHITE, hue, Math.min(100, Math.max(0, pref.strength)) * (dark ? 0.0021 : 0.0016));
  const elevated = mix(bg, ink, 0.045);
  const against = [bg, elevated, mix(bg, ink, 0.14)].map((background) => ({ background, minimum: 4.6 }));
  const accent = toHex(ensureContrast(parseColor(pref.manual) ?? hue, against));
  const muted = toHex(ensureContrast(mix(bg, ink, 0.69), against));
  return {
    format: 1,
    id: "follow-wallpaper",
    name: "Crest",
    closedNotch: "background",
    colors: { background: toHex(bg), foreground: toHex(ink), accent, link: accent, secondary: muted, tertiary: muted, elevated: toHex(elevated) },
  };
}
