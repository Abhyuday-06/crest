import type { BarItem, Zone } from "./model.ts";
export function unifiedZones(z: Record<Zone, BarItem[]>): Record<Zone, BarItem[]> {
  const loose = (id: BarItem) => id !== "crest" && id !== "start" && id !== "apps";
  return { left: ["start", "apps", ...z.left.filter(loose)], center: ["crest"], right: [...z.center.filter(loose), ...z.right.filter(loose)] };
}

export function activity(s: {
  drop: boolean;
  finished: boolean;
  notice: boolean;
  reminder: boolean;
  device: boolean;
  timer: boolean;
  playing: boolean;
}) {
  return (["finished", "drop", "notice", "reminder", "device", "timer", "playing"] as const).find((id) => s[id]) ?? "clock";
}
