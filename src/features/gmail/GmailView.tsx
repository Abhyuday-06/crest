import { useEffect, useMemo, useRef, useState } from "react";
import {
  ArrowSquareOut,
  ArrowsClockwise,
  CaretLeft,
  Check,
  EnvelopeSimple,
  FolderOpen,
  GearSix,
  Plus,
  Trash,
  WarningCircle,
} from "../../ui/iconset";
import { formatTime } from "../../lib/format";
import { locale } from "../../i18n";
import { acknowledge, controlSignIn, mail, manage, markRead, open, openMailLink, readMessage, recentMail, refresh } from "./store";
import { nav } from "../../notch/nav";
import { notchOpen } from "../../notch/useNotchState";
import { mailRuns } from "./links";
import { describe, displaySender, inboxFilter, letters, type Inbox, type Letter, type MailFilter, type MessageBody } from "./model";

type Preview = ReturnType<typeof letters>[number];

const hints: Record<string, string> = {
  link: "Couldn’t open this web link. You can still open the conversation in Gmail.",
  desktop: "Choose the unedited Desktop app JSON from Google Auth Platform.",
  permission: "Check Gmail API access and sign in again.",
  account: "Choose the same Google account to reconnect.",
  disconnected: "Reconnect this account to check mail.",
  "credential-store": "Windows couldn’t save the sign-in. Check Credential Manager.",
  "rate-limit": "Google asked Crest to wait. It will retry automatically.",
  request: "Check your desktop client and Gmail API settings.",
  offline: "Can’t reach Google. Crest will retry when online.",
  cancelled: "Google sign-in wasn’t approved. You can try again.",
  admin: "Your organization restricts access. Ask your Google Workspace administrator.",
  duplicate: "That inbox is already connected. Choose another account to add it.",
  "read-access": "Google didn’t grant read-only mail access. You can still use previews.",
  "modify-access": "Google didn’t grant permission to mark mail as read. Your previous access is unchanged.",
  "no-text": "This message has no readable text. Open it in Gmail to view attachments or images.",
  "too-large": "This message is too large for the dock. Open it in Gmail to see the full message.",
  "external-body": "Gmail stored this message as a separate file. Open it in Gmail to read it.",
  control: "Couldn’t reach the sign-in window. Please try again.",
  timeout: "Sign-in expired. Close the old tab and try again.",
  browser: "Couldn’t open the sign-in window.",
  loopback: "Windows couldn’t start the local sign-in callback.",
};
const hint = (id: string) => hints[id] ?? "Couldn’t refresh Gmail. Try again.";
const button =
  "pressable flex shrink-0 items-center justify-center gap-1.5 rounded-full bg-fill-2 px-3 py-1.5 text-footnote font-medium hover:bg-fill-3 disabled:opacity-50 focus-visible:outline-2 focus-visible:outline-link";
const icon =
  "pressable flex size-7 shrink-0 items-center justify-center rounded-full text-label-2 hover:bg-fill-2 hover:text-label disabled:opacity-50 focus-visible:outline-2 focus-visible:outline-link";
