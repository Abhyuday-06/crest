import { invoke } from "@tauri-apps/api/core";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { isNative, noWinApis } from "../../platform/native";
import { wallpapers } from "../../platform/services";
import { createStore } from "../../lib/store";
import { wallDefaults, wallpaperTheme, type WallpaperPrefs } from "./palette";

export const follow = createStore<WallpaperPrefs>(wallDefaults, { persist: "follow-wallpaper-v1" });
const label = isNative ? getCurrentWindow().label : "web";
const seed = createStore<string | null>(null, { persist: "wallpaper-seed-" + label });
export const followed = (dark: boolean) => {
  const value = seed.get();
  return follow.get().enabled && value ? wallpaperTheme(value, follow.get(), dark) : null;
};
export function startFollow(apply: () => void) {
  let request = 0,
    timer = 0;
  const changed = () => {
    const id = ++request;
    window.clearTimeout(timer);
    if (!follow.get().enabled || follow.get().frozen) return;
    timer = window.setTimeout(async () => {
      if (!isNative || noWinApis) return;
      const color = await invoke<string>("wallpaper_seed").catch(() => null);
      if (id === request && color && color !== seed.get()) seed.set(color);
    }, 260);
  };
  follow.subscribe(() => {
    apply();
    changed();
  });
  seed.subscribe(apply);
  if (isNative && !noWinApis) {
    wallpapers.onChanged(changed);
    if (label === "desktop") window.addEventListener("focus", changed);
    // A monitor change can keep the same scale and picture paths.
    void getCurrentWindow()
      .onMoved(changed)
      .catch(() => {});
  }
  changed();
}
