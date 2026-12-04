import type { Obligation, Plan, Snapshot } from "./api";
import { FRESH } from "./fmt";

const sum = (xs: Obligation[]) => xs.reduce((a, o) => a + BigInt(o.remaining), 0n);

/** Ekranların ortak türetilmiş verisi: pozisyon, yapılacaklar, fırsatlar. */
export function derive(s: Snapshot, plan: Plan | null) {
  const me = s.me.toLowerCase();
  const isDebt = (o: Obligation) => o.debtor.toLowerCase() === me;
  const open = s.obligations.filter((o) => o.status === 2 || o.status === 3).sort((a, b) => a.dueDate - b.dueDate);
  const receivables = open.filter((o) => !isDebt(o));
  const payables = open.filter(isDebt);
  const due30 = payables.filter((o) => o.dueDate < s.now + 30 * 86400);
  const toAccept = s.obligations.filter((o) => o.status === 1 && isDebt(o));
  const stale = s.obligations.filter((o) => o.status === 2 && !isDebt(o) && s.now - o.confirmedAt > FRESH);
  const disputed = open.filter((o) => o.status === 3);
  const financeable = receivables.filter((o) => o.status === 2 && !o.financed && o.dueDate > s.now && (o.debtorTier ?? 0) > 0);
  const autoPay = BigInt(s.autoPayAllowance) > 10n ** 30n;
  const myCycles = plan?.cycles ?? [];
  return {
    me, isDebt, open, receivables, payables, due30, toAccept, stale, disputed, financeable, autoPay,
    recvSum: sum(receivables), paySum: sum(payables), due30Sum: sum(due30), financeableSum: sum(financeable),
    nettable: myCycles.reduce((a, c) => a + BigInt(c.amount), 0n),
    cycles: myCycles.length,
    potential: plan?.potential ?? null,
    /** Faturalar ekranında kullanıcıdan aksiyon bekleyen kayıt sayısı. */
    invoiceActions: toAccept.length + stale.length,
  };
}
export type Derived = ReturnType<typeof derive>;