const primary = button + " !bg-link !text-notch";
const colors = ["#75BCFF", "#64DAC1", "#F8B480", "#BCABFF", "#FF96AA"];
const tint = (key: string) => colors[Array.from(key).reduce((v, c) => v + c.charCodeAt(0), 0) % colors.length];
function Setup() {
  const { busy, configured, local } = mail.use();
  const [forget, setForget] = useState(false);
  return (
    <div className="flex min-h-0 flex-1 flex-col items-center justify-center gap-3 overflow-y-auto text-center">
      <div className="grid size-12 shrink-0 place-items-center rounded-2xl border border-white/15 bg-gradient-to-br from-sky-300/25 to-blue-500/10 text-link">
        <EnvelopeSimple size={28} weight="duotone" />
      </div>
      <div>
        <h2 className="text-title font-semibold">All your inboxes in one place</h2>
        <p className="mt-1 text-footnote text-label-2">
          {configured
            ? "See unread counts, senders and subjects. Enable reading separately for each inbox."
            : "The publisher needs to connect this build to Google before you can sign in."}
        </p>
      </div>
      {configured ? (
        <button
          className="pressable flex h-10 shrink-0 items-center gap-3 rounded-full border border-[#747775] bg-white px-4 text-[14px] font-medium text-[#1f1f1f] hover:bg-[#f2f6ff] focus-visible:outline-2 focus-visible:outline-link disabled:opacity-60"
          disabled={!!busy}
          onClick={() => void manage("connect")}
        >
          <svg aria-hidden="true" width="18" height="18" viewBox="0 0 18 18">
            <path
              fill="#4285F4"
              d="M17.64 9.205c0-.639-.057-1.252-.164-1.841H9v3.481h4.844a4.14 4.14 0 0 1-1.796 2.716v2.258h2.909c1.702-1.567 2.683-3.875 2.683-6.614Z"
            />
            <path
              fill="#34A853"
              d="M9 18c2.43 0 4.467-.806 5.957-2.181l-2.909-2.258c-.805.54-1.837.859-3.048.859-2.344 0-4.328-1.583-5.036-3.711H.957v2.332A9 9 0 0 0 9 18Z"
            />
            <path
              fill="#FBBC05"
              d="M3.964 10.709A5.41 5.41 0 0 1 3.682 9c0-.593.102-1.17.282-1.709V4.959H.957a9.004 9.004 0 0 0 0 8.082Z"
            />
            <path
              fill="#EA4335"
              d="M9 3.58c1.321 0 2.508.454 3.44 1.346l2.581-2.581A8.653 8.653 0 0 0 9 0 9 9 0 0 0 .957 4.959l3.007 2.332C4.672 5.163 6.656 3.58 9 3.58Z"
            />
          </svg>
          Sign in with Google
        </button>
      ) : (
        <button
          className={button}
          disabled={!!busy}
          onClick={() => void manage("import")}
          title="Import a Google Desktop client JSON on this PC"
        >
          <FolderOpen size={15} /> Publisher setup
        </button>
      )}
      {local && (
        <button
          className="pressable text-caption text-label-3 hover:text-label"
          disabled={!!busy}
          onClick={() => (forget ? void manage("forget") : setForget(true))}
          onBlur={() => setForget(false)}
        >
          {forget ? "Remove local client?" : "Remove local client"}
        </button>
      )}
    </div>
  );
}

function AutoReadButton({ box }: { box: Inbox }) {
  const busy = mail.use((s) => s.busy);
  return (
    <button
      className={button + (box.autoRead ? " text-link" : "")}
      disabled={!!busy}
      aria-pressed={!!box.autoRead}
      title={box.autoRead ? "Stop marking opened messages as read" : "Mark messages as read in Gmail when they appear in the dock"}
      onClick={() => void (box.modify ? manage(box.autoRead ? "auto-off" : "auto-on", box.key) : manage("connect", box.key, true, true))}
    >
      {box.autoRead ? (
        <>
          <Check size={14} /> Auto-read on
        </>
      ) : (
        "Enable auto-read"
      )}
    </button>
  );
}
function Accounts({ boxes }: { boxes: Inbox[] }) {
  const busy = mail.use((s) => s.busy);
  const [confirm, setConfirm] = useState("");
  const remove = (key: string) => {
    if (confirm !== key) {
      setConfirm(key);
      return;
    }
    setConfirm("");
    void manage("disconnect", key);
  };
  return (
    <div className="flex min-h-0 flex-1 flex-col gap-2 overflow-y-auto">
      <div className="flex shrink-0 flex-wrap items-center gap-2 rounded-2xl border border-label/10 bg-fill-1 px-3 py-2">
        <span className="min-w-0 flex-1">
          <span className="flex items-center gap-1 font-medium">
            <Check weight="bold" size={14} className="text-green" /> Connected inboxes
          </span>
          <span className="block text-caption text-label-2">
            Auto-read marks messages as read in Gmail when you open them here. Google asks for broader mail access.
          </span>
        </span>
        <button className={primary} disabled={!!busy} onClick={() => void manage("connect")}>
          <Plus weight="bold" size={14} />
          Add account
        </button>
      </div>
      {boxes.map((b) => (
        <div className="flex items-center gap-2 px-1 py-1" key={b.key}>
          <span style={{ background: tint(b.key) }} className="size-2 rounded-full" />
          <div className="min-w-0 flex-1">
            <div className="truncate font-medium" title={b.email}>
              {b.email || "Missing account"}
            </div>
            <span className="text-caption text-label-2">
              {b.error ? hint(b.error) : b.checked ? b.unread + " unread · Checked " + formatTime(b.checked) : "Checking inbox…"}
            </span>
          </div>
          {b.error && (
            <button className={button} disabled={!!busy} onClick={() => void manage("connect", b.key)}>
              Reconnect
            </button>
          )}
          {!b.error && !b.reading && (
            <button
              className={button}
              disabled={!!busy}
              onClick={() => void manage("connect", b.key, true)}
              title="Request read-only access to this inbox to show messages in Crest"
            >
              Enable reading
            </button>
          )}
          {!b.error && <AutoReadButton box={b} />}
          <button
            className={confirm === b.key ? button + " text-red" : icon}
            disabled={!!busy}
            aria-label={"Disconnect " + b.email}
            title="Disconnect from Crest"
            onClick={() => remove(b.key)}
            onBlur={() => setConfirm("")}
          >
            {confirm === b.key ? "Disconnect?" : <Trash size={15} />}
          </button>
        </div>
      ))}
      <div className="mt-auto flex shrink-0 flex-wrap items-center gap-2 pt-1">
        <button className={button} onClick={() => void open("revoke")}>
          Google permissions <ArrowSquareOut size={12} />
        </button>
        <span className="text-caption text-label-2">Disconnect removes the local sign-in.</span>
      </div>
    </div>
  );
}

