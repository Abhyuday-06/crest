import { useEffect, useState } from "react";
import { AnimatePresence, motion } from "motion/react";
import { useStill } from "../../../design/still";
import type { Badge } from "../../../features/gmail/model";
import { Equalizer } from "../../../features/now-playing/Equalizer";
import { powerState } from "../../../features/status/power";
import { locale, t } from "../../../i18n";
import { settings } from "../../../settings/store";
import { BatteryGlyph } from "../../../ui/glyphs";
import { batteryTint, batteryWidth } from "../../../ui/glyphModel";
import { CalendarBlank } from "../../../ui/iconset";
import { measureTabularInPage } from "../measure";
import { nextFace, rotationOrder, ROTATION_MS, type Face } from "../rotation";
import { useMinuteTick } from "./Clock";
import { MailPart } from "./MailPart";
import type { Reading } from "./Readings";

const BATTERY_SIZE = 12;
export const statusWidth = () => Math.ceil(Math.max(64, batteryWidth(BATTERY_SIZE) + 4 + measureTabularInPage("888%")));

function DateFace({ paused }: { paused: boolean }) {
  const now = new Date(useMinuteTick(!paused));
  const date = now.toLocaleDateString(locale(), { day: "numeric", month: "short" });
  const text =
    measureTabularInPage(date) + 19 <= statusWidth() ? date : now.toLocaleDateString(locale(), { day: "numeric", month: "numeric" });
  const full = now.toLocaleDateString(locale(), { dateStyle: "full" });
  return (
    <span className="flex items-center gap-1" title={full} aria-label={full}>
      <CalendarBlank size={15} weight="fill" className="text-(--hue-orange)" />
      {text}
    </span>
  );
}

export function RotatingStatus({
  badge,
  paused,
  covered,
  playing,
  battery,
  batteryPinned,
}: {
  badge: Badge;
  paused: boolean;
  covered: boolean;
  playing: boolean;
  battery?: Reading;
  batteryPinned: boolean;
}) {
  const still = useStill();
  const power = powerState.use();
  const datePinned = settings.use((s) => s.closed.parts.clock && s.closed.clockDate);
  const tools = settings.use((s) => s.tools);
  const enabled = (id: string) => tools.some((tool) => tool.id === id && tool.enabled);
  const value = power?.battery && power.percent != null ? power.percent : battery?.value;
  const percent = value == null || batteryPinned ? null : Math.round(value);
  const charging = power?.battery ? power.charging : !!battery?.charging;
  const order = rotationOrder(percent != null, playing, datePinned);
  const [selected, select] = useState<Face>("battery");
  const [hidden, setHidden] = useState(document.hidden);
  const active = order.includes(selected) ? selected : order[0];
  const next = nextFace(order, active, paused || covered || hidden);
  useEffect(() => {
    const visibility = () => setHidden(document.hidden);
    document.addEventListener("visibilitychange", visibility);
    return () => document.removeEventListener("visibilitychange", visibility);
  }, []);
  // Use a single timeout, independent of media progress and sensor updates.
  useEffect(() => {
    if (!next) return;
    const id = window.setTimeout(() => select(next), ROTATION_MS);
    return () => window.clearTimeout(id);
  }, [active, next]);

  // If the date and battery are both pinned elsewhere and music is off,
  // leave a small Gmail shortcut rather than an empty space or a duplicate.
  if (!active)
    return (
      <span className="flex size-full items-center justify-center" data-open="gmail">
        <MailPart badge={{ ...badge, count: null }} />
      </span>
    );
  let tool = "overview";
  let face;
  if (active === "battery" && percent != null) {
    if (enabled("system")) tool = "system";
    const label = `${t("Akku")} · ${percent}%`;
    face = (
      <span data-reading="battery" className="flex items-center gap-1" title={label} aria-label={label}>
        <BatteryGlyph
          percent={percent}
          charging={charging}
          size={BATTERY_SIZE}
          tint={batteryTint(percent <= 20 && !charging, !!power?.saver, charging)}
        />
        {percent}%
      </span>
    );
  } else if (active === "equalizer") {
    tool = "media";
    face = (
      <span role="img" aria-label={t("Equalizer")} title={t("Equalizer")}>
        <Equalizer look="wave" height={16} playing={playing && !covered && !hidden} />
      </span>
    );
  } else {
    if (enabled("calendar")) tool = "calendar";
    face = <DateFace paused={covered || hidden} />;
  }

  return (
    <span
      data-open={tool}
      data-rotation={active}
      className="tabular relative flex size-full items-center justify-center overflow-hidden whitespace-nowrap text-footnote font-medium text-label"
    >
      <AnimatePresence initial={false}>
        <motion.span
          key={active}
          className="absolute flex items-center justify-center"
          initial={{ opacity: 0, y: still ? 0 : 7 }}
          animate={{ opacity: 1, y: 0 }}
          exit={{ opacity: 0, y: still ? 0 : -7 }}
          transition={{ duration: still ? 0 : 0.24, ease: [0.22, 0.72, 0.24, 1] }}
        >
          {face}
        </motion.span>
      </AnimatePresence>
      {(badge.fresh || badge.stale) && (
        <span
          data-open="gmail"
          title={badge.stale ? "Gmail · Check connection" : "Gmail · New mail"}
          className={"absolute end-0 top-1 size-1.5 rounded-full ring-1 ring-notch " + (badge.stale ? "bg-orange" : "bg-link")}
        />
      )}
    </span>
  );
}
