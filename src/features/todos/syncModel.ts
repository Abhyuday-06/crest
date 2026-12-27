import type { Task, TodoState } from "./model.ts";
export type Choice = { id: string; name: string; defaultList: boolean };
export type Remote = Pick<Task, "text" | "done" | "starred" | "due" | "alertAt" | "doneAt"> & {
  id: string;
  etag: string | null;
  modified: string | null;
  origin?: string;
};
export type Change = Remote | { id: string; removed: true };
export type Page = { id: string; missing?: boolean; items: Change[]; full: boolean; cursor: string | null };
export type Link = { list: string; project: string; base: Record<string, Remote> };
export type Connection = {
  account: string;
  choices: Choice[];
  links: Link[];
  deleted: string[];
  uncertain: string[];
  last: number | null;
  recovered?: string;
};
export type Write = {
  key: string;
  list: string;
  id?: string;
  method: "POST" | "PATCH" | "DELETE";
  body?: Record<string, unknown>;
  etag?: string | null;
  modified?: string | null;
};
export type Result = { key: string; task?: Remote; deleted?: boolean; error?: string };
const fields = ["text", "done", "starred", "due", "alertAt"] as const;
const differs = (a: Task, b: Remote) => fields.some((k) => a[k] !== b[k]);
const uuid = () => crypto.randomUUID();

export function validConnection(value: unknown): value is Connection {
  const x = value as Connection;
  return (
    !!x &&
    typeof x.account === "string" &&
    !!x.account &&
    Array.isArray(x.choices) &&
    x.choices.every((c) => typeof c?.id === "string" && typeof c?.name === "string") &&
    Array.isArray(x.deleted) &&
    Array.isArray(x.uncertain) &&
    Array.isArray(x.links) &&
    x.links.every(
      (l) =>
        typeof l?.list === "string" &&
        typeof l.project === "string" &&
        !!l.base &&
        Object.values(l.base).every((t) => typeof t?.id === "string" && typeof t?.text === "string"),
    )
  );
}
export function connect(s: TodoState, account: string, choices: Choice[], all: boolean): TodoState {
  if (s.microsoft && account !== s.microsoft.account) throw Error("account");
  if (s.microsoft) return { ...s, microsoft: { ...s.microsoft, choices } };
  const projects = [...s.projects];
  const links = choices
    .filter((c) => all || c.defaultList)
    .map((c) => {
      const project = uuid();
      projects.push({ id: project, name: c.name });
      return { list: c.id, project, base: {} };
    });
  return { ...s, projects, microsoft: { account, choices, links, deleted: [], uncertain: [], last: null } };
}
export function selectList(s: TodoState, list: string): TodoState {
  const ms = s.microsoft;
  const choice = ms?.choices.find((c) => c.id === list);
  if (!ms || !choice) return s;
  const link = ms.links.find((l) => l.list === list);
  if (!link) {
    const project = uuid();
    return {
      ...s,
      projects: [...s.projects, { id: project, name: choice.name }],
      microsoft: { ...ms, links: [...ms.links, { list, project, base: {} }] },
    };
  }
  if (writes(s).some((w) => w.list === list) || ms.uncertain.length) throw Error("pending");
  const projects = s.projects.filter((p) => p.id !== link.project);
  if (!projects.length) return s;
  return {
    ...s,
    projects,
    active: s.active === link.project ? projects[0].id : s.active,
    tasks: s.tasks.filter((t) => t.projectId !== link.project),
    microsoft: { ...ms, links: ms.links.filter((l) => l !== link) },
  };
}
// Only explicit actions become remote deletions. Never infer a delete from missing local data.
export function removeTasks(s: TodoState, remove: (task: Task) => boolean): TodoState {
  const ms = s.microsoft;
  const deleted = new Set(ms?.deleted);
  const tasks = s.tasks.filter((t) => {
    if (!remove(t)) return true;
    if (ms?.links.some((l) => l.base[t.id] || ms.uncertain.includes(t.id))) deleted.add(t.id);
    return false;
  });
  return { ...s, tasks, ...(ms && { microsoft: { ...ms, deleted: [...deleted] } }) };
}