function arrived(at: number) {
  if (!at) return "";
  const d = new Date(at);
  return d.toDateString() === new Date().toDateString()
    ? formatTime(at)
    : d.toLocaleDateString(locale(), { day: "numeric", month: "short" });
}
function InboxList({
  boxes,
  pick,
  selected,
  accounts,
  show,
  hidden,
}: {
  boxes: Inbox[];
  pick: (key: string) => void;
  selected: string;
  accounts: () => void;
  show: (message: Preview) => void;
  hidden: boolean;
}) {
  const busy = mail.use((s) => s.busy);
  const shown = selected ? boxes.filter((b) => b.key === selected) : boxes;
  const messages = letters(shown);
  const errors = shown.filter((b) => b.error);
  const checked = shown.every((b) => b.checked);
  const last = Math.min(...shown.map((b) => b.checked));
  const [choice, choose] = useState<MailFilter | null>(null);
  const fresh = messages.filter((m) => m.fresh);
  const box = selected ? shown[0] : undefined;
  const filter = inboxFilter(box, choice, fresh.length > 0);
  const suspended = mail.use((s) => s.suspended);
  const recent = filter === "recent" && !!box;
  const tag = recent && !suspended ? selected + ":" + box.history : "";
  const [latest, save] = useState<{ tag: string; items: Letter[]; error?: string }>();
  const [attempt, retry] = useState(0);
  useEffect(() => {
    if (!tag) {
      save(undefined);
      return;
    }
    if (hidden || latest?.tag === tag) return;
    let active = true;
    void recentMail(selected).then(
      (items) => {
        if (active) save({ tag, items });
      },
      (e) => {
        if (active) save({ tag, items: [], error: e instanceof Error ? e.message : String(e) });
      },
    );
    return () => {
      active = false;
    };
  }, [selected, tag, hidden, attempt, latest?.tag]);
  const page = tag && latest?.tag === tag ? latest : undefined;
  const rows = recent ? letters([{ ...box, messages: page?.items ?? [], fresh: [] }]) : filter === "new" ? fresh : messages;
  return (
    <>
      <div className={hidden ? "hidden" : "flex min-h-0 flex-1 gap-3"}>
        <nav className="flex w-[31%] shrink-0 flex-col gap-1 overflow-y-auto" aria-label="Mail accounts">
          {[{ key: "", email: "All inboxes", unread: describe(boxes).count, checked: true, error: "" }, ...boxes].map((b) => (
            <button
              key={b.key}
              className="pressable flex min-h-8 shrink-0 items-center gap-2 rounded-[11px] px-2 text-start text-label-2 hover:bg-fill-1 aria-pressed:bg-fill-2 aria-pressed:text-label"
              title={b.email}
              aria-pressed={selected === b.key}
              onClick={() => {
                pick(b.key);
                choose(null);
              }}
            >
              {b.key ? (
                <span className="size-2 shrink-0 rounded-full" style={{ background: tint(b.key) }} />
              ) : (
                <EnvelopeSimple weight="duotone" size={15} className="shrink-0 text-link" />
              )}
              <span className="min-w-0 flex-1 truncate font-medium">{b.email || "Missing account"}</span>
              {b.error ? (
                <WarningCircle size={14} className="shrink-0 text-orange" />
              ) : (
                <span className="tabular text-caption">{b.checked ? (b.unread ?? "…") : "…"}</span>
              )}
            </button>
          ))}
          <button className={button + " mt-auto"} disabled={!!busy} onClick={() => void manage("connect")}>
            <Plus size={13} weight="bold" />
            Add account
          </button>
        </nav>
        <div className="flex min-w-0 flex-1 flex-col">
          <div className="mb-1 flex h-7 shrink-0 items-center gap-2">
            <button
              className="pressable rounded-lg px-1.5 text-label-2 aria-pressed:text-label aria-pressed:font-semibold"
              aria-pressed={filter === "unread"}
              onClick={() => choose("unread")}
            >
              Unread
            </button>
            {box && (
              <button
                className="pressable rounded-lg px-1.5 text-label-2 aria-pressed:text-label aria-pressed:font-semibold"
                aria-pressed={recent}
                onClick={() => choose("recent")}
              >
                Recent
              </button>
            )}
            {!!fresh.length && (
              <>
                <button
                  className="pressable rounded-full bg-fill-2 px-2 py-1 text-caption text-link aria-pressed:bg-link aria-pressed:text-notch"
                  aria-pressed={filter === "new"}
                  onClick={() => choose("new")}
                >
                  {fresh.length} new
                </button>
                <button
                  title="Clear new indicators only"
                  aria-label="Clear new indicators only"
                  className={icon}
                  onClick={() => {
                    acknowledge(selected);
                    choose(null);
                  }}
                >
                  <Check size={14} />
                </button>
              </>
            )}
            <span className="ms-auto truncate text-caption text-label-2">{last ? "Checked " + formatTime(last) : ""}</span>
          </div>
          {!!errors.length && (
            <button className="mb-1 shrink-0 rounded-lg bg-fill-1 px-2 py-1 text-start text-caption text-orange" onClick={accounts}>
              {errors.length} {errors.length === 1 ? "account needs" : "accounts need"} attention · {hint(errors[0].error)}
            </button>
          )}
          <div key={selected + filter} className="min-h-0 flex-1 divide-y divide-label/10 overflow-y-auto">
            {rows.map((m) => (
              <button
                key={m.key + m.id}
                onClick={() => show(m)}
                title={m.sender + " · " + m.email + "\n" + m.subject}
                className="pressable group flex min-h-12 w-full items-center gap-2 rounded-lg px-1.5 py-1.5 text-start hover:bg-fill-1"
              >
                <span
                  aria-hidden
                  className={`size-1.5 shrink-0 rounded-full ${recent && !messages.some((item) => item.id === m.id) ? "invisible" : ""}`}
                  style={{ background: tint(m.key) }}
                />
                <span className="min-w-0 flex-1">
                  <span className="flex items-baseline gap-2">
                    <b dir="auto" className="min-w-0 flex-1 truncate text-body font-semibold">
                      {displaySender(m.sender)}
                    </b>
                    {m.fresh && <span className="text-caption font-medium text-link">New</span>}
                    <time className="tabular shrink-0 text-caption text-label-2">{arrived(m.at)}</time>
                  </span>
                  <span dir="auto" className="block truncate text-footnote text-label-2">
                    {m.subject || "(No subject)"}
                  </span>
                </span>
              </button>
            ))}
            {!rows.length && (
              <div className="flex h-full flex-col items-center justify-center gap-1 text-label-2">
                <EnvelopeSimple size={27} weight="duotone" />
                {recent ? (
                  page?.error ? (
                    <>
                      <span>{hint(page.error)}</span>
                      <button
                        className={button}
                        onClick={() => {
                          save(undefined);
                          retry((n) => n + 1);
                        }}
                      >
                        Try again
                      </button>
                    </>
                  ) : page ? (
                    "Your inbox is empty"
                  ) : (
                    "Loading recent mail…"
                  )
                ) : errors.length ? (
                  "Check your connection"
                ) : checked ? (
                  "You’re all caught up"
                ) : (
                  "Checking inboxes…"
                )}
              </div>
            )}
            {!!rows.length && (
              <div className="py-2 text-center text-caption text-label-2">
                {recent ? "Latest 12 messages in this inbox" : "Latest 12 unread messages per inbox"}
              </div>
            )}
          </div>
        </div>
      </div>
    </>
  );
}

