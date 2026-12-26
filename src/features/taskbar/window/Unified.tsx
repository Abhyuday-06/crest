import { useEffect, useRef, useState, type MouseEventHandler } from "react";
import { Timer, BellSimple, Tray, CheckCircle, CalendarBlank, CloudSun, Play, Pause, SkipBack, SkipForward, PushPin } from "../../../ui/iconset";
import { motion, AnimatePresence } from "motion/react";
import { t, locale } from "../../../i18n";
import { postFiles } from "../../../platform/drop";
import { useNowPlaying, media } from "../../../platform/media";
import { settings } from "../../../settings/store";
import { timer, remainingOf, useSecondTick } from "../../timer/store";
import { CopyCodePill } from "../../notices/CopyCode";
import { noticeCode } from "../../notices/otp";
import { usePresenting } from "../../privacy/store";
import { calendar, dismissCalendarNotice, joinMeeting, snoozeEvent } from "../../calendar/store";
import { eventsOn, meetingLink, startOfDay, addDays } from "../../calendar/model";
import { quickEvent } from "../../calendar/local";
import { EventEditor } from "../../calendar/EventEditor";
import { todos } from "../../todos/store";
import { barFeed, noticeCount } from "../barStores";
import { closePanel, openPanel, panel } from "../panel";
import { activity } from "../unified";
import "./unified.css";

let grace = 0;
let pinned = false;
const stay = () => window.clearTimeout(grace);
const leave = () => {
  stay();
  grace = window.setTimeout(() => {
    if (pinned || panel.get()?.content.kind !== "dashboard") return;
    if (document.querySelector(".unified-edit,.unified-day:focus-within,.unified-day:hover,.unified-pill:hover,.unified-pill:focus-visible")) return;
    closePanel();
  }, 340);
};
const time = (ms: number) => new Date(ms).toLocaleTimeString(locale(), { hour: "2-digit", minute: "2-digit" });
function countdown(seconds: number) {
  const n = Math.ceil(seconds);
  return Math.floor(n / 60) + ":" + String(n % 60).padStart(2, "0");
}

