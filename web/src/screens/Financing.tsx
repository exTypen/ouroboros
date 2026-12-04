// Early payment. First question: "How much can I turn into cash today, and what does it cost?" Total advance and pool
// liquidity on top; in-flight requests (status tracking) next; the primary column in the offers table is "you get now".
import { useEffect, useState } from "react";
import { toHex } from "viem";
import type { Snapshot } from "../api";
import { D, pubC, write } from "../chain";
import type { Derived } from "../derive";
import { day, daysTo, FSTATUS, pct, rel, usdc, plural } from "../fmt";
import { Clock, Info, Landmark, Zap } from "lucide-react";
import { Amount, Badge, Card, Empty, Metric, PageHead, TxButton } from "../ui";
import gatewayAbi from "../abi/OuroborosGateway.json";
import poolAbi from "../abi/OuroborosPool.json";

type Terms = { advanceBps: number; maxTenorDays: number; apr: number[]; idle: bigint };

const STEPS = ["Request sent from L1", "Pool decision (C-Chain)", "Advance in your balance", "Closed at maturity"];
const stepOf = (st: number) => (st === 1 ? 1 : st === 2 ? 3 : st === 3 ? 4 : 0);

export default function Financing({ s, d, refresh }: { s: Snapshot; d: Derived; refresh: () => void }) {
  const [t, setT] = useState<Terms | null>(null);
  useEffect(() => {
    const load = async () => {
      const r = (await pubC.readContract({ address: D.c.OuroborosPool, abi: poolAbi, functionName: "risk" })) as readonly [number, number, number, bigint, bigint];
      const apr = await Promise.all([1, 2, 3, 4, 5].map((i) => pubC.readContract({ address: D.c.OuroborosPool, abi: poolAbi, functionName: "aprBps", args: [BigInt(i)] })));
      const idle = (await pubC.readContract({ address: D.c.OuroborosPool, abi: poolAbi, functionName: "idle" })) as bigint;
      setT({ advanceBps: Number(r[0]), maxTenorDays: Number(r[2]), apr: [0, ...apr.map(Number)], idle });
    };
    load().catch(() => setT(null));
    const i = setInterval(() => void load().catch(() => {}), 10_000);
    return () => clearInterval(i);
  }, []);

  const mine = s.obligations.filter((o) => !d.isDebt(o));
  const inFlight = mine.filter((o) => s.financing[o.id]).sort((a, b) => (s.financing[a.id]!.status === 1 ? -1 : 0) - (s.financing[b.id]!.status === 1 ? -1 : 0));
  const offers = d.financeable.map((o) => {
    const face = BigInt(o.remaining);
    const tier = o.debtorTier ?? 0;
    const days = daysTo(o.dueDate, s.now);
    const apr = t?.apr[tier] ?? 0;
    const adv = t ? (face * BigInt(t.advanceBps)) / 10_000n : 0n;
    const fee = t ? (face * BigInt(apr) * BigInt(days) + 10_000n * 365n - 1n) / (10_000n * 365n) : 0n;
    const why = !t ? "loading terms" : apr === 0 ? "buyer's risk tier isn't financed" : days > t.maxTenorDays ? `due in over ${t.maxTenorDays} days` : adv > t.idle ? "not enough liquidity in pool" : null;
    return { o, face, tier, days, apr, adv, fee, rest: face - adv - fee, why };
  }).sort((a, b) => (a.why ? 1 : 0) - (b.why ? 1 : 0) || Number(b.adv - a.adv));
  const available = offers.filter((x) => !x.why);
  const totalAdv = available.reduce((a, x) => a + x.adv, 0n);

  return (
    <div className="page">
      <PageHead title="Early payment" sub="Turn receivables into cash before maturity. Advances come from a licensed financier pool on C-Chain; Ouroboros doesn't lend." />

      <div className="cols-3">
        <div className="card"><Metric icon={<Zap size={16} />} label="Advance available now" sub={`${plural(available.length, "eligible receivable")} · ${t ? t.advanceBps / 100 : 90}% of face value`}><Amount v={totalAdv} /></Metric></div>
        <div className="card"><Metric icon={<Landmark size={16} />} label="Idle pool liquidity" sub="largest advance available in one request">{t ? <Amount v={t.idle} /> : "—"}</Metric></div>
        <div className="card"><Metric icon={<Clock size={16} />} label="In flight / active financing" sub={`${inFlight.filter((o) => s.financing[o.id]!.status === 2).length} advances awaiting maturity`}>{inFlight.filter((o) => s.financing[o.id]!.status <= 2).length}</Metric></div>
      </div>

      {inFlight.length > 0 && (
        <Card title="My financing requests" sub="ICM and ICTT status refreshes every few seconds" flush>
          <table>
            <tbody>
              {inFlight.map((o) => {
                const f = s.financing[o.id]!;
                const k = stepOf(f.status);
                return (
                  <tr key={o.id}>
                    <td style={{ width: "34%" }}>
                      <div className="cell-main">{o.counterpartyLabel ?? o.counterparty.slice(0, 10)} · <Amount v={o.amount} /></div>
                      <div className="cell-sub">due {day(o.dueDate)} · commitment <span className="mono">{f.commitment.slice(0, 12)}…</span></div>
                    </td>
                    <td>
                      {f.status <= 3 ? (
                        <div className="stepper" style={{ marginTop: 0 }}>{STEPS.map((x, i) => <div key={x} className={i < k ? "done" : i === k ? "now" : ""}>{i === 3 && f.status === 2 ? "Awaiting maturity" : x}</div>)}</div>
                      ) : <Badge tone="bad">{FSTATUS[f.status]}</Badge>}
                    </td>
                    <td className="r" style={{ width: 170 }}>
                      {f.status >= 2 && f.status <= 3 ? <><div className="cell-main pos"><Amount v={f.advance} sign="+" /></div><div className="cell-sub">discount fee {usdc(f.fee)}</div></> : <span className="hint">{FSTATUS[f.status]}</span>}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </Card>
      )}

      <Card title="Offers" sub={`Your active, confirmed, unfinanced receivables due in ≤ ${t?.maxTenorDays ?? 120} days. Pricing follows your buyer's risk tier.`} flush
        foot="A requested invoice leaves netting and can't be financed twice. At maturity the buyer pays; the pool takes advance + discount fee and the rest returns to you.">
        {offers.length === 0 ? <Empty title="No receivables eligible for early payment">New commercial invoices appear here once the buyer accepts them.</Empty> : (
          <table>
            <thead><tr><th>Buyer</th><th>Due date</th><th className="r">Invoice</th><th className="r">You get now</th><th className="r">Cost</th><th className="r">Left at maturity</th><th /></tr></thead>
            <tbody>
              {offers.map((x) => (
                <tr key={x.o.id} className={x.why ? "dim" : ""}>
                  <td><div className="cell-main">{x.o.counterpartyLabel ?? x.o.counterparty.slice(0, 10)}</div><div className="cell-sub">risk tier {x.tier} · {pct(x.apr / 100, 0)} APR</div></td>
                  <td><div>{day(x.o.dueDate)}</div><div className="cell-sub">{rel(x.o.dueDate, s.now)}</div></td>
                  <td className="r"><Amount v={x.face} /></td>
                  <td className="r"><b className="pos" style={{ fontSize: 15.5 }}><Amount v={x.adv} /></b></td>
                  <td className="r"><Amount v={x.fee} /><div className="cell-sub">{pct((Number(x.fee) / Math.max(1, Number(x.face))) * 100, 2)} of invoice</div></td>
                  <td className="r muted"><Amount v={x.rest} /></td>
                  <td className="act">
                    {x.why ? <span className="hint">{x.why}</span> : (
                      <TxButton size="sm" label="Get advance" onDone={refresh}
                        run={() => write("l1", D.l1.OuroborosGateway, gatewayAbi, "requestFinancing", [x.o.id, toHex(crypto.getRandomValues(new Uint8Array(32)))])} />
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </Card>

      <details className="disclose card" style={{ padding: "16px 22px" }}>
        <summary><Info size={16} />How it works, and what does the pool see?</summary>
        <ol style={{ margin: "10px 0 0", paddingLeft: 18, lineHeight: 1.65 }}>
          <li>The request travels from Ouroboros L1 to C-Chain as an <b>ICM</b> message. The pool sees only a salted commitment hash, the amount, the due date and the buyer's risk tier; company names and the invoice stay on L1.</li>
          <li>The pool decides automatically by rule (due date, liquidity, utilization cap). If approved, the advance reaches your balance in seconds over the <b>ICTT</b> bridge; if rejected, the invoice returns to you.</li>
          <li>At maturity the buyer pays or the debt closes through netting: the pool takes advance + discount fee and the rest is paid to you. If the buyer defaults, the loss is the pool's.</li>
        </ol>
      </details>
    </div>
  );
}
