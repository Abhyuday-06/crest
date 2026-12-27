import { useEffect, useState } from "react";
import { restWhenStill } from "../../../notch/glass/rest";
import { onGlassUpload } from "../../../notch/glass/live";
import { setMemoryLow } from "../../../platform/native";
import { taskbar } from "../../../platform/services";
import { BAR_REST_MS, barRests, type BarUse } from "../rest";

/**
 * Unused for a while, the bar lets WebView2 trim its memory, back to normal as the pointer comes (rest.ts). A component of its own: the
 * pointer's coming and going redraws only it, never the bar.
 */
export function BarRest(use: Omit<BarUse, "hovered">) {
  const [hovered, setHovered] = useState(false);
  useEffect(() => taskbar.onHover(setHovered), []);
  const rests = barRests({ ...use, hovered });
  useEffect(() => {
    if (!rests) return setMemoryLow(false);
    return restWhenStill(BAR_REST_MS, setMemoryLow, onGlassUpload);
  }, [rests]);
  return null;
}
