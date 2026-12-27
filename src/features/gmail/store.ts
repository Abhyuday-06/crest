import { invoke } from "@tauri-apps/api/core";
import { createStore } from "../../lib/store";
import { isNotchWindow } from "../../lib/windowKind";
import { isNative, noWinApis, onSessionState } from "../../platform/native";
import { settings } from "../../settings/store";
import { accept, afterRead, blank, describe, failed, type Inbox, type Account, type Badge, type MessageBody, type Page } from "./model";

type Action = "state" | "import" | "connect" | "connect-chrome" | "disconnect" | "forget" | "auto-on" | "auto-off";
type Target = "api" | "clients" | "audience" | "access" | "revoke" | "mail";
type SignIn = { id: string; chrome: boolean; sending?: boolean };
type State = {
  boxes: Inbox[];
  configured: boolean;
  local?: boolean;
  chrome?: boolean;
  signIn?: SignIn;
  retryKey?: string;
  retryReading?: boolean;
  retryModify?: boolean;
  suspended?: boolean;
  busy: string;
  error: string;
  checking: boolean;
};
const initial: State = { boxes: [], configured: false, busy: "", error: "", checking: false };
export const mail = createStore(initial);
export const mailBadge = createStore<Badge | null>(null);
export const active = () => settings.get().tools.some((t) => t.id === "gmail" && t.enabled);
const reason = (e: unknown) => (e instanceof Error ? e.message : String(e));
let enabled = false,
  idle = false,
  generation = 0,
  timer: number | undefined;
