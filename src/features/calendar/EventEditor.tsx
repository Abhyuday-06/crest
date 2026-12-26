import { useState } from "react";
import type { CalendarEvent } from "../../platform/services";
import { t } from "../../i18n";
import { Button } from "../../ui/controls";
import { instants, localStamp } from "./local";
import { accounts, queueEvent } from "./cloud";
import { providers, type Provider } from "./cloudModel";
import { saveEvent } from "./localStore";

export function EventEditor({ initial, close }: { initial: CalendarEvent; close: () => void }) {
  const [title, name] = useState(initial.title),
    [allDay, all] = useState(initial.allDay);
  const [a, from] = useState(localStamp(initial.start)),
    [b, until] = useState(localStamp(initial.end));
  const [later, second] = useState(instants(a)[1] === initial.start);
  const [location, place] = useState(initial.location);
  const connections = accounts.use();
  const [destination, target] = useState<Provider | "">("");
  const choices = providers.flatMap((provider) => {
    const account = connections[provider];
    return account?.choices.filter((c) => c.id === account.selected && c.write).map((c) => ({ provider, name: c.name })) ?? [];
  });
  const date = a.slice(0, 10);
  const tomorrow = new Date(date + "T12:00");
  tomorrow.setDate(tomorrow.getDate() + 1);
  const starts = instants(allDay ? date + "T00:00" : a);
  const ends = instants(allDay ? (b.slice(0, 10) > date ? b.slice(0, 10) : localStamp(+tomorrow).slice(0, 10)) + "T00:00" : b);
  const start = starts[+later] ?? starts[0],
    end = ends[+later] ?? ends[0];
  const valid = !!title.trim() && end > start;
  const field = "min-w-0 rounded-lg bg-fill-2 px-3 py-2 text-label focus-visible:outline-2 focus-visible:outline-link";
  return (
    <form
      className="flex h-full w-full min-w-0 flex-col gap-2 overflow-y-auto p-3 text-footnote text-label"
      onSubmit={(e) => {
        e.preventDefault();
        if (!valid) return;
        const event = { ...initial, title: title.trim(), start, end, allDay, location };
        if (destination) {
          if (!queueEvent(destination, event)) return;
        } else saveEvent(event);
        close();
      }}
    >
      <input
        className={field}
        autoFocus
        required
        maxLength={160}
        aria-label={t("Titel")}
        placeholder={t("Titel")}
        value={title}
        onChange={(e) => name(e.target.value)}
      />
      <div className="flex flex-wrap gap-2">
        <input
          className={field + " basis-48 flex-1"}
          aria-label={t("Beginn")}
          type={allDay ? "date" : "datetime-local"}
          value={allDay ? date : a}
          onChange={(e) => from(e.target.value + (allDay ? "T00:00" : ""))}
        />
        <input
          className={field + " basis-48 flex-1"}
          aria-label={t("Ende")}
          type={allDay ? "date" : "datetime-local"}
          value={allDay ? localStamp(end).slice(0, 10) : b}
          onChange={(e) => until(e.target.value + (allDay ? "T00:00" : ""))}
        />
      </div>
      <label>
        <input type="checkbox" checked={allDay} onChange={(e) => all(e.target.checked)} /> {t("Ganztägig")}
      </label>
      {Math.max(starts.length, ends.length) > 1 && (
        <label>
          <input type="checkbox" checked={later} onChange={(e) => second(e.target.checked)} /> {t("Spätere Zeit nach der Zeitumstellung")}
        </label>
      )}
      <input
        className={field}
        aria-label={t("Ort")}
        placeholder={t("Ort")}
        maxLength={512}
        value={location}
        onChange={(e) => place(e.target.value)}
      />
      {!initial.id && choices.length > 0 && (
        <select aria-label={t("Kalender")} className={field} value={destination} onChange={(e) => target(e.target.value as Provider | "")}>
          <option value="">{t("Lokal auf diesem Gerät")}</option>
          {choices.map((c) => (
            <option key={c.provider} value={c.provider}>
              {c.provider} · {c.name}
            </option>
          ))}
        </select>
      )}
      <p className="text-label-2" aria-live="polite">
        {destination || t("Lokal auf diesem Gerät")} · {Intl.DateTimeFormat().resolvedOptions().timeZone} ·{" "}
        {end > start ? t("{n} Min.", { n: (end - start) / 60000 }) : t("Zeit prüfen")}
      </p>
      <div className="mt-auto flex flex-wrap justify-end gap-2">
        {initial.id && (
          <Button
            onClick={() => {
              saveEvent(initial, true);
              close();
            }}
          >
            {t("Löschen")}
          </Button>
        )}
        <Button onClick={close}>{t("Abbrechen")}</Button>
        <button type="submit" disabled={!valid} className="rounded-full bg-link px-4 py-1 font-semibold text-notch disabled:opacity-40">
          {t("Speichern")}
        </button>
      </div>
    </form>
  );
}
