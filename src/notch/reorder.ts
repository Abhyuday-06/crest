export type DockSlot = { id: string; start: number; end: number };

/** Return the slot to insert into after removing the dragged item. The
 * positions increase in the direction of the row, including an RTL row. */
export function insertion(slots: DockSlot[], moving: string, pos: number) {
  const from = slots.findIndex((item) => item.id === moving);
  if (from < 0 || slots.length < 2 || !Number.isFinite(pos)) return null;
  const rest = slots.filter((item) => item.id !== moving);
  if (rest.length !== slots.length - 1) return null;
  const before = rest.findIndex((item, index) => {
    const middle = (item.start + item.end) / 2;
    const snap = Math.min(5, (item.end - item.start) * 0.2);
    return pos < middle + (index < from ? snap : -snap);
  });
  const to = before < 0 ? rest.length : before;
  if (to === from) return null;
  const at = to < from ? rest[to].start : rest[to - 1].end;
  return { to, at };
}

/** Move only visible, configurable widgets. Disabled tools retain their
 * positions and objects. Ignore a stale layout or a cancelled drag. */
export function reorder<T>(items: T[], visible: string[], moving: string, to: number, key: (item: T) => string): T[] {
  const shown = new Set(visible);
  const from = visible.indexOf(moving);
  if (from < 0 || from === to || to < 0 || to >= visible.length || !Number.isInteger(to) || shown.size !== visible.length) return items;
  const ordered = items.filter((item) => shown.has(key(item)));
  if (ordered.length !== visible.length || ordered.some((item, i) => key(item) !== visible[i])) return items;
  const [picked] = ordered.splice(from, 1);
  ordered.splice(to, 0, picked);
  let i = 0;
  return items.map((item) => (shown.has(key(item)) ? ordered[i++] : item));
}

export function edgeSpeed(x: number, left: number, right: number) {
  if (x < left || x > right || right - left < 48) return 0;
  return Math.max(0, 22 - (right - x)) / 2 - Math.max(0, 22 - (x - left)) / 2;
}
