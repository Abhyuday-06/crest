import { invoke } from "@tauri-apps/api/core";
import { createStore } from "../../lib/store";
import { isNotchWindow } from "../../lib/windowKind";
import { isNative, noWinApis } from "../../platform/native";
import { todos } from "./store";
import { connect, unchangedDelta, merge, acknowledge, selectList, writes, type Page, type Choice, type Result } from "./syncModel";
import type { TodoState } from "./model";

export const supported = isNative && !noWinApis && isNotchWindow;
export const syncStatus = createStore({ busy: false, error: "" });
export const lastCheck = createStore(0);
const cursors = new Map<string, string>();
const IDLE = 5 * 60_000;
let timer: number | undefined;
let running = false,
  retry = 0,
  changed = false,
  mutating = false,
  pullNext = false;
const api = <T>(input: unknown) => invoke<T>("todo_graph", { input });
function persist(next: TodoState) {
  mutating = true;
  try {
    todos.set(next);
    if (localStorage.getItem("notch:todo-projects") !== JSON.stringify(todos.get())) throw Error("storage");
  } finally {
    mutating = false;
  }
}
function schedule(ms: number) {
  clearTimeout(timer);
  if (supported && todos.get().microsoft?.links.length) timer = window.setTimeout(() => void run(), ms);
}
function failure(e: unknown) {
  return e instanceof Error ? e.message : String(e);
}
async function run(action: "login" | "lists" | "sync" | "tick" = "tick") {
  if (!supported) return;
  if (running) {
    if (action === "sync") pullNext = true;
    return;
  }
  if (action === "tick" && !todos.get().microsoft) return;
  running = true;
  changed = false;
  clearTimeout(timer);
  syncStatus.set({ busy: true, error: "" });
  let error = "";
  try {
    if (!navigator.onLine) throw Error("offline");
    if (action === "login" || action === "lists" || !todos.get().microsoft?.links.length) {
      const data = await api<{ account: string; choices: Choice[] }>({
        action: action === "login" ? "login" : "lists",
        account: todos.get().microsoft?.account,
      });
      persist(connect(todos.get(), data.account, data.choices, action === "lists"));
      cursors.clear();
    }
    let ms = todos.get().microsoft!;
    // Existing tasks carry a version guard. A normal local edit can therefore skip a list sweep.
    if (ms.links.length && (action !== "tick" || !writes(todos.get()).length || ms.uncertain.length || !ms.last)) {
      const batch = await api<{ lists: Page[]; choices: Choice[] }>({
        action: "pull",
        account: ms.account,
        lists: ms.links.map((l) => ({ id: l.list, cursor: cursors.get(l.list), recover: ms.uncertain.length > 0 })),
      });
      if (todos.get().microsoft?.account !== ms.account) return;
      const current = todos.get();
      const now = Date.now();
      if (!unchangedDelta(current.microsoft!, batch.lists, batch.choices)) {
        const next = merge(current, batch.lists, batch.choices);
        // On a fresh profile open a populated list. Leave an existing local workspace selected.
        if (action === "lists" && !ms.last && !current.tasks.length) {
          const active =
            next.tasks.find((t) => !t.done)?.projectId ?? ms.links.find((l) => ms.choices.some((c) => c.id === l.list && c.defaultList))?.project;
          if (active) next.active = active;
        }
        next.microsoft!.last = now;
        persist(next);
      }
      lastCheck.set(now);
      for (const page of batch.lists) {
        if (page.cursor) cursors.set(page.id, page.cursor);
        else cursors.delete(page.id);
      }
    }
    ms = todos.get().microsoft!;
    if (ms.uncertain.length) throw Error("uncertain");
    const sent = todos.get(),
      ops = writes(sent).slice(0, 20);
    // Setup can only import. Only subsequent user edits may start a write.
    if (action === "lists" && ops.length) {
      changed = true;
      return;
    }
    if (ops.length) {
      // Journal before sending. A lost POST acknowledgement is reconciled by its linked resource, never blindly replayed.
      persist({ ...sent, microsoft: { ...ms, uncertain: ops.filter((o) => o.method === "POST").map((o) => o.key) } });
      const { results } = await api<{ results: Result[] }>({ action: "write", account: ms.account, operations: ops });
      if (todos.get().microsoft?.account !== ms.account) return;
      const next = acknowledge(todos.get(), sent, ops, results);
      persist(next);
      const failed = results.find((r) => r.error)?.error;
      if (failed || results.length !== ops.length) throw Error(failed ?? "offline");
      if (writes(next).length) changed = true;
      else changed = false;
    }
    retry = 0;
  } catch (e) {
    error = failure(e);
    retry = Math.min(6, retry + 1);
    if (!error) error = "offline";
    if (error === "conflict" || error === "missing") {
      cursors.clear();
      pullNext = retry < 3;
    }
  } finally {
    running = false;
    syncStatus.set({ busy: false, error });
    const again = pullNext;
    pullNext = false;
    if (again) timer = window.setTimeout(() => void run("sync"), 1000);
    else if (!["permission", "module", "account", "uncertain", "storage", "too-large", "request"].includes(error))
      schedule(error ? Math.max(error === "rate-limit" ? 120000 : 0, Math.min(900000, 15000 * 2 ** retry)) : changed ? 1000 : IDLE);
  }
}
export const refreshTasks = () => run("sync");
export const loginTasks = () => run("login");
export function toggleList(id: string) {
  if (running) return;
  try {
    const next = selectList(todos.get(), id);
    persist(next);
    cursors.delete(id);
    if (next.microsoft?.links.some((l) => l.list === id)) void refreshTasks();
    else {
      syncStatus.set({ busy: false, error: "" });
      schedule(IDLE);
    }
  } catch (e) {
    syncStatus.set({ busy: false, error: failure(e) });
  }
}
// Unlinking keeps a local copy and never deletes Microsoft data or signs unrelated Graph clients out.
export function unlinkTasks() {
  if (running) return;
  clearTimeout(timer);
  cursors.clear();
  const { microsoft: _old, ...local } = todos.get();
  persist(local);
  lastCheck.set(0);
  syncStatus.set({ busy: false, error: "" });
}
export function visibleTasks() {
  const ms = todos.get().microsoft;
  if (ms && !running && Date.now() - Math.max(lastCheck.get(), ms.last ?? 0) > 60000) void refreshTasks();
}
export function startTodoSync() {
  if (!supported) return;
  todos.subscribe(() => {
    if (mutating || !todos.get().microsoft) return;
    if (writes(todos.get()).length) {
      if (running) changed = true;
      else schedule(1200);
    }
  });
  window.addEventListener("online", () => {
    if (todos.get().microsoft) void refreshTasks();
  });
  if ("__CREST_TODO__" in window) {
    void run("lists").then(() => {
      const s = todos.get(),
        ms = s.microsoft;
      void invoke("todo_setup_result", {
        ok: !!ms && !syncStatus.get().error,
        lists: ms?.links.length ?? 0,
        tasks: s.tasks.filter((t) => ms?.links.some((l) => l.project === t.projectId)).length,
        pending: writes(s).length,
      });
    });
  } else if (todos.get().microsoft) schedule(6500);
}

export function retryNew() {
  const s = todos.get(),
    ms = s.microsoft;
  if (!ms || running || syncStatus.get().error !== "uncertain") return;
  persist({ ...s, microsoft: { ...ms, uncertain: [], deleted: ms.deleted.filter((k) => !ms.uncertain.includes(k)) } });
  void refreshTasks();
}
