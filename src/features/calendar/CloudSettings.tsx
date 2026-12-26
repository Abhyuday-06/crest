import { useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { t } from "../../i18n";
import { accounts, snapshots, deliver, pending, forgetPending } from "./cloud";
import { providers, type Connection, type Provider } from "./cloudModel";
import { isNative, noWinApis } from "../../platform/native";

const field = "min-w-0 rounded-lg bg-fill-2 px-3 py-2 text-footnote text-label disabled:opacity-40";
function Account({ provider }: { provider: Provider }) {
  const config = accounts.use()[provider];
  const snapshot = snapshots.use()[provider];
  const [client, id] = useState(""),
    [key, secret] = useState(""),
    [write, allow] = useState(false),
    [busy, wait] = useState(false),
    [error, report] = useState("");
  async function connect() {
    wait(true);
    report("");
    try {
      if (config) {
        await invoke("cloud_disconnect", { provider });
        accounts.set((s) => ({ ...s, [provider]: undefined }));
        snapshots.set((s) => ({ ...s, [provider]: undefined }));
      } else {
        const result = await invoke<Connection>("cloud_connect", { provider, client: client.trim(), write, desktopKey: key.trim() });
        accounts.set((s) => ({ ...s, [provider]: { ...result, selected: result.choices[0].id } }));
      }
    } catch (e) {
      report(String(e));
    } finally {
      wait(false);
      secret("");
    }
  }
  return (
    <div className="flex flex-wrap items-center gap-2 p-3 text-footnote">
      <strong>{provider === "google" ? "Google Calendar" : "Outlook"}</strong>
      {config ? (
        <select
          className={field}
          aria-label={t("Kalender")}
          value={config.selected}
          onChange={(e) => accounts.set((s) => ({ ...s, [provider]: { ...config, selected: e.target.value } }))}
        >
          {config.choices.map((c) => (
            <option key={c.id} value={c.id}>
              {c.name} · {c.write ? t("Schreibzugriff") : t("Nur lesen")}
            </option>
          ))}
        </select>
      ) : (
        <>
          <input
            className={field + " flex-1"}
            placeholder="Client ID"
            aria-label="Client ID"
            autoComplete="off"
            value={client}
            onChange={(e) => id(e.target.value)}
          />
          {provider === "google" && (
            <input
              type="password"
              autoComplete="off"
              className={field + " flex-1"}
              placeholder="Desktop client secret"
              aria-label="Desktop client secret"
              value={key}
              onChange={(e) => secret(e.target.value)}
            />
          )}
          <label>
            <input type="checkbox" checked={write} onChange={(e) => allow(e.target.checked)} /> {t("Schreibzugriff")}
          </label>
        </>
      )}
      <button disabled={busy || (!config && !client.trim())} className={field} onClick={connect}>
        {busy ? "…" : config ? t("Trennen") : t("Verbinden")}
      </button>
      <span role="status">
        {error || snapshot?.error} {snapshot?.at ? new Date(snapshot.at).toLocaleString() : ""}
      </span>
    </div>
  );
}
export function CloudSettings() {
  const queue = pending.use();
  if (!isNative || noWinApis) return null;
  return (
    <>
      {providers.map((p) => (
        <Account key={p} provider={p} />
      ))}
      {queue.map((item) => (
        <div key={item.event.id} role="status" className="flex flex-wrap gap-2 p-3 text-footnote">
          <span>
            {t("Nicht synchronisiert")} · {item.name} · {item.event.title} · {item.error}
          </span>
          <button className={field} onClick={() => void deliver(item)}>
            {t("Erneut versuchen")}
          </button>
          <button className={field} onClick={() => forgetPending(item.event.id)}>
            {t("Löschen")}
          </button>
        </div>
      ))}
    </>
  );
}
