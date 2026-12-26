import { createStore } from "../../lib/store";
import type { CalendarEvent } from "../../platform/services";
import { LOCAL } from "./local";

export const localEvents = createStore<CalendarEvent[]>([], { persist: "local-events-v1" });
export const lastEdit = createStore<{ id: string; before?: CalendarEvent } | null>(null);
export function saveEvent(event: CalendarEvent, remove = false) {
  if (event.calendar !== LOCAL || !event.title.trim() || !(event.end > event.start)) return;
  const id = event.id || crypto.randomUUID();
  lastEdit.set({ id, before: localEvents.get().find((e) => e.id === id) });
  localEvents.set((list) => [...list.filter((e) => e.id !== id), ...(remove ? [] : [{ ...event, id }])]);
}

export function undoEdit() {
  const edit = lastEdit.get();
  if (!edit) return;
  localEvents.set((list) => [...list.filter((e) => e.id !== edit.id), ...(edit.before ? [edit.before] : [])]);
  lastEdit.set(null);
}
