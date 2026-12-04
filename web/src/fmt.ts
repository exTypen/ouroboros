import { parseUnits } from "viem";
import { D } from "./chain";

const toNum = (units: string | bigint) => Number(BigInt(units)) / 10 ** D.c.stableDecimals;
/** Amount without symbol ("1,234.50"). */
export const num = (units: string | bigint, digits = 2) =>
  toNum(units).toLocaleString("en-US", { minimumFractionDigits: digits, maximumFractionDigits: digits });
/** Stablecoin amount (USDC on C-Chain, bridged USDC.d on the L1; decimals from deployments.json). */
export const usdc = (units: string | bigint, digits = 2) => `${num(units, digits)} ${D.c.stableSymbol}`;
/** Accepts "1.5" and "1,000.5"; commas are thousands separators. */
/** "1,000.5" → 1000.5; with no dot a comma is the decimal mark ("1,5" → 1.5), so a typo never multiplies the amount. */
export const parseUsdc = (s: string) => { const t = s.trim(); return parseUnits(t.includes(".") ? t.replace(/,/g, "") : t.replace(",", "."), D.c.stableDecimals); };
export const day = (ts: number) => new Date(ts * 1000).toLocaleDateString("en-US", { day: "numeric", month: "short", year: "numeric" });
/** Time relative to the due date: "today", "in 12 days", "3 days overdue". */
export const rel = (ts: number, now: number) => {
  const d = Math.round((ts - now) / 86400);
  return d === 0 ? "today" : d > 0 ? `in ${d} day${d === 1 ? "" : "s"}` : `${-d} day${d === -1 ? "" : "s"} overdue`;
};
export const daysTo = (ts: number, now: number) => Math.ceil((ts - now) / 86400);
export const pct = (x: number, digits = 1) => `${x.toLocaleString("en-US", { minimumFractionDigits: digits, maximumFractionDigits: digits })}%`;
export const short = (a: string) => `${a.slice(0, 6)}…${a.slice(-4)}`;
export const STATUS = ["—", "Awaiting confirmation", "Open", "Disputed", "Closed", "Default", "Cancelled"] as const;
export const FSTATUS = ["—", "Awaiting pool decision", "Advance paid", "Repaid", "Default", "Pool rejected", "Cancelled (refunded)"] as const;
export const FLAG = ["None", "Default", "Concordat", "Seizure"] as const;
export const FRESH = 7 * 86400;
/** "1 invoice", "3 invoices". */
export const plural = (k: number, w: string) => `${k} ${w}${k === 1 ? "" : "s"}`;
