import { parseUnits } from "viem";
import { D } from "./chain";

const toNum = (units: string | bigint) => Number(BigInt(units)) / 10 ** D.c.stableDecimals;
/** Sembolsüz tutar ("1.234,50"). */
export const num = (units: string | bigint, digits = 2) =>
  toNum(units).toLocaleString("tr-TR", { minimumFractionDigits: digits, maximumFractionDigits: digits });
/** Stabil coin tutarı (C-Chain'de USDC, L1'de köprülenmiş USDC.d; ondalık deployments.json'dan). */
export const usdc = (units: string | bigint, digits = 2) => `${num(units, digits)} ${D.c.stableSymbol}`;
export const parseUsdc = (s: string) => parseUnits(s.trim().replace(",", "."), D.c.stableDecimals);
export const day = (ts: number) => new Date(ts * 1000).toLocaleDateString("tr-TR", { day: "numeric", month: "short", year: "numeric" });
/** Vadeye göre göreli süre: "bugün", "12 gün sonra", "3 gün gecikti". */
export const rel = (ts: number, now: number) => {
  const d = Math.round((ts - now) / 86400);
  return d === 0 ? "bugün" : d > 0 ? `${d} gün sonra` : `${-d} gün gecikti`;
};
export const daysTo = (ts: number, now: number) => Math.ceil((ts - now) / 86400);
export const pct = (x: number, digits = 1) => `%${x.toLocaleString("tr-TR", { minimumFractionDigits: digits, maximumFractionDigits: digits })}`;
export const short = (a: string) => `${a.slice(0, 6)}…${a.slice(-4)}`;
export const STATUS = ["—", "Onay bekliyor", "Açık", "İtirazlı", "Kapandı", "Temerrüt", "İptal"] as const;
export const FSTATUS = ["—", "Havuz kararı bekleniyor", "Avans ödendi", "Geri ödendi", "Temerrüt", "Havuz reddetti", "İptal (iade)"] as const;
export const FLAG = ["Yok", "Temerrüt", "Konkordato", "Haciz"] as const;
export const FRESH = 7 * 86400;