function update(change: Partial<State>) {
  const state = { ...mail.get(), ...change };
  mail.set(state);
  const b = enabled ? describe(state.boxes) : null,
    prev = mailBadge.get();
  if (b?.count !== prev?.count || b?.fresh !== prev?.fresh || b?.stale !== prev?.stale) mailBadge.set(b);
}
function schedule() {
  clearTimeout(timer);
  const s = mail.get();
  if (!enabled || idle || s.busy || s.checking || !navigator.onLine) return;
  const next = Math.min(...s.boxes.map((b) => b.next));
  if (Number.isFinite(next)) timer = window.setTimeout(() => void refresh(false), Math.max(100, next - Date.now()));
}
export async function manage(action: Action, key = "", reading = false, modify = false) {
  if (!enabled || mail.get().busy) return;
  const gen = ++generation;
  const connecting = action === "connect" || action === "connect-chrome";
  const signIn = connecting ? { id: crypto.randomUUID(), chrome: action === "connect-chrome" } : undefined;
  clearTimeout(timer);
  update({ busy: action, signIn, retryKey: undefined, retryReading: false, retryModify: false, error: "", checking: false });
  try {
    const data = await invoke<{ configured: boolean; local?: boolean; chrome?: boolean; accounts: Account[] }>("gmail_manage", {
      action,
      key,
      attempt: signIn?.id,
      reading,
      modify,
    });
    if (gen !== generation) return;
    const duplicate = connecting && !key && data.accounts.every((a) => mail.get().boxes.some((old) => old.key === a.key));
    const boxes = data.accounts.map((a) => {
      const old = mail.get().boxes.find((b) => b.key === a.key);
      if (!old) return blank(a);
      return connecting ? { ...old, ...a, next: 0, error: "" } : { ...old, ...a };
    });
    update({
      configured: data.configured,
      local: !!data.local,
      chrome: !!data.chrome,
      boxes,
      error: !navigator.onLine && boxes.length ? "offline" : duplicate ? "duplicate" : "",
    });
  } catch (e) {
    if (gen === generation) {
      const error = reason(e);
      update({
        error: error === "stopped" ? "" : error,
        retryKey: connecting && error !== "stopped" ? key : undefined,
        retryReading: reading,
        retryModify: modify,
      });
    }
  } finally {
    if (gen === generation) {
      update({ busy: "", signIn: undefined });
      schedule();
    }
  }
}
export async function controlSignIn(action: "chrome" | "cancel") {
  const current = mail.get().signIn;
  if (!current || current.sending) return;
  update({ signIn: { ...current, sending: true } });
  try {
    await invoke("gmail_manage", { action, key: "", attempt: current.id });
    if (mail.get().signIn?.id === current.id && action === "chrome") {
      update({ signIn: { id: current.id, chrome: true }, error: "" });
    }
  } catch {
    if (mail.get().signIn?.id === current.id) update({ signIn: current, error: "control" });
  }
}
function replace(key: string, fn: (b: Inbox) => Inbox) {
  update({ boxes: mail.get().boxes.map((b) => (b.key === key ? fn(b) : b)) });
}
export function acknowledge(key: string) {
  update({ boxes: mail.get().boxes.map((b) => (!key || b.key === key ? { ...b, fresh: [] } : b)) });
}
export async function refresh(manual = true, key = "") {
  if (!enabled || idle || mail.get().busy || mail.get().checking) return;
  if (!navigator.onLine) {
    update({ error: "offline" });
    return;
  }
  const gen = generation;
  clearTimeout(timer);
  const queue = mail.get().boxes.filter((b) => (!key || key === b.key) && (manual || b.next <= Date.now()));
  if (!queue.length) {
    schedule();
    return;
  }
  update({ checking: true, ...(manual || mail.get().error === "offline" ? { error: "" } : {}) });
  // One scheduler and a small worker pool across all accounts. No mail data in storage or the taskbar feed.
  const worker = async () => {
    while (gen === generation && queue.length && !idle && navigator.onLine) {
      const b = queue.shift()!;
      try {
        const page = await invoke<Page | null>("gmail_inbox", {
          key: b.key,
          history: manual ? "" : b.history,
          known: b.messages.map((m) => m.id),
        });
        // A confirmed read replaces the message array. Ignore any older poll
        // still in flight and let the scheduler fetch a fresh page.
        if (gen === generation) replace(b.key, (cur) => (cur.messages === b.messages ? accept(cur, page, Date.now()) : cur));
      } catch (e) {
        if (gen === generation) replace(b.key, (cur) => (cur.messages === b.messages ? failed(cur, reason(e), Date.now()) : cur));
      }
    }
  };
  try {
    await Promise.all([worker(), worker()]);
  } finally {
    if (gen === generation) {
      update({ checking: false });
      schedule();
    }
  }
}
// Keep bodies out of the shared store, backups, badges, and zero-click polling.
export async function recentMail(key: string) {
  const connected = () => enabled && !idle && mail.get().boxes.some((b) => b.key === key);
  if (!connected() || !navigator.onLine) throw Error("offline");
  const data = await invoke<Pick<Page, "items">>("gmail_inbox", { key, history: "", known: [], recent: true });
  if (!connected()) throw Error("disconnected");
  return data.items;
}
export async function readMessage(key: string, id: string): Promise<MessageBody> {
  if (!enabled || idle || !navigator.onLine) throw Error("offline");
  if (!mail.get().boxes.some((b) => b.key === key && b.reading)) throw Error("read-access");
  const body = await invoke<MessageBody>("gmail_body", { key, id });
  if (!enabled || idle || !mail.get().boxes.some((b) => b.key === key && b.reading)) throw Error("disconnected");
  return body;
}
export async function markRead(key: string, id: string) {
  if (!enabled || idle || !navigator.onLine) throw Error("offline");
  if (!mail.get().boxes.some((b) => b.key === key && b.reading && b.modify && b.autoRead)) throw Error("modify-access");
  await invoke("gmail_mark_read", { key, id });
  if (enabled) {
    replace(key, (cur) => afterRead(cur, id));
    schedule();
  }
}
export async function open(destination: Target, key = "", thread = "") {
  try {
    await invoke("gmail_open", { destination, key, thread });
  } catch (e) {
    update({ error: reason(e) });
  }
}
export async function openMailLink(url: string) {
  if (!enabled || idle) return;
  try {
    await invoke("gmail_open", { destination: "link", url, key: "", thread: "" });
  } catch {
    update({ error: "link" });
  }
}
export function startGmail() {
  if (!isNative || !isNotchWindow || noWinApis) return;
  const sync = () => {
    const on = active();
    if (on === enabled) return;
    enabled = on;
    if (enabled) void manage("state");
    else {
      const pending = mail.get().signIn;
      if (pending) void invoke("gmail_manage", { action: "cancel", key: "", attempt: pending.id }).catch(() => {});
      ++generation;
      clearTimeout(timer);
      update({ ...initial, signIn: undefined, retryKey: undefined, chrome: false, local: false });
    }
  };
  sync();
  settings.subscribe(sync);
  onSessionState((s) => {
    idle = s.locked || s.asleep || s.remote;
    if (idle !== !!mail.get().suspended) update({ suspended: idle });
    schedule();
  });
  window.addEventListener("online", () => {
    if (enabled) {
      update({ error: "" });
      schedule();
    }
  });
  window.addEventListener("offline", () => {
    clearTimeout(timer);
    if (enabled && mail.get().boxes.length) update({ error: "offline" });
  });
}
