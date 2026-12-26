export const providers: Record<string, string> = {
  shopify: "shopify",
  youtube: "youtube",
  x: "x",
  instagram: "instagram",
  tiktok: "tiktok",
  supabase: "supabase",
  dub: "dub",
  datafast: "datafast",
  polar: "polar",
  stripe: "stripe",
  "lemon-squeezy": "lemon",
  paddle: "paddle",
  "dodo-payments": "dodo",
  "github-inbox": "github-inbox",
  linear: "linear",
  plausible: "plausible",
  "air-quality": "air-quality",
};
export const providerId = (key: string) => providers[key.replace(/-chart$/, "")];
export type Sale = { amount: string; currency: string; at: number };
// Shopify MoneyV2 amounts are decimals in shop currency. Convert once
// before caching. Refuse non-zero excess precision instead of rounding.
export function minorUnits(amount: string, currency: string) {
  const m = /^(-?)(\d+)(?:\.(\d+))?$/.exec(amount);
  if (!m || !/^[A-Z]{3}$/.test(currency)) throw new Error("amount");
  const digits = new Intl.NumberFormat("en", { style: "currency", currency }).resolvedOptions().maximumFractionDigits ?? 2;
  const fraction = m[3] ?? "";
  if (/[1-9]/.test(fraction.slice(digits))) throw new Error("precision");
  return BigInt(m[1] + m[2] + fraction.slice(0, digits).padEnd(digits, "0")).toString();
}

export type Report = { sales?: Sale[]; value?: string; detail?: string };
export function series(rows: Sale[], days: number, now = Date.now()) {
  const zero = new Date(now);
  zero.setUTCHours(0, 0, 0, 0);
  const since = zero.valueOf() - (days - 1) * 86400000;
  const bins = new Map<string, bigint[]>();
  for (const row of rows) {
    const slot = Math.floor((row.at * 1000 - since) / 86400000);
    if (slot < 0 || slot >= days || row.at * 1000 > now) continue;
    const values = bins.get(row.currency) ?? Array<bigint>(days).fill(0n);
    values[slot] += BigInt(row.amount);
    bins.set(row.currency, values);
  }
  return Array.from(bins, ([currency, values]) => ({ currency, values, total: values.reduce((a, b) => a + b, 0n) }));
}
export function money(amount: bigint, code: string, source: string) {
  // Stripe still represents ISK and UGX in hundredths. Lemon lists cents.
  const digits =
    source === "lemon" || (source === "stripe" && ["ISK", "UGX"].includes(code))
      ? 2
      : (new Intl.NumberFormat("en", { style: "currency", currency: code }).resolvedOptions().maximumFractionDigits ?? 2);
  const n = (amount < 0n ? -amount : amount).toString().padStart(digits + 1, "0");
  return code + " " + (amount < 0n ? "−" : "") + (digits ? n.slice(0, -digits) + "." + n.slice(-digits) : n);
}
