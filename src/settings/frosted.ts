import type { Settings } from "./store";

const fields = {
  behavior: { island: true, toolBarFill: true },
  dock: { edge: "top", anchor: "screen" },
  display: { idleStyle: "capsule", y: 9, offset: 0 },
  taskbar: {
    enabled: true,
    unified: false,
    position: "bottom",
    autoHide: true,
    hideAlways: true,
    activeScreenOnly: false,
    hideMotion: "fade",
    hideWindows: true,
    altTab: true,
    shape: "floating",
    glass: true,
    glassLook: "plus",
    transparency: 22,
    plusDock: true,
    batteryPercent: true,
    keepClear: false,
  },
  themes: {
    glass: true,
    glassLive: true,
    glassAlerts: true,
    glassFrost: 145,
    glassRefraction: 68,
    glassRim: 110,
    glassTransparency: 65,
    glassFps: 12,
    design: "crest",
  },
  closed: { clockDate: false, clockSeconds: false, batteryTime: false },
  music: { closedMusicOnly: false },
} as const satisfies { [K in keyof Settings]?: Partial<Settings[K]> };

type Sections = keyof typeof fields;
type Snapshot = { [K in Sections]: Pick<Settings[K], keyof (typeof fields)[K] & keyof Settings[K]> } & {
  order: Settings["closed"]["order"];
  readings: Settings["closed"]["readings"];
  clock: boolean;
  hardware: boolean;
  scratchpad: boolean;
};

// Only keep the preferences affected by this preset. API keys, drafts and unrelated tools stay out of its backup.
export function dockSnapshot(s: Settings): Snapshot {
  const selected = Object.fromEntries(
    (Object.keys(fields) as Sections[]).map((section) => [
      section,
      Object.fromEntries(Object.keys(fields[section]).map((k) => [k, Reflect.get(s[section], k)])),
    ]),
  );
  return {
    ...selected,
    order: s.closed.order,
    readings: s.closed.readings,
    clock: s.closed.parts.clock,
    hardware: s.closed.parts.readings,
    scratchpad: !!s.tools.find((t) => t.id === "scratchpad")?.enabled,
  } as Snapshot;
}

export function configureDock(s: Settings, restore?: Snapshot): Settings {
  const cfg: Snapshot = restore ?? {
    ...fields,
    order: ["clock", "readings", ...s.closed.order.filter((id) => id !== "clock" && id !== "readings")],
    readings: { cpu: false, ram: false, gpu: false, net: false, temp: false, power: false, battery: true },
    clock: true,
    hardware: true,
    scratchpad: true,
  };
  return {
    ...s,
    behavior: { ...s.behavior, ...cfg.behavior },
    dock: { ...s.dock, ...cfg.dock },
    display: { ...s.display, ...cfg.display },
    taskbar: { ...s.taskbar, ...cfg.taskbar },
    themes: { ...s.themes, ...cfg.themes },
    music: { ...s.music, ...cfg.music },
    closed: {
      ...s.closed,
      ...cfg.closed,
      order: cfg.order,
      parts: { ...s.closed.parts, clock: cfg.clock, readings: cfg.hardware },
      readings: cfg.readings,
    },
    tools: s.tools.map((t) => (t.id === "scratchpad" ? { ...t, enabled: cfg.scratchpad } : t)),
  };
}
