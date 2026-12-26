import { invoke } from "@tauri-apps/api/core";
import { createStore } from "../../lib/store";
import type { CalendarData, CalendarEvent } from "../../platform/services";
import { providers, toEvent, upload, type Provider, type Connection, type Remote } from "./cloudModel";

type Cache = { generation: string; selected: string; events: CalendarEvent[]; at: number; error?: string };
type Pending = { provider: Provider; generation: string; calendar: string; name: string; event: CalendarEvent; error?: string };
export const accounts = createStore<Partial<Record<Provider, Connection>>>({}, { persist: "calendar-accounts-v1" });
export const snapshots = createStore<Partial<Record<Provider, Cache>>>({}, { persist: "calendar-agenda-v1" });
export const pending = createStore<Pending[]>([], { persist: "calendar-pending-v1" });
const inflight = new Set<string>();
const matches = (p: Provider, generation: string, selected: string) =>
  accounts.get()[p]?.generation === generation && accounts.get()[p]?.selected === selected;

export async function refreshAccount(provider: Provider) {
  const connection = accounts.get()[provider];
  if (!connection) return;
  const { generation, selected: calendar } = connection;
  const key = JSON.stringify([provider, generation, calendar]);
  if (inflight.has(key)) return;
  inflight.add(key);
  try {
    const response = await invoke<Remote[]>("cloud_events", { provider, generation, calendar });
    if (matches(provider, generation, calendar))
      snapshots.set((s) => ({
        ...s,
        [provider]: { generation, selected: calendar, events: response.map((r) => toEvent(provider, r)).filter(Boolean), at: Date.now() },
      }));
  } catch (e) {
    if (matches(provider, generation, calendar))
      snapshots.set((s) => {
        const old = s[provider];
        const keep = old?.generation === generation && old.selected === calendar ? old : { generation, selected: calendar, events: [], at: 0 };
        return { ...s, [provider]: { ...keep, error: String(e) } };
      });
  } finally {
    inflight.delete(key);
  }
}
export function agendaWithCloud(base: CalendarData | null) {
  const data = base ?? { calendars: [], events: [], sources: [], fetchedAt: 0 };
  const events = data.events.filter((e) => !e.calendar.startsWith("cloud."));
  const calendars = data.calendars.filter((c) => !c.id.startsWith("cloud."));
  for (const p of providers) {
    const conf = accounts.get()[p],
      snap = snapshots.get()[p];
    if (!conf || !snap || !matches(p, snap.generation, snap.selected)) continue;
    const id = "cloud." + p;
    calendars.push({
      id,
      source: id,
      name: conf.choices.find((c) => c.id === conf.selected)?.name ?? p,
      color: p === "google" ? "#519df3" : "#43b9ad",
    });
    events.push(...snap.events);
  }
  return { ...data, events, calendars };
}
export function forgetPending(id: string) {
  pending.set((items) => items.filter((item) => item.event.id !== id));
}

export async function deliver(entry: Pending) {
  const { provider, calendar, generation, event } = entry;
  if (inflight.has(event.id)) return;
  inflight.add(event.id);
  if (!pending.get().some((p) => p.event.id === event.id)) pending.set((items) => [...items, entry]);
  try {
    if (!matches(provider, generation, calendar)) throw Error("disconnected");
    const id = await invoke<string>("cloud_create", { provider, calendar, generation, event: upload(event) });
    if (matches(provider, generation, calendar)) {
      const added = { ...event, id: provider + "." + id, calendar: "cloud." + provider };
      snapshots.set((s) => {
        const snap = s[provider];
        const previous = snap?.generation === generation && snap.selected === calendar ? snap.events : [];
        return {
          ...s,
          [provider]: { generation, selected: calendar, at: snap?.at ?? 0, events: [...previous.filter((e) => e.id !== added.id), added] },
        };
      });
    }
    forgetPending(event.id);
  } catch (e) {
    pending.set((items) => items.map((item) => (item.event.id === event.id ? { ...item, error: String(e) } : item)));
  } finally {
    inflight.delete(event.id);
  }
}
export function queueEvent(provider: Provider, event: CalendarEvent) {
  const conf = accounts.get()[provider];
  const dest = conf?.choices.find((c) => c.id === conf.selected && c.write);
  if (!conf || !dest) return false;
  void deliver({
    provider,
    calendar: dest.id,
    name: dest.name,
    generation: conf.generation,
    event: { ...event, id: crypto.randomUUID().replaceAll("-", "") },
  });
  return true;
}
