import { quickEvent } from "../calendar/local.ts";
import type { Hit, Tr } from "../taskbar/search/model.ts";
import { fold } from "../settings/search.ts";

export function quickHit(input: string, now: number, tr: Tr): Hit | null {
  const m = /^(timer|focus)\s+([1-9]\d{0,3})\s*(min(?:ute)?s?|m|h(?:ours?)?|s(?:ec(?:ond)?s?)?)?$/i.exec(input.trim());
  if (m) {
    const unit = m[3]?.toLowerCase()[0],
      seconds = Number(m[2]) * (unit === "s" ? 1 : unit === "h" ? 3600 : 60);
    if (seconds > 86400) return null;
    const focus = m[1].toLowerCase() === "focus";
    return {
      key: "countdown:" + seconds + focus,
      kind: "answer",
      icon: { glyph: "clock" },
      title: (focus ? tr("Fokus") : tr("Timer")) + " · " + (seconds % 60 ? seconds + " s" : tr("{n} Min.", { n: seconds / 60 })),
      subtitle: tr("Mit Eingabe starten"),
      action: { do: "countdown", seconds, focus },
    };
  }
  const event = quickEvent(input, now);
  return event
    ? {
        key: "draft:" + event.start,
        kind: "answer",
        title: event.title,
        subtitle: new Date(event.start).toLocaleString() + " · " + tr("Termin prüfen"),
        action: { do: "event", event },
        icon: { tool: "calendar" },
      }
    : null;
}

export function score(input: string, name: string) {
  const q = fold(input.trim()),
    s = fold(name);
  if (!q || s === q) return 0;
  if (s.startsWith(q)) return 1;
  const words = s.split(/[^\p{L}\p{N}]+/u);
  if (
    words
      .map((w) => w[0])
      .join("")
      .startsWith(q)
  )
    return 2;
  if (s.includes(q)) return 3;
  return q.length >= 4 && words.some((w) => near(w, q)) ? 4 : Infinity;
}
function near(a: string, b: string) {
  if (Math.abs(a.length - b.length) > 1) return false;
  let i = 0;
  while (i < a.length && a[i] === b[i]) i++;
  if (a.length !== b.length) return a.slice(i + Number(a.length > b.length)) === b.slice(i + Number(b.length > a.length));
  return a.slice(i + 1) === b.slice(i + 1) || (a[i] === b[i + 1] && a[i + 1] === b[i] && a.slice(i + 2) === b.slice(i + 2));
}

export type WindowEntry = { id: number; app: string; title: string; icon?: string };
export function ranked(windows: WindowEntry[], q: string) {
  if (!q.trim()) return windows;
  return windows
    .map((w) => ({ w, rank: Math.min(score(q, w.title), score(q, w.app)) }))
    .filter((x) => Number.isFinite(x.rank))
    .sort((a, b) => a.rank - b.rank)
    .map((x) => x.w);
}
export function cycle(index: number, by: number, length: number) {
  return length ? (((index + by) % length) + length) % length : -1;
}

type Page = Extract<Hit["action"], { do: "systemPage" }>["page"];
const pages: Record<Page, string> = {
  home: "Windows Settings",
  saver: "Battery saver",
  airplane: "Airplane mode",
  ethernet: "Ethernet",
  wifi: "Wi-Fi",
  networks: "Available networks",
  bluetooth: "Bluetooth",
  location: "Location",
  microphone: "Microphone",
  camera: "Camera",
  mixer: "Volume mixer",
  night: "Night light",
  dnd: "Notifications",
  access: "Accessibility",
  hotspot: "Mobile hotspot",
};
export function systemHits(input: string): Hit[] {
  const q = fold(input).replace(/[^\p{L}\p{N}]/gu, "");
  if (q.length < 2) return [];
  return (Object.keys(pages) as Page[]).flatMap((page) => {
    const name = pages[page];
    if (
      !fold(name)
        .replace(/[^\p{L}\p{N}]/gu, "")
        .includes(q)
    )
      return [];
    return [
      {
        key: "system:" + page,
        kind: "setting" as const,
        title: name,
        subtitle: pages.home,
        icon: { glyph: "gear" as const },
        action: { do: "systemPage" as const, page },
      },
    ];
  });
}

// Alt is held while switching. WebView2 can treat Alt+letter as a menu
// mnemonic. Handle it only in this focused input and leave IME/AltGr alone.
export function editFilter(value: string, key: string, start: number, end: number) {
  if (key === "Backspace") {
    const before = Array.from(value.slice(0, start));
    if (start === end) before.pop();
    const prefix = before.join("");
    return { text: prefix + value.slice(end), caret: prefix.length };
  }
  if (Array.from(key).length !== 1 || value.length >= 256) return null;
  return { text: value.slice(0, start) + key + value.slice(end), caret: start + key.length };
}
