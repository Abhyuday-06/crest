// Keep the Gmail position stable for drag-and-drop and switch only its content.
export const ROTATION_MS = 6000;
export type Face = "battery" | "equalizer" | "date";

export function rotationOrder(battery: boolean, playing: boolean, datePinned: boolean): Face[] {
  const order: Face[] = [];
  if (battery) order.push("battery");
  if (playing) order.push("equalizer");
  if (!datePinned) order.push("date");
  return order;
}

export function nextFace(order: Face[], current: Face, paused: boolean): Face | null {
  if (paused || order.length < 2) return null;
  return order[(order.indexOf(current) + 1) % order.length];
}

// Fold the preset's single battery into the rotation. Keep custom multi-sensor
// layouts and a requested time estimate exactly where the user put them.
export function foldBattery(readings: readonly { id: string; reserveTime?: boolean }[]): boolean {
  return readings.length === 1 && readings[0].id === "battery" && !readings[0].reserveTime;
}
