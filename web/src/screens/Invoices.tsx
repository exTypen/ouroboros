// Invoices. First what awaits the user's decision (payable acceptance, confirmation), then the ledger sorted by due date.
// One primary action per row; rare and risky actions (dispute, collected off-platform) live in the "⋯" menu.
import { useState } from "react";
import { keccak256, toHex, type Address } from "viem";
import type { Page } from "../App";
import type { Obligation, Snapshot } from "../api";
import { D, write } from "../chain";
import type { Derived } from "../derive";
import { day, FRESH, parseUsdc, rel, STATUS, usdc, plural } from "../fmt";
import { ArrowDownLeft, ArrowRight, ArrowUpRight, Inbox } from "lucide-react";
import { Amount, Badge, Card, Empty, Menu, Metric, PageHead, TxButton } from "../ui";
import ledgerAbi from "../abi/OuroborosLedger.json";
import remoteAbi from "../abi/ERC20TokenRemote.json";

const tone = (o: Obligation) => (o.status === 2 ? (o.financed ? "info" : "good") : o.status === 1 || o.status === 3 ? "warn" : o.status === 5 ? "bad" : "");

export default function Invoices({ s, d, refresh, go }: { s: Snapshot; d: Derived; refresh: () => void; go: (p: Page) => void }) {
  const [side, setSide] = useState<"recv" | "pay">(d.toAccept.length ? "pay" : "recv");
  const [closed, setClosed] = useState(false);
  const [form, setForm] = useState(false);
  const [p, setP] = useState({ ettn: "", debtor: "", amount: "", days: "30" });
  const mineSide = (o: Obligation) => (side === "pay" ? d.isDebt(o) : !d.isDebt(o));
  const all = s.obligations.filter(mineSide).sort((a, b) => a.dueDate - b.dueDate);
  const live = all.filter((o) => o.status <= 3);
  const rows = closed ? all : live;
  const nRecv = s.obligations.filter((o) => !d.isDebt(o) && o.status <= 3).length;
  const nPay = s.obligations.filter((o) => d.isDebt(o) && o.status <= 3).length;

  return (
    <div className="page">
      <PageHead title="Invoices" sub="Your e-invoice records live on Ouroboros L1; no one but the counterparty can see them."
        actions={<button className="ghost" onClick={() => setForm((x) => !x)}>{form ? "Close form" : "Report Basic (TEMEL) invoice"}</button>} />

      <div className="cols-3">
        <div className="card"><Metric icon={<ArrowDownLeft size={16} />} label="Open receivables" sub={`${plural(d.receivables.length, "invoice")}`}><span className="pos"><Amount v={d.recvSum} /></span></Metric></div>
        <div className="card"><Metric icon={<ArrowUpRight size={16} />} label="Open payables" sub={`${plural(d.payables.length, "invoice")} · ${d.due30.length} due in 30 days`}><Amount v={d.paySum} /></Metric></div>
        <div className="card"><Metric icon={<Inbox size={16} />} label="Awaiting your decision" tone={d.invoiceActions ? "warn" : undefined} sub={`${d.toAccept.length} to accept · ${d.stale.length} to confirm`}>{d.invoiceActions}</Metric></div>
      </div>

      {form && (
        <Card title="Report Basic (TEMEL) invoice" sub="Commercial invoices arrive automatically on GİB acceptance. Basic (TEMEL) invoices don't count as debt until the buyer accepts them in the app. Only the ETTN hash goes on-chain." tone="tint">
          <div className="cols" style={{ gridTemplateColumns: "2fr 2fr 1fr 1fr" }}>
            <label className="field">ETTN<input value={p.ettn} onChange={(e) => setP({ ...p, ettn: e.target.value })} placeholder="e-invoice universal ID" /></label>
            <label className="field">Buyer address<input value={p.debtor} onChange={(e) => setP({ ...p, debtor: e.target.value })} placeholder="0x…" /></label>
            <label className="field">Amount ({D.c.stableSymbol})<input value={p.amount} onChange={(e) => setP({ ...p, amount: e.target.value })} inputMode="decimal" /></label>
            <label className="field">Due (days)<input value={p.days} onChange={(e) => setP({ ...p, days: e.target.value })} inputMode="numeric" /></label>
          </div>
          <div className="row" style={{ marginTop: 12 }}>
            <TxButton label="Send for buyer acceptance"
              disabled={!p.ettn || !/^0x[0-9a-fA-F]{40}$/.test(p.debtor) || !p.amount}
              run={() => write("l1", D.l1.OuroborosLedger, ledgerAbi, "proposeObligation", [keccak256(toHex(p.ettn.trim().toUpperCase())), p.debtor as Address, parseUsdc(p.amount), BigInt(s.now + Number(p.days) * 86400)])}
              onDone={() => (setForm(false), refresh())} />
          </div>
        </Card>
      )}

      {d.toAccept.length > 0 && (
        <Card tone="alert" title={`${plural(d.toAccept.length, "invoice")} awaiting your acceptance as payables`} sub="If you accept, they enter your payables and can join netting. Reject any that aren't yours." flush>
          <table>
            <tbody>
              {d.toAccept.map((o) => (
                <tr key={o.id}>
                  <td><div className="cell-main">{o.counterpartyLabel ?? o.counterparty.slice(0, 10)}</div><div className="cell-sub">due {day(o.dueDate)}</div></td>
                  <td className="r"><b><Amount v={o.amount} /></b></td>
                  <td className="act">
                    <TxButton size="sm" label="Reject" kind="danger" run={() => write("l1", D.l1.OuroborosLedger, ledgerAbi, "rejectProposal", [o.id])} onDone={refresh} />
                    <TxButton size="sm" label="Accept" run={() => write("l1", D.l1.OuroborosLedger, ledgerAbi, "acceptObligation", [o.id])} onDone={refresh} />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </Card>
      )}

      <Card flush
        title={
          <div className="seg">
            <button className={side === "recv" ? "on" : ""} onClick={() => setSide("recv")}>Receivables<span className="n">{nRecv}</span></button>
            <button className={side === "pay" ? "on" : ""} onClick={() => setSide("pay")}>Payables<span className="n">{nPay}</span></button>
          </div>
        }
        aside={<label className="row hint" style={{ cursor: "pointer" }}><input type="checkbox" checked={closed} onChange={(e) => setClosed(e.target.checked)} /> Show closed</label>}
        foot={side === "pay" ? "\"Pay now\" lowers your auto-pay approval to that amount; you can turn it back on from Overview." : "Receivables confirmed more than 7 days ago aren't netted: refresh them with \"Still valid\"."}>
        {rows.length === 0 ? <Empty title={side === "recv" ? "No open receivables" : "No open payables"} /> : (
          <table>
            <thead><tr><th>{side === "recv" ? "Debtor" : "Creditor"}</th><th>Due date</th><th>Status</th><th className="r">Amount</th><th className="r">Remaining</th><th /></tr></thead>
            <tbody>
              {rows.map((o) => {
                const stale = o.status === 2 && s.now - o.confirmedAt > FRESH;
                const late = o.status === 2 && o.dueDate < s.now;
                return (
                  <tr key={o.id} className={o.status > 3 ? "dim" : ""}>
                    <td><div className="cell-main">{o.counterpartyLabel ?? o.counterparty.slice(0, 10)}</div>{o.debtorTier && side === "recv" ? <div className="cell-sub">risk tier {o.debtorTier}</div> : null}</td>
                    <td><div>{day(o.dueDate)}</div><div className={`cell-sub ${late ? "neg" : ""}`}>{o.status <= 3 ? rel(o.dueDate, s.now) : ""}</div></td>
                    <td>
                      <Badge tone={tone(o)}>{o.financed && o.status === 2 ? "Paid early" : STATUS[o.status]}</Badge>
                      {BigInt(o.remaining) < BigInt(o.amount) && o.status === 2 && <Badge tone="good">partly netted</Badge>}
                      {stale && <Badge tone="warn">needs confirming</Badge>}
                    </td>
                    <td className="r muted"><Amount v={o.amount} /></td>
                    <td className="r"><b><Amount v={o.remaining} /></b></td>
                    <td className="act">
                      {side === "recv" && stale && <TxButton size="sm" label="Still valid" run={() => write("l1", D.l1.OuroborosLedger, ledgerAbi, "reconfirm", [o.id])} onDone={refresh} />}
                      {side === "recv" && !stale && o.status === 2 && !o.financed && o.dueDate > s.now && (o.debtorTier ?? 0) > 0 && <button className="ghost sm" onClick={() => go("early-payment")}>Get paid early <ArrowRight size={13} /></button>}
                      {side === "pay" && o.status === 2 && (
                        <TxButton size="sm" label="Pay now"
                          run={async () => [
                            await write("l1", D.l1.ERC20TokenRemote, remoteAbi, "approve", [D.l1.OuroborosLedger, BigInt(o.remaining)]),
                            await write("l1", D.l1.OuroborosLedger, ledgerAbi, "payEarly", [o.id, BigInt(o.remaining)]),
                          ]}
                          onDone={refresh}
                          disabled={BigInt(s.balance) < BigInt(o.remaining)}
                          title={BigInt(s.balance) < BigInt(o.remaining) ? `Insufficient balance (${usdc(s.balance)})` : undefined} />
                      )}
                      {(o.status === 2 || (o.status === 3 && o.frozenBy.toLowerCase() === d.me)) && (
                        <Menu>
                          {o.status === 2 && side === "recv" && !stale && <TxButton size="sm" kind="ghost" label="Reconfirm" run={() => write("l1", D.l1.OuroborosLedger, ledgerAbi, "reconfirm", [o.id])} onDone={refresh} />}
                          {o.status === 2 && side === "recv" && !o.financed && <TxButton size="sm" kind="ghost" label="Collected off-platform" run={() => write("l1", D.l1.OuroborosLedger, ledgerAbi, "markPaidOffchain", [o.id, BigInt(o.remaining)])} onDone={refresh} />}
                          {o.status === 2 && <TxButton size="sm" kind="danger" label="Dispute (freeze)" run={() => write("l1", D.l1.OuroborosLedger, ledgerAbi, "freeze", [o.id])} onDone={refresh} />}
                          {o.status === 3 && <TxButton size="sm" kind="ghost" label="Withdraw dispute" run={() => write("l1", D.l1.OuroborosLedger, ledgerAbi, "unfreeze", [o.id])} onDone={refresh} />}
                        </Menu>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        )}
      </Card>
    </div>
  );
}
