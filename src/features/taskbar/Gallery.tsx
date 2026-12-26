import { useState, type ReactNode } from "react";
import { invoke } from "@tauri-apps/api/core";
import { t } from "../../i18n";
import { settings } from "../../settings/store";
import type { PartId } from "../../notch/row/parts";
import { catalogue, screenPrefs } from "./catalogue";
import { addWidget, isWidget, removeWidget, type Removable } from "./widgets";
import { TASKBAR_DEFAULTS } from "./model";
import { setTaskbar } from "./store";
import { ReportKey } from "./window/Report";
import { providerId } from "./reports";
import { ExtraGlyph } from "./window/Extra";

const groups = [...new Set(catalogue.map((r) => r.category))];
const button = "pressable rounded-lg bg-fill-2 px-3 py-1.5 hover:bg-fill-3 disabled:opacity-40";
export function Gallery({ renderPreview }: { renderPreview: (id: PartId) => ReactNode }) {
  const { taskbar: bar } = settings.use();
  const [group, setGroup] = useState("");
  const [filter, setFilter] = useState("");
  const [chosen, choose] = useState("next-event");
  const [screen, setScreen] = useState("taskbar");
  const [error, report] = useState(false);
  const list = catalogue.filter(
    (r) => (!group || r.category === group) && (r.label + " " + r.category + " " + r.status).toLowerCase().includes(filter.trim().toLowerCase()),
  );
  const row = list.find((r) => r.id === chosen) ?? list[0];
  const id = row?.item as Removable | null;
  const active = id && Object.values(bar.zones).some((zone) => zone.includes(id));
  const hidden = id && bar.screenPrefs?.hidden[screen]?.includes(id);
  function place(zone: "left" | "right" | null) {
    if (!id) return;
    setTaskbar((cur) => {
      const rest = removeWidget(cur.zones, id);
      const readingOnly =
        id !== "readings"
          ? cur.readingOnly
          : !zone
            ? null
            : row.id === "graphics"
              ? "gpu"
              : row.id === "memory"
                ? "ram"
                : row.id === "processor"
                  ? "cpu"
                  : null;
      return {
        readingOnly,
        zones: zone ? addWidget(rest, id, zone) : rest,
        variants: zone && row.variant ? { ...cur.variants, [id]: row.variant } : cur.variants,
      };
    });
  }
  return (
    <section className="mb-5 rounded-2xl bg-fill-1 p-3 text-footnote text-label">
      <div className="mb-3 flex flex-wrap items-center gap-2">
        <input
          type="search"
          placeholder={t("Widgets suchen")}
          aria-label={t("Widgets suchen")}
          value={filter}
          onChange={(e) => setFilter(e.target.value)}
          className="min-w-0 flex-1 rounded-lg bg-fill-2 px-3 py-2"
        />
        <select value={group} onChange={(e) => setGroup(e.target.value)} className={button} aria-label={t("Kategorie")}>
          <option value="">
            {t("Alle")} · {catalogue.length}
          </option>
          {groups.map((g) => (
            <option key={g}>{g}</option>
          ))}
        </select>
      </div>
      {!row ? (
        <p role="status">{t("Keine Ergebnisse")}</p>
      ) : (
        <div className="grid grid-cols-[minmax(110px,35%)_1fr] gap-3">
          <div className="max-h-64 overflow-y-auto">
            {list.map((r) => (
              <button
                type="button"
                key={r.id}
                aria-pressed={r === row}
                onClick={() => {
                  choose(r.id);
                  report(false);
                }}
                className="block w-full rounded-lg px-2 py-2 text-start hover:bg-fill-2 aria-pressed:bg-fill-3"
              >
                {r.label}
              </button>
            ))}
          </div>
          <div className="min-w-0 space-y-2">
            <div className="text-caption text-label-2">
              {row.category} · {row.status}
            </div>
            <strong className="block text-body">{row.label}</strong>
            {id && (
              <>
                <div className="max-h-32 overflow-auto rounded-xl bg-fill-2 p-2">
                  <small>{t("Vorschau")}</small>
                  {isWidget(id) ? (
                    renderPreview(id)
                  ) : (
                    <div className="flex items-center gap-2 py-2">
                      {id.startsWith("tool:extra_") && <ExtraGlyph id={id.slice(5)} />} {row.label}
                    </div>
                  )}
                </div>
                <div className="flex flex-wrap gap-1">
                  <button className={button} onClick={() => place("left")}>
                    {t("Linke Seite")}
                  </button>
                  <button className={button} onClick={() => place("right")}>
                    {t("Rechte Seite")}
                  </button>
                  {active && (
                    <button className={button} onClick={() => place(null)}>
                      {t("Entfernen")}
                    </button>
                  )}
                </div>
                {active && (
                  <div className="flex flex-wrap items-center gap-2">
                    <select className={button} value={screen} aria-label={t("Bildschirm")} onChange={(e) => setScreen(e.target.value)}>
                      {Array.from({ length: 8 }, (_, i) => (
                        <option key={i} value={i ? "taskbar-" + i : "taskbar"}>
                          {t("Bildschirm")} {i + 1}
                        </option>
                      ))}
                    </select>
                    <label>
                      <input
                        type="checkbox"
                        checked={!hidden}
                        onChange={() =>
                          setTaskbar((cur) => {
                            const prefs = screenPrefs(cur.screenPrefs);
                            const ids = prefs.hidden[screen] ?? [];
                            prefs.hidden[screen] = hidden ? ids.filter((x) => x !== id) : [...ids, id];
                            return { screenPrefs: prefs };
                          })
                        }
                      />{" "}
                      {t("Anzeigen")}
                    </label>
                  </div>
                )}
              </>
            )}
            {providerId(row.id) && <ReportKey key={row.id} source={providerId(row.id)} />}
            {row.url && (
              <button className={button} onClick={() => void invoke("widget_dashboard", { id: row.id }).catch(() => report(true))}>
                {t("Dashboard öffnen")} ↗
              </button>
            )}
            {(error || (!id && !row.url)) && <div role="status">{t("Nicht verfügbar")}</div>}
          </div>
        </div>
      )}
      <button
        className="mt-2 px-2 py-1 text-label-2 hover:text-label"
        onClick={() => {
          if (confirm(t("Widget-Anordnung zurücksetzen?")))
            setTaskbar({ zones: TASKBAR_DEFAULTS.zones, readingOnly: null, variants: {}, screenPrefs: screenPrefs(null) });
        }}
      >
        {t("Widget-Anordnung zurücksetzen?")}
      </button>
    </section>
  );
}
