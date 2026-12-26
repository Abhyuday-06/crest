// The history retains all original cards. Only a short burst can wait for
// time in the pill. Retain IDs so the queue cannot outlive a deletion.
export type WaitingCard = { id: string; until: number };
export function enqueue(list: WaitingCard[], id: string, now: number, available: ReadonlySet<string>) {
  return [...list.filter((row) => row.until > now && row.id !== id && available.has(row.id)), { id, until: now + 25000 }].slice(-4);
}
