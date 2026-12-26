import { useEffect, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { createStore } from "../../../lib/store";
import { t } from "../../../i18n";
import { settings } from "../../../settings/store";
import { secrets, type SecretName } from "../../../platform/services";
import { minorUnits, money, providerId, series, type Report } from "../reports";

const names: Record<string, SecretName> = {
  shopify: "shopify.key",
  youtube: "youtube.key",
  x: "x.key",
  instagram: "instagram.key",
  tiktok: "tiktok.key",
  supabase: "supabase.key",
  dub: "dub.key",
  datafast: "datafast.key",
  stripe: "stripe.key",
  polar: "polar.key",
  lemon: "lemon.key",
  paddle: "paddle.key",
  dodo: "dodo.key",
  linear: "linear.key",
  plausible: "plausible.key",
  "github-inbox": "github.token",
};
const site = createStore("", { persist: "plausible-site-v1" });
const identifiers = createStore<Record<string, string>>({}, { persist: "report-parameters-v1" });
const inputLabels: Record<string, string> = {
  shopify: "store.myshopify.com",
  plausible: "Site ID",
  datafast: "Website ID",
  youtube: "@YouTube",
  x: "@X",
};
const versions = createStore<Record<string, string>>({}, { persist: "report-versions-v1" });
const style = "min-w-0 rounded-lg bg-fill-2 px-2 py-1.5 text-footnote text-label disabled:opacity-50";
export function reportMessage(error: string) {
  switch (error) {
    case "":
      return "";
    case "offline":
      return t("Keine Verbindung");
    case "permission":
    case "denied":
      return t("Keine Berechtigungen");
    case "rate-limit":
      return t("Limit erreicht (429), kurz warten");
    case "empty":
      return t("Keine Ergebnisse");
    case "timeout":
      return t("Zeitüberschreitung");
    case "site":
    case "handle":
      return t("Widgets") + " · " + error;
    default:
      return t("Nicht verfügbar") + " · " + error;
  }
}
const cached = new Map<string, { at: number; report: Report }>();
const active = new Map<string, Promise<Report>>();
const blocked = new Map<string, number>();
export function ReportKey({ source }: { source: string }) {
  const keyName = names[source];
  const [value, setValue] = useState("");
  const [stored, show] = useState(false);
  const [error, report] = useState("");
  const [domain, setDomain] = useState(source === "plausible" ? site.get() : (identifiers.get()[source] ?? ""));
  const label = inputLabels[source];
  useEffect(() => {
    let here = true;
    if (keyName)
      void secrets.has(keyName).then(
        (ok) => here && show(ok),
        () => here && report(t("Nicht verfügbar")),
      );
    return () => {
      here = false;
    };
  }, [keyName]);
  if (!keyName) return null;
  async function save(key: string) {
    try {
      const shop = domain
        .trim()
        .toLowerCase()
        .replace(/\.myshopify\.com$/, "");
      if (source === "shopify" && key && !/^[a-z0-9][a-z0-9-]{0,61}[a-z0-9]$/.test(shop)) {
        report("store.myshopify.com");
        return;
      }
      await secrets.set(keyName, key && source === "shopify" ? JSON.stringify({ shop, key }) : key);
      if (source === "plausible") site.set(key ? domain.trim() : "");
      else if (label) identifiers.set((prev) => ({ ...prev, [source]: key ? (source === "shopify" ? shop : domain.trim()) : "" }));
      if (!key) setDomain("");
      versions.set((cur) => ({ ...cur, [source]: crypto.randomUUID() }));
      show(!!key);
      report("");
      setValue("");
    } catch {
      report(t("Fehler"));
    }
  }
  return (
    <div className="flex flex-col gap-1">
      <label>
        {keyName} · {t("Nur lesen")}
      </label>
      {label && <input aria-label={label} placeholder={label} className={style} value={domain} onChange={(e) => setDomain(e.target.value)} />}
      <input
        aria-label={keyName}
        className={style}
        type="password"
        autoComplete="off"
        value={value}
        placeholder={stored ? t("Schlüssel gespeichert") : t("API-Schlüssel")}
        onChange={(e) => setValue(e.target.value)}
      />
      <div className="flex gap-2">
        <button className={style} disabled={!value.trim() || (!!label && !domain.trim())} onClick={() => void save(value.trim())}>
          {t("Speichern")}
        </button>
        {stored && (
          <button className={style} onClick={() => void save("")}>
            {t("Trennen")}
          </button>
        )}
      </div>
      <span role="status">{error}</span>
    </div>
  );
}
const scope = ["stripe", "polar", "lemon", "paddle", "dodo", "shopify"];
export function ReportView({ id }: { id: string }) {
  const [selected, pick] = useState("stripe");
  const source = id === "total-revenue" ? selected : providerId(id);
  const place = settings.use().weather;
  const domain = site.use();
  const ids = identifiers.use();
  const parameter = source === "air-quality" ? (place ? place.lat + "," + place.lon : "") : source === "plausible" ? domain : (ids[source] ?? "");
  const version = versions.use()[source];
  const key = JSON.stringify([source, parameter, version]);
  const [days, range] = useState(7);
  const [error, note] = useState("");
  const [busy, wait] = useState(false);
  const data = cached.get(key);
  const read = async () => {
    if ((blocked.get(key) ?? 0) > Date.now()) {
      note("rate-limit");
      return;
    }
    note("");
    wait(true);
    try {
      const work = active.get(key) ?? invoke<Report>("widget_report", { source, parameter });
      active.set(key, work);
      const report = await work;
      if (versions.get()[source] === version) {
        const result = source === "shopify" ? { sales: report.sales?.map((r) => ({ ...r, amount: minorUnits(r.amount, r.currency) })) } : report;
        cached.set(key, { at: Date.now(), report: result });
        blocked.set(key, Date.now() + 30000);
        if (cached.size > 24) cached.delete(cached.keys().next().value!);
      }
    } catch (e) {
      if (String(e) === "rate-limit") blocked.set(key, Date.now() + 120000);
      note(String(e));
    } finally {
      active.delete(key);
      wait(false);
    }
  };
  useEffect(() => {
    note("");
  }, [key]);
  const list = series(data?.report.sales ?? [], days);
  return (
    <div className="space-y-2">
      <div className="flex flex-wrap gap-1">
        {id === "total-revenue" && (
          <select className={style} value={selected} disabled={busy} aria-label="Provider" onChange={(e) => pick(e.target.value)}>
            {scope.map((p) => (
              <option key={p}>{p}</option>
            ))}
          </select>
        )}
        {scope.includes(source) &&
          [1, 7, 30].map((n) => (
            <button key={n} className={style + " aria-pressed:bg-fill-3"} aria-pressed={days === n} onClick={() => range(n)}>
              {n}d
            </button>
          ))}
        <button className={style + " ms-auto"} disabled={busy} onClick={() => void read()}>
          {busy ? "…" : t("Aktualisieren")}
        </button>
      </div>
      {inputLabels[source] && <p className="truncate">{parameter || inputLabels[source]}</p>}
      {source === "air-quality" && <p>{place?.name ?? t("Wetter")}</p>}
      <p role="status" className="text-caption text-label-2">
        {error === "no-key" ? t("Widgets") + " · " + names[source] : reportMessage(error)} {data ? new Date(data.at).toLocaleString() : ""}
      </p>
      {data?.report.value && (
        <>
          <strong className="block text-xl tabular-nums">{data.report.value}</strong>
          <p>{data.report.detail}</p>
        </>
      )}
      {data?.report.sales && (
        <>
          {list.length === 0 && <p>{t("Keine Ergebnisse")}</p>}
          {list.map(({ currency, values, total }) => {
            const max = Math.max(1, ...values.map((v) => Math.abs(Number(v))));
            return (
              <div key={currency}>
                <strong className="text-lg tabular-nums">{money(total, currency, source)}</strong>
                {id.endsWith("-chart") && (
                  <div className="relative flex h-16 items-center gap-1" aria-label={currency}>
                    <span className="absolute top-1/2 w-full border-t border-label-3" />
                    {values.map((v, i) => (
                      <div key={i} title={money(v, currency, source)} className="relative h-full flex-1">
                        <span
                          className="absolute w-full rounded-sm"
                          style={{
                            [v < 0n ? "top" : "bottom"]: "50%",
                            height: (Math.abs(Number(v)) * 48) / max + "%",
                            background: v < 0n ? "var(--color-red)" : "var(--color-link)",
                          }}
                        />
                      </div>
                    ))}
                  </div>
                )}
              </div>
            );
          })}
          <p className="text-caption text-label-2">
            UTC · {source} · {days}d
          </p>
        </>
      )}
      {!data && !error && !busy && (
        <span className="text-caption text-label-2">{source === "air-quality" ? "CAMS · Open-Meteo" : names[source] + " · " + t("Nur lesen")}</span>
      )}
    </div>
  );
}