export function UnifiedPill({ onMenu, paused }: { onMenu: MouseEventHandler<HTMLButtonElement>; paused: boolean }) {
  const clickOnly = settings.use().taskbar.clickOnly;
  const open = panel.use()?.content.kind === "dashboard";
  const feed = barFeed.use(),
    session = timer.use(),
    track = useNowPlaying(),
    presenting = usePresenting();
  const [drop, feedback] = useState(""),
    [device, connected] = useState("");
  const known = useRef<string[] | null>(null);
  const hover = useRef(0),
    flash = useRef(0);
  useEffect(() => {
    const ids = feed.btDevices.map((d) => d.id);
    const fresh = feed.btDevices.find((d) => known.current && !known.current.includes(d.id));
    known.current = ids;
    if (!fresh) return;
    connected(fresh.name + (fresh.battery === null ? "" : " · " + fresh.battery + "%"));
    const id = window.setTimeout(() => connected(""), 4500);
    return () => {
      window.clearTimeout(id);
      connected("");
    };
  }, [JSON.stringify(feed.btDevices)]);
  useEffect(
    () => () => {
      window.clearTimeout(flash.current);
      window.clearTimeout(hover.current);
      stay();
    },
    [],
  );
  const now = useSecondTick(!paused && (!!session.endsAt || !!feed.pop));
  const [minute, setMinute] = useState(Date.now);
  useEffect(() => {
    if (paused) return;
    setMinute(Date.now());
    const id = window.setInterval(() => setMinute(Date.now()), 15000);
    return () => window.clearInterval(id);
  }, [paused]);
  const kind = activity({
    drop: !!drop,
    finished: session.finished,
    notice: !presenting && !!feed.pop,
    reminder: !presenting && !!feed.reminder,
    device: !!device,
    timer: !!session.endsAt,
    playing: !!track?.isPlaying,
  });
  const text = {
    drop,
    device,
    finished: t("Timer beendet"),
    notice: feed.pop?.appName + " · " + feed.pop?.title,
    reminder: feed.reminder && time(feed.reminder.start) + " · " + feed.reminder.title,
    timer: (session.mode === "focus" ? t("Fokus") : t("Timer")) + " · " + countdown(remainingOf(session, now)),
    playing: feed.title?.text || track?.title,
    clock: new Date(minute).toLocaleDateString(locale(), { weekday: "short", day: "numeric", month: "short" }) + "  ·  " + time(minute),
  }[kind];
  const show = (el: HTMLElement, hold = false) => {
    stay();
    const r = el.getBoundingClientRect();
    pinned = hold;
    openPanel({ kind: "dashboard" }, { x: r.left, w: r.width });
  };
  return (
    <button
      type="button"
      className="unified-pill"
      data-kind="crest"
      data-panel
      aria-haspopup="dialog"
      aria-expanded={open}
      onContextMenu={onMenu}
      onPointerEnter={(e) => {
        stay();
        if (clickOnly || e.pointerType === "touch" || panel.get()) return;
        const node = e.currentTarget;
        hover.current = window.setTimeout(() => {
          if (!panel.get()) show(node);
        }, 190);
      }}
      onPointerLeave={() => {
        window.clearTimeout(hover.current);
        leave();
      }}
      onFocus={(e) => {
        if (!clickOnly && e.currentTarget.matches(":focus-visible")) show(e.currentTarget);
      }}
      onBlur={leave}
      onClick={(e) => {
        if (open && pinned) closePanel();
        else show(e.currentTarget, true);
      }}
      onDragOver={(e) => {
        if (e.dataTransfer.types.includes("Files")) {
          e.preventDefault();
          e.dataTransfer.dropEffect = "copy";
          feedback(t("Zur Ablage hinzufügen"));
          stay();
        }
      }}
      onDragLeave={() => feedback("")}
      onDrop={(e) => {
        e.preventDefault();
        const files = [...e.dataTransfer.files];
        feedback(files.length && postFiles("shelf-drop", files) ? t("An Ablage gesendet") : t("Nicht verfügbar"));
        window.clearTimeout(flash.current);
        flash.current = window.setTimeout(() => feedback(""), 2300);
      }}
    >
      {kind === "playing" && track?.artwork ? (
        <img alt="" src={track.artwork} className="size-5 rounded-md object-cover" />
      ) : (
        <span className={"unified-light " + kind} aria-hidden />
      )}
      <AnimatePresence initial={false} mode="wait">
        <motion.span
          key={kind}
          initial={{ opacity: 0, y: 3 }}
          animate={{ opacity: 1, y: 0 }}
          exit={{ opacity: 0, y: -2 }}
          transition={{ duration: 0.1 }}
          className="truncate"
        >
          {text}
        </motion.span>
      </AnimatePresence>
    </button>
  );
}

