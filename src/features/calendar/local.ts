import type { CalendarData, CalendarEvent } from "../../platform/services.ts";

export const LOCAL = "crest.local.v1";
export function draft(start: number, title = ""): CalendarEvent {
  return { id: "", title, start, end: start + 3600000, allDay: false, calendar: LOCAL, location: "", description: "", url: "" };
}

const pad = (n: number) => String(n).padStart(2, "0");
export function localStamp(ms: number) {
  const d = new Date(ms);
  return [d.getFullYear(), pad(d.getMonth() + 1), pad(d.getDate())].join("-") + "T" + pad(d.getHours()) + ":" + pad(d.getMinutes());
}

// Reject a spring-forward gap. In the repeated hour keep both instants so the editor can offer a choice.
export function instants(stamp: string) {
  const first = Date.parse(stamp);
  if (!Number.isFinite(first) || localStamp(first) !== stamp) return [];
  const delta = new Date(first + 86400000).getTimezoneOffset() - new Date(first).getTimezoneOffset();
  const second = first + delta * 60000;
  return delta > 0 && localStamp(second) === stamp ? [first, second] : [first];
}

export function quickEvent(text: string, now = Date.now()) {
  const m =
    /^(.{1,160}?)\s+(today|tomorrow|sun(?:day)?|mon(?:day)?|tue(?:sday)?|wed(?:nesday)?|thu(?:rsday)?|fri(?:day)?|sat(?:urday)?)\s+(?:at\s+)?(\d{1,2})(?::([0-5]\d))?\s*(am|pm)?$/i.exec(
      text.trim(),
    );
  if (!m) return null;
  const day = m[2].toLowerCase(),
    ap = m[5]?.toLowerCase(),
    h = Number(m[3]);
  if (ap ? h < 1 || h > 12 : h > 23 || !m[4]) return null;
  const hour = ap ? (h % 12) + (ap === "pm" ? 12 : 0) : h;
  const d = new Date(now),
    dow = ["sun", "mon", "tue", "wed", "thu", "fri", "sat"].indexOf(day.slice(0, 3));
  d.setDate(d.getDate() + (day === "today" ? 0 : day === "tomorrow" ? 1 : (dow + 7 - d.getDay()) % 7));
  for (let i = 0; i < 2; i++) {
    const stamp = localStamp(+d).slice(0, 11) + pad(hour) + ":" + (m[4] || "00");
    const start = instants(stamp).find((time) => time > now);
    if (start !== undefined) return draft(start, m[1].trim());
    if (dow < 0) break;
    d.setDate(d.getDate() + 7);
  }
  return null;
}

export function mergeAgenda(data: CalendarData | null, local: CalendarEvent[]): CalendarData {
  const feed = data ?? { events: [], calendars: [], fetchedAt: 0, sources: [] };
  const seen = new Set<string>();
  const events = [
    ...local,
    ...feed.events.filter((e) => {
      if (e.calendar === LOCAL) return false;
      const key = JSON.stringify([e.title.trim().toLowerCase(), e.start, e.end, e.location, e.url]);
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    }),
  ].sort((a, b) => a.start - b.start);
  return {
    ...feed,
    events,
    calendars: [...feed.calendars.filter((c) => c.id !== LOCAL), { id: LOCAL, source: LOCAL, name: "Crest", color: "#4e9fee" }],
  };
}
