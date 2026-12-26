import { ReportView, reportMessage } from "./Report";
import { providerId } from "../reports";
import { invoke } from "@tauri-apps/api/core";
import { useState, useEffect } from "react";
import { t } from "../../../i18n";
import { createStore } from "../../../lib/store";
import { usage } from "../../usage/store";
import { settings } from "../../../settings/store";
import { windowLabel } from "../../usage/windowLabel";
import { extraNames, skyDate, usageCards } from "../catalogue";
import { timerActions } from "../../timer/store";
import { closePanel } from "../panel";

const journal = createStore<Record<string, string>>({}, { persist: "one-line-v1" });
type Endpoint = { url: string; field: string };
const saved = createStore<Record<string, Endpoint>>({}, { persist: "public-api-v1" });
const readings = new Map<string, { at: number; value: string }>();
const jobs = new Map<string, Promise<string>>();
const symbols: Record<string, string> = {
  "custom-api": "{}",
  "api-health": "↔",
  headlines: "≡",
  breaks: "Ⅱ",
  uptime: "↑",
  "internet-address": "IP",
  "night-light": "◐",
  brightness: "☼",
  screenshot: "⊹",
  commands: "⌘",
  "a-line-a-day": "✎",
};
const button = "pressable rounded-xl bg-fill-2 px-3 py-2 hover:bg-fill-3";
export function ExtraGlyph({ id }: { id: string }) {
  const key = id.slice(6);
  const today = skyDate(new Date());
  return (
    <span aria-hidden className="text-footnote font-semibold">
      {key === "moon"
        ? today.phase
        : key === "week-and-year"
          ? "W" + today.week
          : (symbols[key] ?? (key.endsWith("-chart") ? "▥" : extraNames[id]?.slice(0, 2)))}
    </span>
  );
}
function EndpointPanel({ id }: { id: string }) {
  const news = id === "extra_headlines";
  const health = id === "extra_api-health" || news;
  const config = saved.use()[id];
  const [url, setUrl] = useState(config?.url ?? "");
  const [field, setField] = useState(health ? "" : (config?.field ?? ""));
  const [state, report] = useState("");
  const [busy, setBusy] = useState(false);
  const key = JSON.stringify([id, url, field]);
  const cache = readings.get(key);
  async function refresh() {
    setBusy(true);
    report("");
    try {
      const request = jobs.get(key) ?? invoke<string>(news ? "widget_headlines" : "widget_json", { url, field });
      jobs.set(key, request);
      const value = await request;
      readings.set(key, { at: Date.now(), value });
      if (readings.size > 24) readings.delete(readings.keys().next().value!);
      saved.set((all) => ({ ...all, [id]: { url, field } }));
    } catch (error) {
      report(String(error));
    } finally {
      jobs.delete(key);
      setBusy(false);
    }
  }
  return (
    <div className="flex flex-col gap-2">
      <p className="text-caption text-label-2">
        {news && "RSS / Atom · "}
        {t("Nur öffentliche HTTPS-Adressen ohne Schlüssel")}
      </p>
      <input
        disabled={busy}
        value={url}
        placeholder="https://…"
        aria-label="URL"
        className={button}
        onChange={(e) => {
          setUrl(e.target.value);
          report("");
        }}
      />
      {!health && (
        <input
          disabled={busy}
          value={field}
          placeholder="items.0.value"
          aria-label="JSON"
          className={button}
          onChange={(e) => {
            setField(e.target.value);
            report("");
          }}
        />
      )}
      <div className="flex gap-2">
        <button className={button} disabled={busy || !url || (!field && !health)} onClick={refresh}>
          {busy ? "…" : t("Aktualisieren")}
        </button>
        {config && (
          <button
            disabled={busy}
            onClick={() => {
              readings.delete(key);
              saved.set((all) => {
                const next = { ...all };
                delete next[id];
                return next;
              });
              setUrl("");
              setField("");
              report("");
            }}
          >
            {t("Entfernen")}
          </button>
        )}
      </div>
      <div role="status" className="break-words">
        {state && <span>{reportMessage(state)}</span>}
        {cache && (
          <>
            <p className="text-caption text-label-2">{new Date(cache.at).toLocaleString()}</p>
            {news ? (
              <ol>
                {cache.value.split("\n").map((line) => (
                  <li key={line} className="border-b border-fill-3 py-2">
                    {line}
                  </li>
                ))}
              </ol>
            ) : (
              cache.value
            )}
          </>
        )}
      </div>
    </div>
  );
}
function UsageCard({ id }: { id: string }) {
  const provider = usageCards[id];
  const state = usage.use();
  const row = state.providers.find((p) => p.id === provider);
  const on = settings.use().usage[provider];
  if (!on)
    return (
      <p>
        {t("AI-Nutzung")} · {t("Nicht verfügbar")}
      </p>
    );
  if (!row) return <p role="status">{state.loading ? "…" : t("Keine Ergebnisse")}</p>;
  return (
    <div className="space-y-2">
      {row.plan && <p className="text-body font-semibold">{row.plan}</p>}
      {row.error && (
        <p role="status">
          {t("Nicht verfügbar")} · {row.error}
        </p>
      )}
      {row.balances?.map((b, i) => (
        <div key={i} className="flex justify-between">
          <span>{b.kind}</span>
          <strong>
            {b.currency} {b.amount.toLocaleString()}
          </strong>
        </div>
      ))}
      {row.windows.map((w, i) => (
        <div key={i}>
          <div className="flex justify-between">
            <span>{windowLabel(w.kind)}</span>
            <span>{Math.round(w.usedPercent)}%</span>
          </div>
          <progress className="w-full accent-link" aria-label={windowLabel(w.kind)} value={w.usedPercent} max="100" />
          {w.resetsAt && <p className="text-caption text-label-2">↻ {new Date(w.resetsAt).toLocaleString()}</p>}
        </div>
      ))}
      {!row.windows.length && !row.balances?.length && !row.error && <p>{t("Keine Ergebnisse")}</p>}
      {row.updatedAt > 0 && <p className="text-caption text-label-2">{new Date(row.updatedAt).toLocaleString()}</p>}
    </div>
  );
}

