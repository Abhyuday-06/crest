import type { PointerEvent as ReactPointerEvent } from "react";
import { settings, updateSettings } from "../settings/store";
import { dragThreshold } from "../features/taskbar/panelModel";
import { startPress } from "../features/taskbar/window/press";
import { holdOpen } from "./useNotchState";
import { insertion, reorder } from "./reorder";

/** Shift keeps a compact widget drag separate from moving the whole dock. */
export function compactPress(e: ReactPointerEvent<HTMLElement>, vertical: boolean) {
  if (e.button !== 0 || !(e.target instanceof Element) || e.target.closest("[data-covered]")) return false;
  const node = e.target.closest<HTMLElement>("[data-dock-part]");
  const moving = node?.dataset.dockPart;
  if (!node?.parentElement || !moving) return false;
  const order = settings.get().closed.order;
  const allowed = new Set<string>(order);
  if (!allowed.has(moving)) return false;
  const groups = new Map<string, HTMLElement[]>();
  for (const part of node.parentElement.querySelectorAll<HTMLElement>(":scope > [data-dock-part]")) {
    const id = part.dataset.dockPart!;
    if (allowed.has(id)) groups.set(id, [...(groups.get(id) ?? []), part]);
  }
  if (groups.size < 2) return false;
  const ids = [...groups.keys()];
  const measure = (x: number, y: number) => {
    const slots = ids.map((id) => {
      const rects = groups.get(id)!.map((part) => part.getBoundingClientRect());
      return {
        id,
        start: Math.min(...rects.map((r) => (vertical ? r.top : r.left))),
        end: Math.max(...rects.map((r) => (vertical ? r.bottom : r.right))),
      };
    });
    const rect = node.getBoundingClientRect(),
      pos = vertical ? y : x;
    if (!node.isConnected || node.closest("[data-covered]") || pos < slots[0].start - 10 || pos > slots[slots.length - 1].end + 10)
      return null;
    if (vertical ? x < rect.left - 8 || x > rect.right + 8 : y < rect.top - 8 || y > rect.bottom + 8) return null;
    return insertion(slots, moving, pos);
  };
  let moved = false;
  const pointer = e.pointerId;
  const clear = () => groups.forEach((parts) => parts.forEach((el) => el.removeAttribute("data-insert")));
  const release = (event: PointerEvent) => {
    if (!moved || pointer !== event.pointerId) return;
    const drop = measure(event.clientX, event.clientY);
    if (!drop) return;
    const closed = settings.get().closed;
    const next = reorder(closed.order, ids, moving, drop.to, (id) => id);
    if (next !== closed.order) updateSettings({ closed: { ...closed, order: next } });
  };
  const skipClick = (event: MouseEvent) => {
    if (event.detail) {
      event.preventDefault();
      event.stopImmediatePropagation();
    }
  };
  startPress(e, {
    threshold: dragThreshold(e.pointerType),
    onDrag(x, y) {
      moved = true;
      node.setAttribute("data-moving-part", "");
      clear();
      const drop = measure(x, y);
      if (!drop) return;
      const after = drop.to > ids.indexOf(moving);
      const targets = groups.get(ids[drop.to])!;
      const target = targets[after ? targets.length - 1 : 0];
      target.setAttribute("data-insert", vertical ? (after ? "bottom" : "top") : after ? "right" : "left");
    },
    onEnd() {
      window.removeEventListener("pointerup", release, true);
      clear();
      node.removeAttribute("data-moving-part");
      holdOpen(false);
      if (moved) {
        window.addEventListener("click", skipClick, true);
        setTimeout(() => window.removeEventListener("click", skipClick, true), 0);
      }
    },
  });
  holdOpen(true);
  window.addEventListener("pointerup", release, true);
  return true;
}
