import { test } from "node:test";
import assert from "node:assert/strict";
import { accept, afterRead, blank, describe, failed, letters, displaySender, inboxFilter, EVERY, type Page, type Letter } from "./model.ts";
const first = blank({ key: "a", email: "one@example.org" }),
  second = blank({ key: "b", email: "two@example.org" });
const at = 1_700_000_000_000;
const letter = (id: string, time = at): Letter => ({ id, at: time, thread: id, sender: "Studio <mail@example.org>", subject: "Work" });
const page = (items: Letter[], unread = items.length): Page => ({ items, ids: items.map((m) => m.id), unread, history: "123" });
test("a checked inbox with no unread mail opens Recent without altering counts or all inboxes", () => {
  const empty = accept(first, page([]), at);
  assert.equal(inboxFilter(first, null, false), "unread");
  assert.equal(inboxFilter(empty, null, false), "recent");
  assert.equal(inboxFilter(undefined, null, false), "unread");
  assert.equal(inboxFilter(empty, "unread", false), "unread");
  assert.equal(inboxFilter(failed(empty, "offline", at), null, false), "unread");
  assert.equal(inboxFilter(empty, "new", true), "new");
  assert.equal(describe([empty]).count, 0);
});
test("counts use all inbox messages, while previews are per account, including identical message ids", () => {
  const a = accept(first, page([letter("one")], 3700), at);
  const b = accept(second, page([letter("one", at + 1)], 19), at);
  assert.deepEqual(describe([a, b]), { count: 3719, fresh: false, stale: false });
  assert.deepEqual(
    letters([a, b]).map((m) => m.email),
    [second.email, first.email],
  );
  assert.equal(describe([]).count, null);
  assert.equal(describe([accept(first, page([]), at)]).count, 0);
  assert.equal(describe([a, second]).stale, true);
});
test("confirmed reads remove only the selected preview and schedule a recount", () => {
  const a = { ...accept(first, page([letter("one"), letter("two")], 42), at), fresh: ["one", "two"] };
  const b = accept(second, page([letter("one")]), at);
  const read = afterRead(a, "one");
  assert.equal(read.unread, 41);
  assert.equal(read.history, "");
  assert.equal(read.next, 0);
  assert.deepEqual(read.fresh, ["two"]);
  assert.deepEqual(
    letters([read, b]).map((m) => m.id),
    ["two", "one"],
  );
  assert.equal(describe([read, b]).count, 42);
  assert.equal(afterRead(read, "one").unread, 41);
  assert.equal(afterRead(read, "outside").unread, 41);
  assert.equal(afterRead(b, "one").unread, 0);
  assert.equal(afterRead(first, "none").unread, 0);
});
test("new delivery with unchanged unread count, unchanged history and remote read", () => {
  const a = accept(first, page([letter("one"), letter("old", at - 200000)]), at);
  const updated = accept(a, { items: [letter("new", at + 1)], ids: ["new", "one"], unread: 2, history: "124" }, at + 2);
  assert.deepEqual(updated.fresh, ["new"]);
  assert.equal(updated.messages[1], a.messages[0]);
  assert.equal(describe([updated]).fresh, true);
  const again = accept(updated, null, at + 3);
  assert.equal(again.messages, updated.messages);
  assert.equal(again.next, at + 3 + EVERY);
  const read = accept(again, { items: [], ids: ["one"], unread: 1, history: "125" }, at + 4);
  assert.deepEqual(read.fresh, []);
  assert.equal(read.unread, 1);
});
test("older mail entering the preview does not trigger a new message alert", () => {
  const initial = accept(first, page([letter("one")]), at);
  const b = accept(initial, page([letter("older", at - 1000)]), at + 10);
  assert.deepEqual(b.fresh, []);
  assert.throws(() => accept(b, { items: [], ids: ["unknown"], unread: 1, history: "4" }, at), /response/);
});
test("backoff keeps good data for the other accounts and clears after recovery", () => {
  const a = accept(first, page([letter("one")]), at);
  const blocked = failed(a, "permission", at);
  assert.equal(blocked.next, Infinity);
  const limited = failed(a, "rate-limit", at);
  assert.ok(limited.next > at + EVERY);
  assert.ok(failed(limited, "rate-limit", at).next > limited.next);
  assert.deepEqual(describe([blocked, limited]), { count: 2, fresh: false, stale: true });
  assert.deepEqual(describe([accept(blocked, null, at)]), { count: 1, fresh: false, stale: false });
  assert.equal(displaySender('"María" <m@example.org>'), "María");
  assert.equal(displaySender("<m@example.org>"), "m@example.org");
});