function MessageText({ body }: { body: MessageBody }) {
  const runs = useMemo(() => mailRuns(body), [body]);
  return (
    <div dir="auto" className="select-text whitespace-pre-wrap text-body leading-relaxed [overflow-wrap:anywhere] [unicode-bidi:plaintext]">
      {runs.map(({ text, url, host }, i) =>
        url ? (
          <button
            key={i}
            type="button"
            role="link"
            title={url}
            aria-label={text + " · " + url}
            className="inline cursor-pointer select-text rounded-sm text-start align-baseline whitespace-pre-wrap text-link [overflow-wrap:anywhere] hover:brightness-110 focus-visible:outline-2 focus-visible:outline-link"
            onClick={() => void openMailLink(url)}
          >
            <bdi className="underline decoration-current/50 underline-offset-2">{text}</bdi>
            {host && (
              <bdi dir="ltr" className="ms-1 text-caption text-label-2">
                {host}
              </bdi>
            )}
            <ArrowSquareOut size={12} aria-hidden className="ms-0.5 inline-block align-baseline" />
          </button>
        ) : (
          text
        ),
      )}
    </div>
  );
}

function MessageReader({ message, box }: { message: Preview; box: Inbox }) {
  const { reading, autoRead } = box;
  const { key, id, sender, subject, email } = message;
  const busy = mail.use((s) => s.busy);
  const [attempt, retry] = useState(0);
  const [body, setBody] = useState<MessageBody>();
  const [mark, setMark] = useState<"idle" | "pending" | "done" | "error" | "permission">("idle");
  const panelOpen = notchOpen.use();
  const selected = nav.use((s) => s.tabId === "gmail");
  const article = useRef<HTMLElement>(null);
  const [problem, setProblem] = useState("");
  const previousBusy = useRef(!!busy);
  useEffect(() => {
    // An expired grant can be renewed without changing the saved reading flag.
    if (previousBusy.current && !busy && problem === "read-access" && !mail.get().error) {
      setProblem("");
      retry((n) => n + 1);
    }
    previousBusy.current = !!busy;
  }, [busy, problem]);
  useEffect(() => {
    if (!reading) return;
    let active = true;
    setProblem("");
    setBody(undefined);
    void readMessage(key, id).then(
      (result) => {
        if (active) setBody(result);
      },
      (e) => {
        if (active) setProblem(e instanceof Error ? e.message : String(e));
      },
    );
    return () => {
      active = false;
    };
  }, [key, id, reading, attempt]);
  // Wait for a rendered body, including after consent. No writes from
  // previews, failed downloads, hidden widgets or dismissed readers.
  useEffect(() => {
    if (!panelOpen || !selected || !reading || !autoRead || busy || !body?.unread || mark !== "idle") return;
    const frame = requestAnimationFrame(() => {
      if (!notchOpen.get() || nav.get().tabId !== "gmail" || document.hidden || !article.current?.getClientRects().length) return;
      setMark("pending");
      void markRead(key, id).then(
        () => setMark("done"),
        (error) => setMark(["permission", "modify-access"].includes(String(error)) ? "permission" : "error"),
      );
    });
    return () => cancelAnimationFrame(frame);
  }, [panelOpen, selected, reading, autoRead, busy, body, mark, key, id]);
  const consent = !reading || problem === "read-access";
  return (
    <article
      ref={article}
      aria-label="Message"
      tabIndex={0}
      className="min-h-0 flex-1 overflow-y-auto overscroll-contain rounded-2xl border border-label/10 bg-fill-1 px-4 py-3 focus-visible:outline-2 focus-visible:outline-link motion-safe:animate-[mail-in_150ms_ease-out]"
    >
      <h2 dir="auto" className="select-text text-body font-semibold leading-snug [overflow-wrap:anywhere]">
        {subject || "(No subject)"}
      </h2>
      <div className="my-2 flex items-center gap-2 border-b border-label/10 pb-2">
        <span aria-hidden className="size-2 shrink-0 rounded-full" style={{ background: tint(key) }} />
        <div className="min-w-0 flex-1 select-text text-caption text-label-2">
          <div dir="auto" className="truncate font-medium text-label" title={sender}>
            {sender || "Unknown sender"}
          </div>
          <div className="truncate" title={email}>
            {email}
          </div>
        </div>
        {body && !autoRead && <AutoReadButton box={box} />}
        {mark === "done" && (
          <span role="status" className="flex shrink-0 items-center gap-1 text-caption text-label-2">
            <Check size={13} /> Read in Gmail
          </span>
        )}
        {message.at > 0 && (
          <time className="shrink-0 text-caption text-label-2">
            {new Date(message.at).toLocaleString(locale(), { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" })}
          </time>
        )}
      </div>
      {autoRead && (mark === "error" || mark === "permission") && (
        <div role="alert" className="mb-2 flex items-center gap-2 text-caption text-orange">
          Couldn’t mark as read in Gmail.
          <button
            className={button}
            disabled={!!busy}
            onClick={async () => {
              if (mark === "permission") {
                await manage("connect", key, true, true);
                if (mail.get().error || mail.get().retryKey !== undefined) return;
              }
              setMark("idle");
            }}
          >
            {mark === "permission" ? "Reconnect" : "Retry"}
          </button>
        </div>
      )}
      {consent ? (
        <div className="space-y-2">
          <p className="text-footnote leading-relaxed text-label-2">
            Enable reading to view messages here. Auto-read also marks each opened message as read in Gmail. Google requires broader mail
            access for this.
          </p>
          <div className="flex flex-wrap items-center gap-2">
            <button className={primary} disabled={!!busy} onClick={() => void manage("connect", key, true)}>
              <EnvelopeSimple size={15} /> Enable reading
            </button>
            {!autoRead && <AutoReadButton box={box} />}
          </div>
        </div>
      ) : problem ? (
        <div className="space-y-2">
          <p role="alert" className="text-label-2">
            {problem === "offline"
              ? "Check your connection and try again."
              : (hints[problem] ?? "Couldn’t load this message. It may have moved or been deleted.")}
          </p>
          {!["no-text", "too-large", "external-body"].includes(problem) && (
            <button className={button} onClick={() => retry((n) => n + 1)}>
              Try again
            </button>
          )}
        </div>
      ) : body ? (
        <>
          <MessageText body={body} />
          {body.truncated && <p className="mt-3 text-caption text-label-2">Message shortened. Open in Gmail to continue reading.</p>}
        </>
      ) : (
        <p role="status" className="flex items-center gap-2 text-label-2">
          <ArrowsClockwise size={15} className="motion-safe:animate-spin" /> Loading message…
        </p>
      )}
    </article>
  );
}

export function GmailView() {
  const { busy, error, checking, boxes, signIn, chrome, retryKey, retryReading, retryModify, suspended } = mail.use();
  const [manageView, setManage] = useState(false);
  const [key, pick] = useState("");
  const selected = boxes.some((b) => b.key === key) ? key : "";
  const inbox = boxes.length > 0 && !manageView;
  const [opened, setOpened] = useState<Preview | null>(null);
  const source = opened && boxes.find((b) => b.key === opened.key);
  const message = inbox && source && !suspended ? opened : null;
  const row = useRef<HTMLElement | null>(null);
  const back = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (!source || suspended) setOpened(null);
  }, [source, suspended]);
  useEffect(() => {
    if (!message) {
      row.current?.focus({ preventScroll: true });
      row.current = null;
      return;
    }
    if (signIn) return;
    back.current?.focus({ preventScroll: true });
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.stopImmediatePropagation();
        event.preventDefault();
        setOpened(null);
      }
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [message, signIn]);
  return (
    <div className="flex h-full min-w-0 flex-col gap-2 px-4 py-1 text-footnote text-label">
      {signIn ? (
        <header className="flex shrink-0 flex-wrap items-center gap-1.5 rounded-2xl bg-fill-1 px-2 py-1">
          <span className="min-w-0 flex-1 ps-1 font-medium" role="status">
            {signIn.chrome ? "Finish sign-in in Chrome" : "Finish sign-in in your browser"}
          </span>
          {chrome && (
            <button
              className={primary}
              disabled={signIn.sending}
              onClick={() => void controlSignIn("chrome")}
              title="Start a fresh sign-in in a new Chrome window"
            >
              {signIn.chrome ? "Retry in Chrome" : "Open in Chrome"} <ArrowSquareOut size={12} />
            </button>
          )}
          <button className={button} disabled={signIn.sending} onClick={() => void controlSignIn("cancel")}>
            Cancel
          </button>
        </header>
      ) : message ? (
        <header className="flex shrink-0 items-center gap-2">
          <button ref={back} className={button} aria-label="Back to inbox" onClick={() => setOpened(null)}>
            <CaretLeft size={14} /> Inbox
          </button>
          <b className="min-w-0 flex-1 truncate text-body font-semibold" dir="auto">
            {displaySender(message.sender)}
          </b>
          <button className={button} onClick={() => void open("mail", message.key, message.thread)}>
            Open in Gmail <ArrowSquareOut size={13} />
          </button>
        </header>
      ) : (
        <header className="flex shrink-0 items-center gap-2">
          {manageView && !!boxes.length && (
            <button className={icon} aria-label="Back to inbox" onClick={() => setManage(false)}>
              <CaretLeft size={16} />
            </button>
          )}
          <strong className="min-w-0 flex-1 truncate ps-1 text-body font-semibold">
            {inbox ? "Inbox" : boxes.length ? "Google accounts" : "Gmail"}
          </strong>
          {busy && busy !== "state" && (
            <span role="status" className="truncate text-caption text-label-2">
              Working…
            </span>
          )}
          {inbox && (
            <>
              <button
                className={icon}
                title="Refresh"
                aria-label="Refresh mail"
                disabled={checking || !!busy}
                onClick={() => void refresh(true, selected)}
              >
                <ArrowsClockwise size={16} className={checking ? "motion-safe:animate-spin" : ""} />
              </button>
              <button className={icon} aria-label="Manage accounts" title="Manage accounts" onClick={() => setManage(true)}>
                <GearSix size={17} />
              </button>
            </>
          )}
          <button className={button} onClick={() => void open("mail", selected)}>
            Open Gmail <ArrowSquareOut size={13} />
          </button>
        </header>
      )}
      {error && (
        <div className="flex shrink-0 items-center gap-2 px-1">
          <p role="alert" className="min-w-0 flex-1 text-caption text-orange">
            {hint(error)}
          </p>
          {chrome && retryKey !== undefined && ["timeout", "browser", "cancelled"].includes(error) && (
            <button className={button} onClick={() => void manage("connect-chrome", retryKey, retryReading, retryModify)}>
              Open in Chrome <ArrowSquareOut size={12} />
            </button>
          )}
        </div>
      )}
      {inbox ? (
        <>
          <InboxList
            boxes={boxes}
            pick={pick}
            selected={selected}
            accounts={() => setManage(true)}
            hidden={!!message}
            show={(item) => {
              row.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
              setOpened(item);
            }}
          />
          {message && source && <MessageReader key={message.key + ":" + message.id} message={message} box={source} />}
        </>
      ) : boxes.length ? (
        <Accounts boxes={boxes} />
      ) : (
        <Setup />
      )}
    </div>
  );
}
