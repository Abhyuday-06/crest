import type { MessageBody } from "./model";

export interface MailRun {
  text: string;
  url?: string;
  host?: string;
}

/** The native opener validates again. Never navigate the WebView to a sender's URL. */
export function webTarget(value: string) {
  if (value.length > 8192 || /[\s\\\u0000-\u001f\u007f-\u009f\u202a-\u202e\u2066-\u2069]/u.test(value)) return;
  const raw = /^www\./i.test(value) ? "https://" + value : value;
  if (!/^https?:\/\//i.test(raw)) return;
  try {
    const url = new URL(raw);
    if (url.hostname && !url.username && !url.password && url.href.length <= 8192) return url;
  } catch {
    // Malformed addresses remain selectable text.
  }
}

function trimEnd(value: string) {
  // Preserve balanced brackets in paths, such as wiki article names.
  const pairs: Record<string, string> = { ")": "(", "]": "[", "}": "{" };
  const counts: Record<string, number> = {};
  for (const c of value) if ("()[]{}".includes(c)) counts[c] = (counts[c] || 0) + 1;
  let end = value.length;
  while (end > 0) {
    const c = value[end - 1];
    if (pairs[c] && counts[c] > (counts[pairs[c]] || 0)) counts[c]--;
    else if (!".,;:!?…".includes(c)) break;
    end--;
  }
  return value.slice(0, end);
}

/** Gmail HTML contributes labelled spans. Recognize bare URLs only in the gaps. */
export function mailRuns(body: MessageBody): MailRun[] {
  const runs: MailRun[] = [];
  const text = body.text;
  let index = 0,
    count = 0;
  const plain = (part: string) => {
    if (part) runs.push({ text: part });
  };
  const link = (label: string, target: string) => {
    const addr = webTarget(target);
    if (!addr || count >= 256) return plain(label);
    count++;
    // Keep a sender's call-to-action, with the real host alongside it.
    // Long query strings are still visible in the destination tooltip.
    const literal = webTarget(label)?.href === addr.href;
    const caption = literal && label.length > 88 ? addr.host + (addr.pathname === "/" ? "" : addr.pathname.slice(0, 42)) + "…" : label;
    runs.push({ text: caption, url: addr.href, host: literal ? undefined : addr.host });
  };
  const gap = (end: number) => {
    const raw = text.slice(index, end);
    let pos = 0;
    for (const match of raw.matchAll(/\b(?:https?:\/\/|www\.)[^\s<>"'“”‘’]+/giu)) {
      if (count >= 256 || (body.truncated && index + match.index + match[0].length === text.length)) break;
      const label = trimEnd(match[0]);
      plain(raw.slice(pos, match.index));
      link(label, label);
      pos = match.index + label.length;
    }
    plain(raw.slice(pos));
    index = end;
  };
  for (const { start, end, href } of body.links ?? []) {
    if (!Number.isInteger(start) || !Number.isInteger(end) || start < index || end <= start || end > text.length) continue;
    gap(start);
    link(text.slice(start, end), href);
    index = end;
  }
  gap(text.length);
  return runs;
}
