import { useState } from "react";
import { ArrowsClockwise, Check, Cloud, WarningCircle, X } from "../../ui/iconset";
import { t } from "../../i18n";
import { formatTime } from "../../lib/format";
import { todos } from "./store";
import { lastCheck, loginTasks, refreshTasks, syncStatus, toggleList, unlinkTasks, retryNew } from "./sync";
import { writes } from "./syncModel";

const problem: Record<string, string> = {
  permission: "Sign in with your personal Microsoft account to resume sync.",
  account: "Microsoft returned a different account. Sync paused to keep your tasks separate.",
  module: "Run scripts/setup-todo.ps1 once to install the Microsoft Graph module.",
  pending: "Wait for pending edits to sync before turning a list off.",
  uncertain: "Microsoft didn’t confirm a new task. Refresh first. Retry only if the task is missing in Microsoft To Do.",
  "rate-limit": "Microsoft asked Crest to wait. Sync will retry automatically.",
  conflict: "This task also changed in Microsoft To Do. Checking the latest version.",
  request: "Microsoft couldn’t save a change. Check the task and try again.",
  storage: "Local storage is full. Sync paused to protect unsaved changes.",
  "too-large": "This list is too large to sync safely.",
  missing: "A list or task changed in Microsoft To Do. Refresh to check it.",
  offline: "Can’t reach Microsoft. Local changes will wait for the next sync.",
};
export const syncProblem = (error: string) => problem[error] ?? "Sync paused. Refresh to try again.";
export function MicrosoftPanel({ close }: { close: () => void }) {
  const state = todos.use(),
    ms = state.microsoft;
  const { busy, error } = syncStatus.use();
  const checked = Math.max(lastCheck.use(), ms?.last ?? 0);
  const count = writes(state).length;
  const [confirm, ask] = useState("");
  const btn = "pressable rounded-full bg-fill-2 px-3 py-1.5 text-footnote font-medium hover:bg-fill-3 disabled:opacity-50";
  return (
    <section className="flex min-w-0 flex-1 flex-col gap-2 overflow-hidden text-footnote">
      <div className="flex shrink-0 items-center gap-2 rounded-[14px] border border-label/10 bg-fill-1 py-2 ps-3 pe-2">
        <Cloud size={21} weight="duotone" className="shrink-0 text-link" />
        <div className="min-w-0 flex-1">
          <strong className="block truncate text-body font-semibold">Microsoft To Do</strong>
          <div className="truncate tabular text-caption text-label-2" role="status">
            {busy
              ? "Syncing…"
              : error
                ? "Sync paused"
                : !ms
                  ? "Personal account"
                  : count
                    ? `${count} pending`
                    : checked
                      ? `Last sync ${formatTime(checked)}`
                      : "Choose lists to sync"}
          </div>
        </div>
        {ms && (
          <button
            className="pressable flex size-7 shrink-0 items-center justify-center rounded-full bg-fill-2 text-link disabled:opacity-50"
            title={t("Aktualisieren")}
            aria-label={t("Aktualisieren")}
            disabled={busy}
            onClick={() => void refreshTasks()}
          >
            <ArrowsClockwise className={busy ? "motion-safe:animate-spin" : ""} size={15} weight="bold" />
          </button>
        )}
        <button
          className="pressable flex size-7 shrink-0 items-center justify-center rounded-full text-label-2 hover:bg-fill-2"
          aria-label={t("Schließen")}
          onClick={close}
        >
          <X size={14} weight="bold" />
        </button>
      </div>
      <div className="flex min-h-0 flex-1 flex-col gap-2 overflow-y-auto px-1">
        {error && (
          <div role="alert" className="flex gap-2 text-label-2">
            <WarningCircle size={16} className="shrink-0 text-orange" />
            <span>{syncProblem(error)}</span>
          </div>
        )}
        {error === "uncertain" && (
          <button className={btn} disabled={busy} onClick={() => (confirm === "retry" ? retryNew() : ask("retry"))}>
            {confirm === "retry" ? "I checked. Retry creation" : "Retry unsent tasks"}
          </button>
        )}
        {(!ms || error === "permission" || error === "account") && (
          <div className="flex flex-col items-start gap-3 py-1">
            <p className="text-label-2">Sync tasks, stars, due dates and reminders in both directions. Local projects stay on this PC.</p>
            <button disabled={busy} className={btn + " text-link"} onClick={() => void loginTasks()}>
              Sign in with Microsoft
            </button>
            <p className="text-caption text-label-3">Microsoft Graph Command Line Tools will ask for access to read and write your tasks.</p>
          </div>
        )}
        {ms && (
          <>
            <p className="text-caption text-label-2">
              Select lists for two-way sync. Removing a task here deletes it in Microsoft To Do. Turning off a list removes only its synced copy from
              Crest.
            </p>
            <div className="divide-y divide-label/10">
              {ms.choices.map((c) => {
                const on = ms.links.some((l) => l.list === c.id);
                return (
                  <button
                    type="button"
                    key={c.id}
                    role="switch"
                    aria-checked={on}
                    disabled={busy}
                    className="pressable flex min-h-9 w-full items-center gap-2 rounded-lg px-1 text-start hover:bg-fill-1 disabled:opacity-60"
                    onClick={() => {
                      ask("");
                      toggleList(c.id);
                    }}
                  >
                    <span className="min-w-0 flex-1 truncate" title={c.name}>
                      {c.name}
                    </span>
                    <span
                      className={`flex size-[18px] shrink-0 items-center justify-center rounded-full ${on ? "bg-link text-notch" : "border border-label/30"}`}
                    >
                      {on && <Check size={11} weight="bold" />}
                    </span>
                  </button>
                );
              })}
            </div>
            {ms.recovered && <p className="text-caption text-label-2">Conflicting edits are saved in Recovered tasks.</p>}
            {confirm === "disconnect" && (
              <p className="text-caption text-label-2">
                Keep all lists as local projects and stop syncing? Microsoft originals stay in place. Pending edits will remain local. The Graph SDK
                stays signed in.
              </p>
            )}
            <div className="flex items-center gap-2 pb-1">
              <button className={btn} disabled={busy} onClick={() => (confirm === "disconnect" ? unlinkTasks() : ask("disconnect"))}>
                {confirm === "disconnect" ? "Keep local copies and disconnect" : t("Trennen")}
              </button>
              {confirm === "disconnect" && (
                <button className={btn} onClick={() => ask("")}>
                  {t("Abbrechen")}
                </button>
              )}
            </div>
          </>
        )}
      </div>
    </section>
  );
}
