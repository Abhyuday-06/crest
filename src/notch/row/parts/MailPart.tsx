import { EnvelopeSimple } from "../../../ui/iconset";
import type { Badge } from "../../../features/gmail/model";
import { measureTabular } from "../measure";

const digits = (b: Badge) => (b.count === null ? "" : b.count > 999 ? "999+" : String(b.count));
export function mailWidth(b: Badge) {
  return b.count === null ? 17 : 21 + measureTabular(digits(b));
}
export function MailPart({ badge: b }: { badge: Badge }) {
  const label = b.count === null ? "Gmail" : b.count + " unread in Gmail";
  const hint = b.stale ? " · Check connection" : b.fresh ? " · New mail" : "";
  return (
    <span
      className="tabular relative flex items-center gap-1 whitespace-nowrap text-footnote font-medium text-label"
      title={label + hint}
      aria-label={label + hint}
    >
      <EnvelopeSimple size={17} weight={b.fresh ? "fill" : "duotone"} className={b.fresh ? "text-link" : "text-label"} />
      {(b.stale || b.fresh) && (
        <span className={"absolute -top-px start-3 size-1.5 rounded-full ring-1 ring-notch " + (b.stale ? "bg-orange" : "bg-link")} />
      )}
      {digits(b)}
    </span>
  );
}
