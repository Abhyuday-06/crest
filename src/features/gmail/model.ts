export interface Account {
  key: string;
  email: string;
  reading?: boolean;
  modify?: boolean;
  autoRead?: boolean;
}
export interface MessageBody {
  unread?: boolean;
  text: string;
  truncated: boolean;
  links?: { start: number; end: number; href: string }[];
}
export interface Letter {
  id: string;
  thread: string;
  sender: string;
  subject: string;
  at: number;
}
export interface Page {
  unread: number;
  history: string;
  ids: string[];
  items: Letter[];
}
export type Inbox = Account & {
  history: string;
  checked: number;
  unread: number;
  messages: Letter[];
  fresh: string[];
  error: string;
  failures: number;
  next: number;
};
export type Badge = { count: number | null; fresh: boolean; stale: boolean };
export const EVERY = 90_000;
export function blank(a: Account): Inbox {
  return { ...a, history: "", checked: 0, unread: 0, messages: [], fresh: [], error: "", failures: 0, next: 0 };
}
export function describe(boxes: Inbox[]): Badge {
  const count = boxes.some((b) => b.checked) ? boxes.reduce((n, b) => n + b.unread, 0) : null;
  return { count, fresh: boxes.some((b) => b.fresh.length > 0), stale: boxes.some((b) => !!b.error || (count !== null && !b.checked)) };
}
export function accept(b: Inbox, page: Page | null, now: number): Inbox {
  const next = { ...b, checked: now, next: now + EVERY, failures: 0, error: "" };
  if (!page) return next;
  const index = new Map([...b.messages, ...page.items].map((m) => [m.id, m]));
  const ids = [...new Set(page.ids)];
  const messages = ids.map((id) => index.get(id)).filter((m): m is Letter => !!m);
  if (messages.length !== ids.length) throw Error("response");
  // First load is a baseline. An older unread message moving up the list isn't a delivery.
  const newest = Math.max(0, ...b.messages.map((m) => m.at));
  const fresh = messages
    .filter(
      (m) =>
        b.fresh.includes(m.id) ||
        (b.checked > 0 &&
          !b.messages.some((old) => old.id === m.id) &&
          (m.at ? m.at >= newest && m.at >= b.checked - 60_000 : page.unread > b.unread)),
    )
    .map((m) => m.id);
  return { ...next, history: page.history, unread: page.unread, messages, fresh };
}
// Only apply a confirmed change. A Recent item may be outside our preview
// window, so request the real total and a replacement preview from Gmail.
export function afterRead(b: Inbox, id: string): Inbox {
  const messages = b.messages.filter((m) => m.id !== id);
  return {
    ...b,
    messages,
    fresh: b.fresh.filter((item) => item !== id),
    unread: Math.max(0, b.unread - (b.messages.length - messages.length)),
    history: "",
    next: 0,
  };
}
export function failed(b: Inbox, error: string, now: number): Inbox {
  const failures = Math.min(b.failures + 1, 6);
  const wait = ["account", "permission", "disconnected", "credential-store"].includes(error)
    ? Infinity
    : Math.min(900_000, (error === "rate-limit" ? 120_000 : 30_000) * 2 ** (failures - 1));
  return { ...b, error, failures, next: now + wait };
}
export type MailFilter = "unread" | "new" | "recent";
export function inboxFilter(box: Inbox | undefined, choice: MailFilter | null, fresh: boolean): MailFilter {
  if (choice === "new" && fresh) return "new";
  if (box && (choice === "recent" || (!choice && box.checked && !box.error && !box.unread))) return "recent";
  return "unread";
}
export function letters(boxes: Inbox[]) {
  return boxes
    .flatMap((b) => b.messages.map((m) => ({ ...m, key: b.key, email: b.email, fresh: b.fresh.includes(m.id) })))
    .sort((a, b) => Number(b.fresh) - Number(a.fresh) || b.at - a.at);
}
export function displaySender(raw: string) {
  return (
    raw
      .replace(/\s*<[^>]*>\s*$/, "")
      .trim()
      .replace(/^"|"$/g, "") ||
    raw.replace(/^<|>$/g, "") ||
    "Unknown sender"
  );
}
