import { createStore } from "../../lib/store";
import type { PowerState } from "../../notch/row/status";

// Share the most recent Windows power event without loading the alert
// handlers, clipboard or file shelf in compact widgets.
export const powerState = createStore<PowerState | null>(null);
