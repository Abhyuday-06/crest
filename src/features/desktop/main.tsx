import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { createRoot } from "react-dom/client";
import { invoke } from "@tauri-apps/api/core";
import { getCurrentWebviewWindow } from "@tauri-apps/api/webviewWindow";
import "../../styles/global.css";
import { isNative } from "../../platform/native";
import { settings } from "../../settings/store";
import { language, startLanguage, t } from "../../i18n";
import { startThemes } from "../themes/store";
import { SearchPanel } from "../taskbar/window/SearchPanel";
import { cycle, editFilter, ranked, type WindowEntry } from "./commands";
import { MagnifyingGlass, SquaresFour } from "../../ui/iconset";
import "./desktop.css";

type Action = "search" | "switch" | "next" | "previous" | "commit" | "close";
type SwitchEvent = Action | { key: string };
const preview = !isNative && import.meta.env.DEV;
const dismiss = (restore = false) => {
  if (isNative) void invoke("desktop_close", { restore });
};
const done = () => dismiss(false);

function Desktop() {
  language.use();
  const [mode, view] = useState<Action | null>(preview ? "search" : null);
  const [entries, setEntries] = useState<WindowEntry[]>([]);
  const [filter, setFilter] = useState("");
  const [index, select] = useState(0);
  const [loading, pending] = useState(false);
  const list = useRef<HTMLDivElement>(null);
  const input = useRef<HTMLInputElement>(null);
  const state = useRef({
    version: 0,
    active: false,
    held: false,
    loaded: false,
    commit: false,
    index: 0,
    items: [] as WindowEntry[],
    q: "",
    busy: false,
  });
  const s = state.current;
  const commit = () => {
    if (s.busy || !s.active) return;
    if (!s.loaded) {
      s.commit = true;
      return;
    }
    const item = ranked(s.items, s.q)[s.index];
    s.busy = true;
    if (!item) return dismiss(true);
    // A blur or Windows taking over can close the panel before IPC returns.
    // A late answer must never dismiss a newer switch or restore the old app.
    const version = s.version;
    void invoke("desktop_activate", { id: item.id, switcher: true }).then(
      () => {
        if (s.version === version) done();
      },
      (error) => {
        if (s.version === version && error !== "superseded") dismiss(true);
      },
    );
  };
  const move = (by: number) => {
    s.index = s.loaded ? cycle(s.index, by, ranked(s.items, s.q).length) : s.index + by;
    select(s.index);
  };
  const filterBy = (value: string) => {
    setFilter((s.q = value));
    select((s.index = 0));
  };
  const switchKey = (key: string, edit: boolean) => {
    if (!s.active || s.busy || s.commit) return false;
    if (key === "Escape") {
      s.active = false;
      dismiss(true);
    } else if (key === "Enter") {
      commit();
    } else if (key === "ArrowRight" || key === "ArrowLeft") {
      move(key === "ArrowRight" ? 1 : -1);
    } else if (key === "ArrowDown" || key === "ArrowUp") {
      move(key === "ArrowDown" ? 3 : -3);
    } else {
      if (!edit) return false;
      const field = input.current;
      // More than one accelerator may arrive before React paints. Use the
      // same current value for the next edit and for an immediate Alt-up.
      const next = editFilter(s.q, key, field?.selectionStart ?? s.q.length, field?.selectionEnd ?? s.q.length);
      if (!next) return false;
      filterBy(next.text);
      if (field) {
        field.focus({ preventScroll: true });
        field.value = next.text;
        field.setSelectionRange(next.caret, next.caret);
      }
    }
    return true;
  };
  useLayoutEffect(() => {
    if (mode !== "switch") return;
    const focus = () => input.current?.focus({ preventScroll: true });
    const onKey = (e: KeyboardEvent) => {
      if (!s.active || e.isComposing || e.defaultPrevented) return;
      if (e.key === "Tab") {
        e.preventDefault();
        move(e.shiftKey ? -1 : 1);
        return;
      }
      // Some WebView2 versions deliver Alt shortcuts directly to the DOM.
      // Also handle focus landing on the surface or a card before the input.
      // A system key can arrive without the Alt flag when focus changes.
      // Only Tab-initiated sessions own typing until the native Alt release.
      const edit = !e.ctrlKey && !e.metaKey && (s.held || e.altKey || e.target !== input.current);
      if (switchKey(e.key, edit)) e.preventDefault();
    };
    focus();
    window.addEventListener("focus", focus);
    window.addEventListener("keydown", onKey, true);
    return () => {
      window.removeEventListener("focus", focus);
      window.removeEventListener("keydown", onKey, true);
    };
  }, [mode]);
  useEffect(() => {
    if (!isNative) return;
    const off = getCurrentWebviewWindow().listen<SwitchEvent>("desktop://action", ({ payload: a }) => {
      if (typeof a === "object") {
        switchKey(a.key, true);
        return;
      }
      if (a === "commit") return commit();
      if (a === "close" || a === "search") {
        s.version++;
        s.active = false;
        s.held = false;
        setFilter((s.q = ""));
        view(a === "search" ? a : null);
        setEntries([]);
        s.items = [];
        return;
      }
      const by = a === "previous" ? -1 : 1;
      if (s.active) return move(by);
      const version = ++s.version;
      Object.assign(s, { active: true, held: a !== "switch", loaded: false, commit: false, index: by, q: "", busy: false });
      setFilter("");
      pending(true);
      view("switch");
      void invoke<WindowEntry[]>("desktop_list").then(
        (items) => {
          if (s.version !== version) return;
          s.loaded = true;
          s.items = items;
          setEntries(items);
          pending(false);
          move(0);
          if (s.commit) commit();
        },
        () => {
          if (s.version === version) dismiss(true);
        },
      );
    });
    void off.then(() => invoke("desktop_ready"));
    return () => void off.then((f) => f());
  }, []);
  const shown = useMemo(() => ranked(entries, filter), [entries, filter]);
  const painted = useRef("");
  useLayoutEffect(() => {
    if (mode === "switch") list.current?.querySelector('[aria-selected="true"]')?.scrollIntoView({ block: "nearest" });
    else {
      if (painted.current && isNative) void invoke("desktop_preview", { slots: [] }).catch(() => {});
      painted.current = "";
    }
  }, [mode, index, shown]);
  useLayoutEffect(() => {
    const root = list.current;
    if (!root || !isNative || mode !== "switch") return;
    // DWM owns the previews. Changing the selection alone never tears them down.
    let frame = 0;
    const paint = () => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => {
        const bounds = root.getBoundingClientRect();
        const slots = Array.from(root.querySelectorAll<HTMLElement>("[data-hwnd]")).flatMap((node) => {
          const { x, y, width: w, height: h } = node.getBoundingClientRect();
          return y >= bounds.top && y + h <= bounds.bottom ? [{ id: Number(node.dataset.hwnd), x, y, w, h }] : [];
        });
        const key = JSON.stringify([devicePixelRatio, slots]);
        if (key === painted.current) return;
        painted.current = key;
        void invoke("desktop_preview", { slots }).catch(() => {
          if (painted.current === key) painted.current = "";
        });
      });
    };
    paint();
    root.addEventListener("scroll", paint);
    window.addEventListener("resize", paint);
    return () => {
      cancelAnimationFrame(frame);
      root.removeEventListener("scroll", paint);
      window.removeEventListener("resize", paint);
    };
  }, [shown, mode]);
  if (!mode) return null;
  return (
    <main
      className="crest-desktop text-label"
      data-view={mode}
      onKeyDownCapture={(e) => {
        if (mode === "search" && e.key === "Escape") {
          e.preventDefault();
          dismiss(true);
        }
      }}
    >
      {mode === "search" ? (
        <SearchPanel dismiss={done} />
      ) : (
        <div className="switch-surface">
          <div className="switch-header">
            <MagnifyingGlass size={18} weight="bold" aria-hidden />
            <input
              ref={input}
              autoFocus
              type="search"
              maxLength={256}
              className="min-w-0 flex-1 bg-transparent text-body"
              aria-label={t("Fenster suchen")}
              placeholder={t("Fenster suchen")}
              value={filter}
              onChange={(e) => filterBy(e.target.value)}
            />
            <span className="switch-count" aria-live="polite">
              {loading ? "…" : shown.length ? `${index + 1} / ${shown.length}` : "0"}
            </span>
            <span aria-hidden className="switch-keys">
              <kbd className="rounded-md material:rounded-[8px]">Alt</kbd>
              <kbd className="rounded-md material:rounded-[8px]">Tab</kbd>
            </span>
          </div>
          <div className="switch-grid" role="listbox" aria-label={t("Fenster suchen")} ref={list}>
            {shown.map((w, i) => (
              <button
                key={w.id}
                type="button"
                role="option"
                aria-selected={index === i}
                className="switch-card"
                tabIndex={index === i ? 0 : -1}
                onClick={() => {
                  s.index = i;
                  commit();
                }}
              >
                <div data-hwnd={w.id} className="switch-picture">
                  {w.icon ? <img width={36} height={36} alt="" src={w.icon} /> : <SquaresFour size={32} aria-hidden />}
                </div>
                <div className="switch-label">
                  {w.icon ? <img width={22} height={22} alt="" src={w.icon} /> : <SquaresFour size={22} aria-hidden />}
                  <div className="min-w-0">
                    <p className="truncate text-footnote font-medium" title={w.title}>
                      {w.title}
                    </p>
                    <p className="truncate text-caption text-label-2">{w.app}</p>
                  </div>
                </div>
              </button>
            ))}
          </div>
          {!loading && !shown.length && (
            <p role="status" className="m-auto text-label-2">
              {t("Keine Fenster")}
            </p>
          )}
        </div>
      )}
    </main>
  );
}
startThemes();
void startLanguage(settings).then(() => createRoot(document.getElementById("root")!).render(<Desktop />));
