import { askNotch } from "../../lib/tauriTransport";
import { isNotchWindow } from "../../lib/windowKind";
import { useEffect } from "react";
import { createStore } from "../../lib/store";
import { barParts } from "../../notch/row/visibility";
import { fetchCalendar, openMeetingLink, type CalendarData, type CalendarEvent } from "../../platform/services";
import { settings } from "../../settings/store";
import { localEvents } from "./localStore";
import {accounts,agendaWithCloud,refreshAccount,snapshots} from "./cloud";
import {providers} from "./cloudModel";
import { mergeAgenda } from "./local";
import { dueEvent, nextChange, nextEvent } from "./model";

/** Rust caches for ten minutes; the poll asks a little more often so a change shows within a quarter hour. */
const POLL_MS = 12 * 60_000;

/** The agenda shared by the tool, the notice and the closed-row part. `error` is a code when the whole call failed. */
export const calendar = createStore<{ data: CalendarData | null; error: string | null; loading: boolean }>({ data: null, error: null, loading: false });

/** The event announced in the closed notch, set by the scheduler; null while none is due or the notice or tool is off. */
export const calendarDue = createStore<CalendarEvent | null>(null);
/** The next event within the part's horizon (only while the part is on with the tool, or Crest's bar shows it). */
export const calendarNext = createStore<CalendarEvent | null>(null);

/** Closed notices survive a restart (stored ids are pruned to the agenda's events on each close). */
const dismissedIds = createStore<string[]>([], { persist: "calendar-dismissed" });
const dismissed = new Set(dismissedIds.get());
const snoozed = createStore<Record<string, number>>({}, { persist: "calendar-snooze" });
export function snoozeEvent(e: CalendarEvent) {
  const now = Date.now();
  snoozed.set(s => ({ ...Object.fromEntries(Object.entries(s).filter(([,until]) => until > now)), [e.id]: now + 300000 }));
}
// A close in another window (a join in the bar's panel) arrives as a storage event, after the store's own listener (added with the
// store above) has read the new list. Its ids are added to this window's set, so the notch takes that reminder down and neither
// window's next close drops the other's. Adding keeps this window's own ids too, since each window prunes what it saves to the
// events it knows.
window.addEventListener("storage", (e) => {
  if (e.key !== "notch:calendar-dismissed") return;
  for (const id of dismissedIds.get()) dismissed.add(id);
  schedule();
});
let latest = 0;

const toolOn = () => settings.get().tools.some((t) => t.id === "calendar" && t.enabled);

export function refreshCalendar(force = false): Promise<void> {
  if (!isNotchWindow) {
    askNotch({ kind: "refresh", what: "calendar", force });
    return Promise.resolve();
  }
  if(force)for (const p of providers) if(accounts.get()[p]) void refreshAccount(p);
  const call = ++latest;
  const sources = settings.get().calendar.sources.map(({ id, kind, url, user, name, color }) => ({ id, kind, url, user, name, color }));
  calendar.set((c) => ({ ...c, loading: true }));
  return fetchCalendar(sources, force).then(
    (data) => {
      if (call === latest) calendar.set({ data: mergeAgenda(agendaWithCloud(data), localEvents.get()), error: null, loading: false });
    },
    (e) => {
      if (call === latest) calendar.set((c) => ({ ...c, error: String(e), loading: false }));
    },
  );
}

/** Hides the notice for this event. */
export function dismissCalendarNotice(id: string) {
  dismissed.add(id);
  const known = new Set((calendar.get().data?.events ?? []).map((e) => e.id));
  dismissedIds.set([...dismissed].filter((i) => i === id || known.has(i)));
  schedule();
}

/** Opens the event's meeting link (from meetingLink) and hides its notice once it opened: it has done its job. */
export function joinMeeting(id: string, link: string) {
  // On failure the notice stays, so the button can be pressed again.
  openMeetingLink(link).then(() => dismissCalendarNotice(id), () => {});
}

// One timeout to the next moment the notice or the part changes (at most a minute, for standby and clock changes).
let timeout: number | undefined;
function schedule() {
  // The notice and the closed part show only in the notch, so the bar's panel and the settings window keep no timer for them.
  if (!isNotchWindow) return;
  window.clearTimeout(timeout);
  const now = Date.now();
  const s = settings.get();
  const on = toolOn(), bar = barParts.get().includes("calendar");
  const events = on || bar ? (calendar.get().data?.events ?? []) : [];
  const { notice, noticeMin, horizonMin } = s.calendar;
  // The bar's widget reads the events with the tool off; the notice stays the tool's.
  const due = notice && (on || s.taskbar.unified && s.taskbar.enabled) ? dueEvent(events.filter(e => (on || e.calendar === "crest.local.v1") && !(snoozed.get()[e.id] > now)), now, noticeMin, dismissed) : null;
  if (due !== calendarDue.get()) calendarDue.set(due);
  const next = (s.closed.parts.calendar && on) || bar ? nextEvent(events, now) : null;
  const shown = next && next.start - now <= horizonMin * 60_000 ? next : null;
  if (shown !== calendarNext.get()) calendarNext.set(shown);
  const at = nextChange(events, now, [noticeMin * 60_000, horizonMin * 60_000]);
  if (at !== null) timeout = window.setTimeout(schedule, Math.min(60_000, at - now) + 20);
}

let timer: ReturnType<typeof setInterval> | null = null;
let lastSources = "";
function apply() {
  const s = settings.get();
  const key = JSON.stringify(s.calendar.sources);
  // The Day timeline draws the events too, on the bar and in the closed row.
  const wanted = (toolOn() || barParts.get().includes("calendar") || barParts.get().includes("timeline") || s.closed.parts.timeline) && s.calendar.sources.length > 0;
  if (key !== lastSources) {
    // Added, edited or removed: fetch at once (an empty list also clears Rust's cache file).
    lastSources = key;
    if (wanted || !s.calendar.sources.length) void refreshCalendar();
  }
  if (!wanted) {
    if (timer) clearInterval(timer);
    timer = null;
  } else if (!timer) {
    const { data, loading } = calendar.get();
    if (!loading && (!data || Date.now() - data.fetchedAt >= POLL_MS)) void refreshCalendar();
    timer = setInterval(() => void refreshCalendar(), POLL_MS);
  }
  schedule();
}

export function startCalendar() {
  const sync = () => calendar.set(c => ({ ...c, data: mergeAgenda(agendaWithCloud(c.data), localEvents.get()) }));
  sync();
  localEvents.subscribe(sync);
  snapshots.subscribe(sync);
  const refresh=()=>{for(const p of providers) if(accounts.get()[p]) void refreshAccount(p)};
  let polling:ReturnType<typeof setInterval>|undefined;
  const plan=()=>{
    if(polling)clearInterval(polling);
    sync();
    if(providers.some(p=>accounts.get()[p])){
      refresh();
      polling=setInterval(refresh,POLL_MS);
    }
  };
  accounts.subscribe(plan);
  plan();
  snoozed.subscribe(schedule);
  apply();
  settings.subscribe(apply);
  barParts.subscribe(apply);
  calendar.subscribe(schedule);
}

/** For the tool: refreshes on open when the data is older than five minutes. */
export function useCalendarViewer() {
  useEffect(() => {
    const { data, loading } = calendar.get();
    if (!loading && settings.get().calendar.sources.length && (!data || Date.now() - data.fetchedAt >= 5 * 60_000)) void refreshCalendar();
  }, []);
}