export function Dashboard() {
  const [held, pin] = useState(pinned);
  const [query, change] = useState("");
  const [editing, edit] = useState<ReturnType<typeof quickEvent>>(null);
  const [selected, pick] = useState(0);
  const feed = barFeed.use(),
    track = useNowPlaying(),
    count = noticeCount.use(),
    session = timer.use();
  const items = todos.use().tasks.filter((x) => !x.done),
    data = calendar.use().data;
  const now = useSecondTick(!!session.endsAt || !!feed.pop);
  const prefs = settings.use(),
    presenting = usePresenting();
  const event = feed.reminder,
    link = event && meetingLink(event);
  const code = feed.pop && !presenting && prefs.notices.copyCodes ? noticeCode(feed.pop) : null;
  const target = quickEvent(query);
  const days = Array.from({ length: 7 }, (_, i) => addDays(startOfDay(now), i));
  const day = eventsOn(data?.events ?? [], days[selected]);
  const go = (tool: string) => openPanel({ kind: "tool", tool }, panel.get()!.anchor);
  useEffect(
    () => () => {
      stay();
      pinned = false;
    },
    [],
  );
  if (editing)
    return (
      <div className="unified-edit h-full" onPointerEnter={stay}>
        <EventEditor
          initial={editing}
          close={() => {
            change("");
            edit(null);
          }}
        />
      </div>
    );
  return (
    <div className="unified-day text-label" onPointerEnter={stay} onPointerLeave={leave} onBlur={leave} onFocus={stay} onDragEnter={stay}>
      <div className="flex items-center justify-between gap-2">
        <button className="unified-heading text-body font-semibold" onClick={() => go("calendar")}>
          {new Date(days[selected]).toLocaleDateString(locale(), { weekday: "long", month: "short", day: "numeric" })}
        </button>
        <button className="ms-auto flex items-center gap-1" onClick={() => go("weather")}>
          <CloudSun size={16} />
          {feed.weather ? Math.round(prefs.units.temp === "f" ? feed.weather.temp * 1.8 + 32 : feed.weather.temp) + "°" : t("Wetter")}
        </button>
        <button
          aria-label={held ? t("Lösen") : t("Anheften")}
          aria-pressed={held}
          onClick={() => {
            pinned = !held;
            pin(!held);
          }}
        >
          <PushPin size={16} weight={held ? "fill" : "regular"} />
        </button>
      </div>
      <div className="unified-days grid grid-cols-7 gap-1" aria-label={t("Kalender")}>
        {days.map((d, i) => (
          <button key={d} onClick={() => pick(i)} aria-pressed={selected === i} className="flex flex-col items-center">
            <span className="text-caption">{new Date(d).toLocaleDateString(locale(), { weekday: "short" })}</span>
            <strong className="text-body">{new Date(d).getDate()}</strong>
            <span className="h-1 w-1 rounded-full" style={{ background: eventsOn(data?.events ?? [], d).length ? "currentColor" : "transparent" }} />
          </button>
        ))}
      </div>
      {!presenting && event ? (
        <div className="flex items-center gap-1" role="status">
          <button className="min-w-0 flex-1 truncate text-left" onClick={() => go("calendar")}>
            {time(event.start)} · {event.title}
          </button>
          {link && <button onClick={() => joinMeeting(event.id, link)}>{t("Beitreten")}</button>}
          <button onClick={() => snoozeEvent(event)}>{t("5 Minuten später")}</button>
          <button onClick={() => dismissCalendarNotice(event.id)}>{t("Ausblenden")}</button>
        </div>
      ) : (
        <button className="flex items-center gap-2 text-start" onClick={() => go("calendar")}>
          <CalendarBlank size={16} />
          <span className="truncate">{!presenting && day.length ? time(day[0].start) + " · " + day[0].title : t("Kalender")}</span>
        </button>
      )}
      {feed.pop && !presenting && (
        <div className="flex items-center gap-2">
          <button className="min-w-0 flex-1 truncate" onClick={() => go("notices")}>
            {feed.pop.appName} · {feed.pop.title}
          </button>
          {code && <CopyCodePill code={code} />}
          <span>{t("Karte schließt in {n} s", { n: Math.max(0, Math.ceil((feed.pop.at + 6000 - now) / 1000)) })}</span>
        </div>
      )}
      <form
        className="flex gap-1 rounded-xl bg-fill-2 p-1"
        onSubmit={(e) => {
          e.preventDefault();
          if (target) edit(target);
        }}
      >
        <input
          className="min-w-0 flex-1 px-2"
          value={query}
          placeholder="Gym Fri 7am"
          aria-label={t("Termin hinzufügen")}
          onChange={(e) => change(e.target.value)}
        />
        <button type="submit" disabled={!target}>
          {t("Termin prüfen")}
        </button>
      </form>
      <div className="unified-grid grid grid-cols-2 gap-2">
        <button className="truncate text-start" onClick={() => go("todos")}>
          <CheckCircle size={18} />
          <span className="truncate">{!presenting && items[0] ? items[0].text : t("Aufgaben")}</span>
        </button>
        <button onClick={() => go("timer")}>
          <Timer size={18} />
          {session.endsAt ? countdown(remainingOf(session, now)) : t("Timer")}
        </button>
        <button onClick={() => go("notices")}>
          <BellSimple size={18} />
          {t("Mitteilungen")}
          {count === null ? "" : " · " + count}
        </button>
        <button onClick={() => go("shelf")}>
          <Tray size={18} />
          {t("Ablage")}
        </button>
      </div>
      <div className="flex items-center gap-1">
        {track?.artwork && <img alt="" className="size-9 rounded-lg object-cover" src={track.artwork} />}
        <button className="min-w-0 flex-1 truncate text-start" onClick={() => go("media")}>
          {feed.title?.text || track?.title || t("Musik")}
        </button>
        {track && (
          <>
            <button aria-label={t("Zurück")} onClick={() => void media.previous()}>
              <SkipBack size={15} weight="fill" />
            </button>
            <button aria-label={t("Wiedergabe")} onClick={() => void media.toggle()}>
              {track.isPlaying ? <Pause size={15} weight="fill" /> : <Play size={15} weight="fill" />}
            </button>
            <button aria-label={t("Weiter")} onClick={() => void media.next()}>
              <SkipForward size={15} weight="fill" />
            </button>
          </>
        )}
      </div>
    </div>
  );
}
