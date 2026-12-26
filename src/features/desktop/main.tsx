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
  const state = useRef({ version: 0, active: false, loaded: false, commit: false, index: 0, items: [] as WindowEntry[], q: "", busy: false });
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
    void invoke("desktop_activate", { id: item.id }).then(done, () => dismiss(true));
  };
  const move = (by: number) => {
    s.index = s.loaded ? cycle(s.index, by, ranked(s.items, s.q).length) : s.index + by;
    select(s.index);
  };
  useEffect(() => {
    if (!isNative) return;
    const off = getCurrentWebviewWindow().listen<Action>("desktop://action", ({ payload: a }) => {
      if (a === "commit") return commit();
      if (a === "close" || a === "search") {
        s.version++;
        s.active = false;
        view(a === "search" ? a : null);
        setEntries([]);
        s.items = [];
        return;
      }
      const by = a === "previous" ? -1 : 1;
      if (s.active) return move(by);
      const version = ++s.version;
      Object.assign(s, { active: true, loaded: false, commit: false, index: by, q: "", busy: false });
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
        () => dismiss(true),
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
        if (e.key === "Escape") {
          e.preventDefault();
          s.active = false;
          dismiss(true);
          return;
        }
        if (mode !== "switch" || e.nativeEvent.isComposing) return;
        if (e.altKey && !e.ctrlKey && !e.metaKey && e.target instanceof HTMLInputElement) {
          const field = e.target;
          const next = editFilter(field.value, e.key, field.selectionStart ?? 0, field.selectionEnd ?? 0);
          if (next) {
            e.preventDefault();
            setFilter((s.q = next.text));
            select((s.index = 0));
            queueMicrotask(() => field.setSelectionRange(next.caret, next.caret));
            return;
          }
        }
        const delta: Record<string, number> = { Tab: e.shiftKey ? -1 : 1, ArrowRight: 1, ArrowLeft: -1, ArrowDown: 3, ArrowUp: -3 };
        if (e.key === "Enter") {
          e.preventDefault();
          commit();
        } else if (delta[e.key]) {
          e.preventDefault();
          move(delta[e.key]);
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
              autoFocus
              type="search"
              className="min-w-0 flex-1 bg-transparent text-body"
              aria-label={t("Fenster suchen")}
              placeholder={t("Fenster suchen")}
              value={filter}
              onChange={(e) => {
                s.q = e.target.value;
                setFilter(s.q);
                select((s.index = 0));
              }}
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
