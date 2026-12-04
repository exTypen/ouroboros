import { CHAIN_RULES, Status, type Cycle, type Edge, type FirmPolicy, type Hex32, type Address } from "./types.js";

/**
 * OuroborosLedger.settleCycle kontrollerinin birebir aynısı. Motor yalnızca bu fonksiyondan geçen
 * döngüleri gönderir; böylece zincirde revert (boşa gaz) olmaz. Hata metinleri kontrat hatalarıyla eşleşir.
 */
export function validateCycle(
  cycle: Pick<Cycle, "ids" | "amount">,
  edges: Map<Hex32, Edge>,
  firms: Map<Address, FirmPolicy>,
  now: number,
): { ok: true } | { ok: false; error: string } {
  const n = cycle.ids.length;
  if (n < CHAIN_RULES.MIN_CYCLE_LENGTH) return { ok: false, error: "CycleTooShort" };
  if (n > CHAIN_RULES.MAX_CYCLE_LENGTH) return { ok: false, error: "CycleTooLong" };
  if (cycle.amount <= 0n) return { ok: false, error: "InvalidAmount" };
  if (new Set(cycle.ids).size !== n) return { ok: false, error: "DuplicateEdge" };

  let minDue = Number.MAX_SAFE_INTEGER;
  let maxDue = 0;
  let minGapDays = Number.MAX_SAFE_INTEGER;
  for (let i = 0; i < n; i++) {
    const e = edges.get(cycle.ids[i]!);
    if (!e) return { ok: false, error: "UnknownEdge" };
    const next = edges.get(cycle.ids[(i + 1) % n]!);
    if (!next) return { ok: false, error: "UnknownEdge" };
    if (e.status !== Status.Active) return { ok: false, error: "WrongStatus" };
    if (e.financed) return { ok: false, error: "IsFinanced" };
    if (now - e.confirmedAt > CHAIN_RULES.FRESHNESS_WINDOW) return { ok: false, error: "Stale" };
    if (cycle.amount > e.remaining) return { ok: false, error: "ExceedsRemaining" };
    if (e.creditor.toLowerCase() !== next.debtor.toLowerCase()) return { ok: false, error: "NotClosed" };
    const f = firms.get(lc(e.debtor));
    if (!f || !f.eligible) return { ok: false, error: "NotEligible" };
    minGapDays = Math.min(minGapDays, f.maxGapDays);
    minDue = Math.min(minDue, e.dueDate);
    maxDue = Math.max(maxDue, e.dueDate);
  }
  if (maxDue - minDue > minGapDays * 86400) return { ok: false, error: "MaturityGapTooLarge" };
  return { ok: true };
}

export const lc = (a: string) => a.toLowerCase() as Address;