function time(ms: number | null) {
  return ms === null ? null : { timeZone: "UTC", dateTime: new Date(ms).toISOString().slice(0, -1) };
}
// Only send fields the user actually edited. Preserve Microsoft notes, recurrence, categories and non-binary statuses.
function patch(t: Task, base?: Remote) {
  const body: Record<string, unknown> = {};
  if (!base || base.text !== t.text) body.title = t.text;
  if (base ? base.starred !== t.starred : t.starred) body.importance = t.starred ? "high" : "normal";
  if (base ? base.done !== t.done : t.done) body.status = t.done ? "completed" : "notStarted";
  if (base ? base.due !== t.due : t.due !== null) body.dueDateTime = time(t.due);
  if (!t.done && (base ? base.alertAt !== t.alertAt : t.alertAt !== null)) {
    body.isReminderOn = t.alertAt !== null;
    if (t.alertAt !== null) body.reminderDateTime = time(t.alertAt);
  }
  if (!base) body.linkedResources = [{ applicationName: "Crest", externalId: t.id }];
  return body;
}
export function writes(s: TodoState): Write[] {
  const ms = s.microsoft;
  if (!ms) return [];
  const ops: Write[] = [];
  for (const l of ms.links) {
    for (const t of s.tasks) {
      if (t.projectId !== l.project) continue;
      const base = l.base[t.id];
      const body = patch(t, base);
      if (!Object.keys(body).length) continue;
      ops.push({ key: t.id, list: l.list, method: base ? "PATCH" : "POST", id: base?.id, etag: base?.etag, modified: base?.modified, body });
    }
    for (const key of ms.deleted) {
      const base = l.base[key];
      if (base) ops.push({ key, list: l.list, id: base.id, method: "DELETE", etag: base.etag, modified: base.modified });
    }
  }
  return ops;
}
function assigned(t: Task | undefined, r: Remote, id: string, projectId: string): Task {
  return {
    id,
    projectId,
    createdAt: t?.createdAt ?? Date.now(),
    color: t?.color ?? null,
    text: r.text,
    done: r.done,
    starred: r.starred,
    due: r.due,
    alertAt: r.done ? null : r.alertAt,
    doneAt: r.done ? (r.doneAt ?? t?.doneAt ?? Date.now()) : null,
  };
}
// Empty incremental pages still carry new cursors. Skip the full task copy only if list metadata is unchanged too.
export function unchangedDelta(ms: Connection, pages: Page[], choices: Choice[]): boolean {
  return !!ms.last && !ms.uncertain.length && pages.length === ms.links.length &&
    pages.every((p) => !p.full && !p.missing && !p.items.length) &&
    ms.links.every((l) => pages.some((p) => p.id === l.list)) &&
    choices.length === ms.choices.length &&
    choices.every((c, i) => c.id === ms.choices[i].id && c.name === ms.choices[i].name && c.defaultList === ms.choices[i].defaultList);
}

