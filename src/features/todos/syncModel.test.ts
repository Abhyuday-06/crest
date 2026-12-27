import { test } from "node:test";
import assert from "node:assert/strict";
import { migrate, removeLocalProject, type TodoState, type Task } from "./model.ts";
import { unchangedDelta, acknowledge, connect, merge, removeTasks, selectList, writes, type Remote, type Change, type Choice } from "./syncModel.ts";

const choices: Choice[] = [
  { id: "a", name: "Tasks", defaultList: true },
  { id: "b", name: "School", defaultList: false },
];
const local: Task = {
  id: "my-own-task",
  projectId: "personal",
  text: "Personal",
  starred: false,
  done: false,
  alertAt: null,
  due: null,
  doneAt: null,
  color: null,
  createdAt: 0,
};
const remote: Remote = {
  id: "item1",
  text: "MS task",
  done: false,
  starred: false,
  due: null,
  alertAt: null,
  doneAt: null,
  modified: "stamp",
  etag: "revision",
};
const fresh = () => connect({ tasks: [local], active: "personal", projects: [{ id: "personal", name: "Personal" }] }, "account", choices, true);
const pull = (s: TodoState, items: Change[], full = true) => merge(s, [{ id: "a", items, full, cursor: null }], choices);
const example = () => pull(fresh(), [remote]);
const first = (s: TodoState) => s.tasks.find((t) => t.projectId === s.microsoft!.links[0].project)!;

test("all lists get separate projects, no upload on import or restart", () => {
  const s = example();
  assert.equal(s.projects.length, 3);
  assert.ok(first(s).id !== remote.id);
  assert.deepEqual(s.tasks[0], local);
  assert.deepEqual(writes(s), []);
  const reload = migrate(JSON.parse(JSON.stringify(s)), null, 100);
  assert.deepEqual(writes(pull(reload, [remote])), []);
  assert.throws(() => connect(s, "other", choices, true), /account/);
});
test("local add and reorder do not write other projects, remote edit and local star merge", () => {
  const s = example();
  first(s).starred = true;
  const after = pull(s, [{ ...remote, text: "edited", etag: "latest" }]);
  assert.deepEqual(
    writes(after).map((x) => [x.list, x.method, x.body, x.etag]),
    [["a", "PATCH", { importance: "high" }, "latest"]],
  );
  assert.equal(first(after).text, "edited");
});
test("offline delete survives restart, partial reads never imply deletes", () => {
  const s = example(),
    key = first(s).id;
  const removed = removeTasks(s, (t) => t.id === key);
  assert.equal(writes(removed)[0].method, "DELETE");
  const again = pull(removed, [remote]);
  assert.equal(first(again), undefined);
  assert.equal(writes(again).length, 1);
  assert.equal(writes(pull(again, [{ id: remote.id, removed: true }], false)).length, 0);
  assert.equal(first(pull(s, [], false)).text, remote.text);
  assert.equal(first(pull(s, [])), undefined);
});
test("concurrent edits to title keep a local recovery copy, never overwrite the server", () => {
  const s = example();
  first(s).text = "offline";
  const a = pull(s, [{ ...remote, text: "online" }]);
  assert.equal(first(a).text, "online");
  assert.equal(a.tasks.find((t) => t.projectId === a.microsoft?.recovered)?.text, "offline");
  assert.deepEqual(writes(a), []);
  assert.equal(pull(s, []).tasks.length, 2);
});
test("no duplicate when acknowledging a create or recovering a missed response", () => {
  const s = fresh(),
    ms = s.microsoft!;
  const draft = { ...local, id: "uuid1", projectId: ms.links[0].project, text: remote.text };
  s.tasks.push(draft);
  const ops = writes(s);
  assert.equal(ops.length, 1);
  assert.equal(ops[0].method, "POST");
  ms.uncertain = [draft.id];
  const updated = structuredClone(s);
  first(updated).text = "more";
  const next = acknowledge(updated, s, ops, [{ key: draft.id, task: remote }]);
  assert.deepEqual(
    writes(next).map((o) => o.body),
    [{ title: "more" }],
  );
  assert.equal(writes(next)[0].method, "PATCH");
  const recovered = pull(s, [{ ...remote, origin: draft.id }]);
  assert.equal(recovered.tasks.length, 2);
  assert.deepEqual(writes(recovered), []);
  assert.deepEqual(recovered.microsoft?.uncertain, []);
  const during = removeTasks(s, (t) => t.id === draft.id);
  assert.equal(writes(acknowledge(during, s, ops, [{ key: draft.id, task: remote }]))[0].method, "DELETE");
});
test("date and reminder are independent and stale history does not ring", () => {
  const s = pull(fresh(), [{ ...remote, due: 5000, alertAt: 2000 }]);
  assert.equal(first(s).alertAt, null);
  assert.deepEqual(writes(s), []);
  first(s).alertAt = Date.UTC(2030, 1, 1, 9, 15);
  assert.deepEqual(writes(s)[0].body, { isReminderOn: true, reminderDateTime: { dateTime: "2030-02-01T09:15:00.000", timeZone: "UTC" } });
  first(s).done = true;
  assert.deepEqual(writes(s)[0].body, { status: "completed" });
});
test("unlinking one project never deletes remote tasks or drops pending edits", () => {
  const s = example();
  const off = selectList(s, "a");
  assert.equal(off.tasks.length, 1);
  assert.deepEqual(writes(off), []);
  assert.equal(selectList(off, "a").projects.length, 3);
  first(s).done = true;
  assert.throws(() => selectList(s, "a"), /pending/);
});
test("a vanished list becomes a local copy and is not recreated remotely", () => {
  const next = merge(example(), [{ id: "a", missing: true, full: false, items: [], cursor: null }], choices.slice(1));
  assert.equal(next.tasks.length, 2);
  assert.equal(next.microsoft?.links.length, 1);
  assert.deepEqual(writes(next), []);
});

test("removing a local project preserves linked lists, active local fallback and queued changes", () => {
  const s = example();
  const linked = s.microsoft!.links[0].project;
  first(s).starred = true;
  assert.equal(removeLocalProject(s, "personal"), s);
  s.projects.push({ id: "private", name: "Private" });
  assert.equal(removeLocalProject(s, linked), s);
  const after = removeLocalProject(s, "personal");
  assert.equal(after.active, "private");
  assert.equal(after.microsoft, s.microsoft);
  assert.deepEqual(writes(after), writes(s));
  assert.deepEqual(after.tasks, [first(s)]);
});

test("unchanged incremental checks avoid copying task history without missing list changes", () => {
  const ms = example().microsoft!;
  const pages = choices.map(({ id }) => ({ id, full: false, items: [], cursor: "next" }));
  assert.equal(unchangedDelta(ms, pages, choices), false);
  ms.last = 1;
  assert.ok(unchangedDelta(ms, pages, choices));
  assert.equal(unchangedDelta(ms, pages.slice(1), choices), false);
  assert.equal(unchangedDelta(ms, [{ ...pages[0], items: [remote] }, pages[1]], choices), false);
  assert.equal(unchangedDelta(ms, [{ ...pages[0], missing: true }, pages[1]], choices), false);
  assert.equal(unchangedDelta(ms, [{ ...pages[0], full: true }, pages[1]], choices), false);
  assert.equal(unchangedDelta(ms, pages, [{ ...choices[0], name: "Renamed" }, choices[1]]), false);
});
