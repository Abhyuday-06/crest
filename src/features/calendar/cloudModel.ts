import type { CalendarEvent } from "../../platform/services.ts";
import { localStamp } from "./local.ts";

export const providers = ["google", "outlook"] as const;
export type Provider = (typeof providers)[number];
export type Choice = { id: string; name: string; write: boolean };
export type Connection = { choices: Choice[]; generation: string; selected: string };
export type Remote = { start: string; end: string; id: string; title: string | null; location: string | null; url: string | null; allDay: boolean };
export function toEvent(p: Provider, r: Remote): CalendarEvent | null {
  const ms = (s: string) => Date.parse(r.allDay ? s.slice(0, 10) + "T00:00" : p === "outlook" && !/Z|[+-]\d\d:\d\d$/.test(s) ? s + "Z" : s);
  const start = ms(r.start),
    end = ms(r.end);
  if (!(end > start)) return null;
  return {
    id: p + "." + r.id,
    calendar: "cloud." + p,
    start,
    end,
    allDay: r.allDay,
    title: r.title || "—",
    location: r.location || "",
    url: r.url ?? "",
    description: "",
  };
}
export function upload(event: CalendarEvent) {
  const time = (ms: number) => (event.allDay ? localStamp(ms).slice(0, 10) : new Date(ms).toISOString());
  return { id: event.id, title: event.title, start: time(event.start), end: time(event.end), allDay: event.allDay, location: event.location };
}