// Three-way merge using the last accepted server fields. Concurrent edits to the same field retain a local recovery copy.
export function merge(s: TodoState, pages: Page[], choices: Choice[]): TodoState {
  if (!s.microsoft) return s;
  const ms = structuredClone(s.microsoft);
  const tasks = new Map(s.tasks.map((t) => [t.id, t]));
  const projects = s.projects.map((p) => ({ ...p }));
  const recover = (t: Task) => {
    if (!projects.some((p) => p.id === ms.recovered)) {
      ms.recovered = uuid();
      projects.push({ id: ms.recovered, name: "Recovered tasks" });
    }
    const id = uuid();
    tasks.set(id, { ...t, id, projectId: ms.recovered!, alertAt: null });
  };
  ms.choices = choices;
  for (const page of pages) {
    const link = ms.links.find((l) => l.list === page.id);
    if (!link) continue;
    const project = projects.find((p) => p.id === link.project);
    if (!project) continue;
    // A Microsoft list can disappear or become inaccessible. Retain its last local copy.
    if (page.missing) {
      ms.uncertain = ms.uncertain.filter((k) => tasks.get(k)?.projectId !== link.project);
      ms.links = ms.links.filter((l) => l !== link);
      ms.deleted = ms.deleted.filter((k) => !link.base[k]);
      project.name += " (local)";
      continue;
    }
    project.name = choices.find((c) => c.id === link.list)?.name ?? project.name;
    const byRemote = new Map(Object.entries(link.base).map(([k, r]) => [r.id, k]));
    const changes = new Map(page.items.map((t) => [t.id, t]));
    if (page.full) for (const id of byRemote.keys()) if (!changes.has(id)) changes.set(id, { id, removed: true });
    for (const [id, r] of changes) {
      let key = byRemote.get(id);
      if (
        !key &&
        !("removed" in r) &&
        r.origin &&
        ms.uncertain.includes(r.origin) &&
        (tasks.get(r.origin)?.projectId === link.project || ms.deleted.includes(r.origin))
      )
        key = r.origin;
      if (!key && "removed" in r) continue;
      key ??= uuid();
      const local = tasks.get(key),
        old = link.base[key];
      if ("removed" in r) {
        if (local && old && differs(local, old)) recover(local);
        tasks.delete(key);
        delete link.base[key];
        ms.deleted = ms.deleted.filter((k) => k !== key);
        continue;
      }
      const fresh = assigned(local, r, key, link.project);
      // Importing a history must not ring every past reminder. Use the same baseline so this never edits the server.
      if (fresh.alertAt !== null && fresh.alertAt <= Date.now() && (!old || (old.alertAt === null && old.modified === r.modified)))
        fresh.alertAt = null;
      const pending = ms.deleted.includes(key);
      link.base[key] = { ...r, alertAt: fresh.alertAt };
      if (ms.uncertain.includes(key)) ms.uncertain = ms.uncertain.filter((k) => k !== key);
      if (pending && (!old || (old.modified === r.modified && old.etag === r.etag))) continue;
      if (pending) ms.deleted = ms.deleted.filter((k) => k !== key);
      if (local) {
        if (old && fields.some((k) => local[k] !== old[k] && fresh[k] !== old[k] && local[k] !== fresh[k])) recover(local);
        for (const k of fields) if (!old || (local[k] !== old[k] && fresh[k] === old[k])) Object.assign(fresh, { [k]: local[k] });
        if (fresh.done !== r.done) fresh.doneAt = local.doneAt;
        if (fresh.done) fresh.alertAt = null;
      }
      tasks.set(key, fresh);
    }
  }
  return { ...s, microsoft: ms, projects, tasks: [...tasks.values()] };
}

// A response acknowledges the submitted snapshot. Keep any edits or deletion made during the round trip.
export function acknowledge(current: TodoState, sent: TodoState, ops: Write[], results: Result[]): TodoState {
  if (!current.microsoft || current.microsoft.account !== sent.microsoft?.account) return current;
  const ms = structuredClone(current.microsoft);
  const tasks = new Map(current.tasks.map((t) => [t.id, t]));
  for (const op of ops) {
    const result = results.find((r) => r.key === op.key);
    const link = ms.links.find((l) => l.list === op.list);
    if (!link) continue;
    if (!result || result.error) {
      if (op.method === "POST" && (!result || ["request", "rate-limit", "permission", "missing"].includes(result.error!)))
        ms.uncertain = ms.uncertain.filter((k) => k !== op.key);
      continue;
    }
    const key = op.key;
    if (result.deleted) {
      delete link.base[key];
      ms.deleted = ms.deleted.filter((k) => k !== key);
      continue;
    }
    const r = result.task;
    if (!r) continue;
    ms.uncertain = ms.uncertain.filter((k) => k !== key);
    link.base[key] = { ...r, alertAt: r.done ? null : r.alertAt };
    const t = tasks.get(key),
      prev = sent.tasks.find((x) => x.id === key);
    if (!t) {
      if (!ms.deleted.includes(key)) ms.deleted.push(key);
      continue;
    }
    const next = assigned(t, r, key, link.project);
    for (const k of [...fields, "doneAt"] as const) if (prev && t[k] !== prev[k]) Object.assign(next, { [k]: t[k] });
    tasks.set(key, next);
  }
  return { ...current, tasks: [...tasks.values()], microsoft: ms };
}