export function ExtraPanel({ id }: { id: string }) {
  const key = id.slice(6);
  const date = new Date();
  const day = [date.getFullYear(), date.getMonth() + 1, date.getDate()].join("-");
  const entries = journal.use();
  const [stats, setStats] = useState<[number, string | null] | null>(null);
  const sky = skyDate(date);
  useEffect(() => {
    if (key === "internet-address" || key === "uptime")
      void invoke<[number, string | null]>("desktop_stats")
        .then(setStats)
        .catch(() => setStats([0, null]));
  }, [key]);
  return (
    <section className="h-full space-y-3 overflow-auto p-4 text-footnote text-label">
      <h2 className="text-body font-semibold">
        <ExtraGlyph id={id} /> {extraNames[id]}
      </h2>
      {Object.hasOwn(usageCards, id) ? (
        <UsageCard id={id} />
      ) : providerId(key) || key === "total-revenue" ? (
        <ReportView id={key} />
      ) : key === "headlines" || key === "custom-api" || key === "api-health" ? (
        <EndpointPanel id={id} />
      ) : key === "breaks" ? (
        <div className="flex gap-2">
          {[5, 10, 15].map((n) => (
            <button
              key={n}
              className={button}
              onClick={() => {
                timerActions.select("break", n * 60);
                timerActions.start();
                closePanel();
              }}
            >
              {n} min
            </button>
          ))}
        </div>
      ) : key === "a-line-a-day" ? (
        <>
          <label>
            {date.toLocaleDateString()}
            <input
              className={button + " w-full"}
              maxLength={280}
              value={entries[day] ?? ""}
              onChange={(e) => journal.set({ ...entries, [day]: e.target.value })}
            />
          </label>
          {Object.entries(entries)
            .reverse()
            .filter(([d, value]) => d !== day && value)
            .map(([d, v]) => (
              <p className="break-words" key={d}>
                {d} · {v}
              </p>
            ))}
        </>
      ) : (
        <p className="text-xl tabular-nums">
          {key === "moon"
            ? "≈ " + sky.light + "%"
            : key === "week-and-year"
              ? sky.year + " · W" + sky.week
              : !stats
                ? "…"
                : key === "uptime" && stats[0]
                  ? Math.floor(stats[0] / 86400) + " d " + Math.floor((stats[0] / 3600) % 24) + " h " + Math.floor((stats[0] / 60) % 60) + " min"
                  : (stats[1] ?? t("Nicht verfügbar"))}
        </p>
      )}
    </section>
  );
}
