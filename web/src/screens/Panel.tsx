// Overview (weftrun Overview pattern). Left: the single most valuable insight and action right now ("Priority").
// Right: items needing attention. Below: liquidity metrics, then cash flow; settings at the bottom.
import { useState, type ReactNode } from "react";
import { erc20Abi, maxUint256 } from "viem";
import { AlertTriangle, ArrowRight, CalendarClock, CheckCircle2, FileText, RefreshCw, Scale, Sparkles, Wallet, Zap } from "lucide-react";
import type { Page } from "../App";
import type { Plan, Snapshot } from "../api";
import { D, write } from "../chain";
import type { Derived } from "../derive";
import { day, FLAG, parseUsdc, rel, usdc, plural } from "../fmt";
import { Amount, Badge, Card, Empty, Meter, Metric, Mock, PageHead, TxButton } from "../ui";
import remoteAbi from "../abi/ERC20TokenRemote.json";
import registryAbi from "../abi/OuroborosRegistry.json";
import homeAbi from "../abi/ERC20TokenHome.json";

const ZERO = "0x0000000000000000000000000000000000000000";
const joinNetting = () => write("l1", D.l1.OuroborosRegistry, registryAbi, "setNettingPolicy", [true, 30]);
const enableAutoPay = () => write("l1", D.l1.ERC20TokenRemote, remoteAbi, "approve", [D.l1.OuroborosLedger, maxUint256]);

export default function Panel({ s, d, refresh, go }: { s: Snapshot; d: Derived; plan: Plan | null; refresh: () => void; go: (p: Page) => void }) {
  const [topUp, setTopUp] = useState(false);
  const [amt, setAmt] = useState("1");
  const [gap, setGap] = useState(String(s.firm.maxMaturityGapDays || 30));

  if (!s.firm.active)
    return (
      <div className="page">
        <PageHead title="Your account isn't open yet" sub="This address doesn't belong to a company registered on Ouroboros." />
        <Card title="Account opening steps">
          <div className="tasks">
            <Task n="1" title="Send your address to the operator" sub={<code>{s.me}</code>} action={<button className="ghost sm" onClick={() => navigator.clipboard.writeText(s.me)}>Copy</button>} />
            <Task n="2" title="KYB approval" sub="The operator verifies your company; your account opens with 1 ORB of transaction credit." />
            <Task n="3" title="Top up and join netting" sub="Shown on this screen once your account is open." />
          </div>
        </Card>
      </div>
    );

  const balance = BigInt(s.balance);
  const short = d.due30Sum > balance ? d.due30Sum - balance : 0n;
  const net = d.recvSum - d.paySum;

  // --- "Priority": a single message, by priority
  let insight: { title: string; body: string; cta: ReactNode };
  if (short > 0n)
    insight = { title: `You're ${usdc(short)} short in the next 30 days`, body: `${d.due30.length} payables due total ${usdc(d.due30Sum)}; your balance is ${usdc(balance)}. Top up, or reduce the debt through netting.`, cta: <button className="pill" onClick={() => setTopUp(true)}>Top up <ArrowRight size={15} /></button> };
  else if (!s.firm.nettingOptIn && d.potential && d.potential.cycles > 0)
    insight = { title: `${usdc(d.potential.amount)} of your debt could close without cash`, body: `${d.potential.cycles} closed debt chains are waiting for you to join netting. Your net position doesn't change; an equal amount of your receivables closes too.`, cta: <TxButton kind="pill" label="Join netting" run={joinNetting} onDone={refresh} /> };
  else if (d.cycles > 0)
    insight = { title: `${usdc(d.nettable)} of debt ready to close without cash`, body: `Across ${d.cycles} cycles your payables and receivables drop by the same amount; no money moves.`, cta: <button className="pill" onClick={() => go("netting")}>View cycles <ArrowRight size={15} /></button> };
  else if (d.financeable.length > 0)
    insight = { title: `You can turn ${usdc(d.financeableSum)} of receivables into cash today`, body: `${plural(d.financeable.length, "invoice")} can be advanced from the financier pool before maturity; ~90% of the amount lands in your balance in seconds.`, cta: <button className="pill" onClick={() => go("early-payment")}>View offers <ArrowRight size={15} /></button> };
  else
    insight = { title: net >= 0n ? `You're a net creditor of ${usdc(net)}` : `You're a net debtor of ${usdc(-net)}`, body: "No pending netting or early payment opportunities. New invoices will show up here as they arrive.", cta: <button className="pill" onClick={() => go("invoices")}>Invoices <ArrowRight size={15} /></button> };

  // --- Needs attention
  const attn: { icon: ReactNode; tone?: "bad" | "warn"; title: string; sub: string; action?: ReactNode }[] = [];
  if (s.firm.flag) attn.push({ icon: <AlertTriangle size={16} />, tone: "bad", title: `${FLAG[s.firm.flag]} flag`, sub: "Netting and financing are disabled" });
  if (short > 0n) attn.push({ icon: <Wallet size={16} />, tone: "bad", title: "Balance won't cover 30-day payments", sub: `${usdc(short)} short` });
  if (!s.firm.nettingOptIn) attn.push({ icon: <RefreshCw size={16} />, tone: "warn", title: "You haven't joined netting", sub: "Your invoices aren't entering cycles", action: <TxButton size="sm" kind="ghost" label="Join" run={joinNetting} onDone={refresh} /> });
  if (!d.autoPay) attn.push({ icon: <CalendarClock size={16} />, tone: "warn", title: "Auto-pay is off", sub: "You'll need to pay due debts manually", action: <TxButton size="sm" kind="ghost" label="Turn on" run={enableAutoPay} onDone={refresh} /> });
  if (d.toAccept.length) attn.push({ icon: <FileText size={16} />, tone: "warn", title: `${d.toAccept.length} invoice${d.toAccept.length === 1 ? "" : "s"} awaiting your acceptance`, sub: "Accept as payable or reject", action: <button className="ghost sm" onClick={() => go("invoices")}>Open</button> });
  if (d.stale.length) attn.push({ icon: <FileText size={16} />, title: `${d.stale.length} receivable${d.stale.length === 1 ? "" : "s"} need${d.stale.length === 1 ? "s" : ""} confirming`, sub: "Unconfirmed receivables aren't netted", action: <button className="ghost sm" onClick={() => go("invoices")}>Open</button> });
  if (d.disputed.length) attn.push({ icon: <AlertTriangle size={16} />, tone: "bad", title: `${plural(d.disputed.length, "invoice")} disputed`, sub: "Awaiting operator decision" });
  if (balance === 0n) attn.push({ icon: <Wallet size={16} />, title: "Your balance is empty", sub: `Bridge ${D.c.stableSymbol} from C-Chain`, action: <button className="ghost sm" onClick={() => setTopUp(true)}>Top up</button> });

  // --- Cash flow: open items by due date and projected balance (financed receivables count as already collected)
  let running = balance;
  const flow = d.open.slice(0, 10).map((o) => {
    const out = d.isDebt(o);
    const counts = o.status === 2 && !(!out && o.financed);
    if (counts) running += out ? -BigInt(o.remaining) : BigInt(o.remaining);
    return { o, out, after: running, counts };
  });

  return (
    <div className="page">
      <PageHead title="Overview" sub="Your balance, upcoming payables, and what can close without cash."
        actions={<button className="primary" onClick={() => setTopUp((x) => !x)}><Wallet size={15} />Top up</button>} />

      {topUp && (
        <Card title={`Top up with ${D.c.stableSymbol}`} sub={`${D.c.stableSymbol} on C-Chain moves to your Ouroboros L1 balance in seconds over the ICTT bridge. Two signatures: approve and send.`} tone="tint"
          aside={<button className="ghost sm" onClick={() => setTopUp(false)}>Close</button>}>
          <div className="row">
            <div className="input-group" style={{ width: 220 }}>
              <input value={amt} onChange={(e) => setAmt(e.target.value)} inputMode="decimal" aria-label="Amount" />
              <span className="suffix">{D.c.stableSymbol}</span>
            </div>
            <TxButton
              label="Bridge and top up"
              run={async () => {
                const a = parseUsdc(amt);
                const r1 = await write("c", D.c.Stable, erc20Abi, "approve", [D.c.ERC20TokenHome, a]);
                const r2 = await write("c", D.c.ERC20TokenHome, homeAbi, "send", [
                  { destinationBlockchainID: D.l1.blockchainID, destinationTokenTransferrerAddress: D.l1.ERC20TokenRemote, recipient: s.me, primaryFeeTokenAddress: D.c.Stable, primaryFee: 0n, secondaryFee: 0n, requiredGasLimit: 250_000n, multiHopFallback: ZERO },
                  a,
                ]);
                return [r1, r2];
              }}
              onDone={refresh}
            />
            <span className="hint">Your wallet needs <Mock>Fuji test {D.c.stableSymbol}</Mock> and a little test AVAX.</span>
          </div>
        </Card>
      )}

      <div className="cols-main">
        <section className="insight">
          <span className="insight-tag"><Sparkles size={14} />Priority</span>
          <h2>{insight.title}</h2>
          <p>{insight.body}</p>
          <div className="cta">{insight.cta}</div>
        </section>
        <section className="card attn">
          <div className="card-title" style={{ marginBottom: 8 }}>Needs attention</div>
          {attn.length === 0 ? (
            <div className="attn-item"><span className="icon-chip good"><CheckCircle2 size={16} /></span><div><div className="attn-title">Nothing pending</div><div className="attn-sub">Account set up, no invoices awaiting acceptance</div></div></div>
          ) : attn.slice(0, 5).map((a, i) => (
            <div key={i} className="attn-item">
              <span className={`icon-chip ${a.tone ?? ""}`}>{a.icon}</span>
              <div style={{ minWidth: 0 }}><div className="attn-title">{a.title}</div><div className="attn-sub">{a.sub}</div></div>
              <div>{a.action}</div>
            </div>
          ))}
        </section>
      </div>

      <div className="cols-4">
        <div className="card"><Metric icon={<Wallet size={16} />} label="Balance" sub={`${D.c.stableSymbol}.d · Ouroboros L1`}><Amount v={balance} /></Metric></div>
        <div className="card">
          <Metric icon={<CalendarClock size={16} />} label="Due in 30 days" tone={short > 0n ? "bad" : undefined} sub={d.due30.length === 0 ? "no upcoming payables" : `${plural(d.due30.length, "invoice")} · ${short > 0n ? `${usdc(short)} short` : "balance sufficient"}`}>
            <Amount v={d.due30Sum} />
          </Metric>
          <div style={{ padding: "0 22px 20px" }}><Meter value={d.due30Sum} max={balance > d.due30Sum ? balance : d.due30Sum || 1n} tone={short > 0n ? "bad" : undefined} /></div>
        </div>
        <div className="card">
          <Metric icon={<Scale size={16} />} label="Net position" sub={`receivable ${usdc(d.recvSum)} · payable ${usdc(d.paySum)}`}>
            <span className={net >= 0n ? "pos" : "neg"}><Amount v={net >= 0n ? net : -net} sign={net >= 0n ? "+" : "−"} /></span>
          </Metric>
          <div style={{ padding: "0 22px 20px" }}>
            <div className="split"><span style={{ flex: Number(d.recvSum) || 0.0001 }} /><span style={{ flex: Number(d.paySum) || 0.0001 }} /></div>
          </div>
        </div>
        <div className="card">
          <Metric icon={<Zap size={16} />} label="Convertible to cash" sub={d.financeable.length ? `${plural(d.financeable.length, "receivable")} · eligible for early payment` : "no eligible receivables"}><Amount v={d.financeableSum} /></Metric>
        </div>
      </div>

      <Card title="Cash flow" sub="Open items by due date and the projected balance after each one." flush
        aside={<button className="ghost sm" onClick={() => go("invoices")}>All invoices <ArrowRight size={14} /></button>}>
        {flow.length === 0 ? <Empty title="No open invoices" /> : (
          <table>
            <thead><tr><th>Due date</th><th>Counterparty</th><th className="r">In</th><th className="r">Out</th><th className="r">Projected balance</th></tr></thead>
            <tbody>
              {flow.map(({ o, out, after, counts }) => (
                <tr key={o.id} className={counts ? "" : "dim"}>
                  <td><div className="cell-main">{day(o.dueDate)}</div><div className="cell-sub">{rel(o.dueDate, s.now)}</div></td>
                  <td>
                    <div className="cell-main">{o.counterpartyLabel ?? o.counterparty.slice(0, 10)}</div>
                    <div className="cell-sub">{out ? "payable" : "receivable"}{o.financed && !out && " · paid early"}{o.status === 3 && " · disputed"}</div>
                  </td>
                  <td className="r pos">{!out && <Amount v={o.remaining} sign="+" />}</td>
                  <td className="r neg">{out && <Amount v={o.remaining} sign="−" />}</td>
                  <td className={`r ${after < 0n ? "neg" : ""}`}><Amount v={after < 0n ? -after : after} sign={after < 0n ? "−" : undefined} /></td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </Card>

      <div className="cols">
        <Card title="Auto-pay at maturity" sub="The approval can only pay your own matured debt, to the right creditor, for exactly the remaining amount."
          aside={d.autoPay ? <Badge tone="good">on</Badge> : <Badge>off</Badge>}>
          <TxButton size="sm" label={d.autoPay ? "Turn off" : "Turn on"} kind={d.autoPay ? "ghost" : "primary"}
            run={() => write("l1", D.l1.ERC20TokenRemote, remoteAbi, "approve", [D.l1.OuroborosLedger, d.autoPay ? 0n : maxUint256])} onDone={refresh} />
        </Card>
        <Card title="Netting policy" sub="The largest gap you accept between due dates of invoices in the same cycle. The strictest company's tolerance applies to the cycle."
          aside={s.firm.nettingOptIn ? <Badge tone="good">joined · ≤ {s.firm.maxMaturityGapDays} days</Badge> : <Badge>not joined</Badge>}>
          <div className="row">
            <div className="input-group" style={{ width: 140 }}>
              <input value={gap} onChange={(e) => setGap(e.target.value)} inputMode="numeric" aria-label="Due date gap" />
              <span className="suffix">days</span>
            </div>
            <TxButton size="sm" label={s.firm.nettingOptIn ? "Update" : "Join netting"} run={() => write("l1", D.l1.OuroborosRegistry, registryAbi, "setNettingPolicy", [true, Number(gap)])} onDone={refresh} />
            {s.firm.nettingOptIn && <TxButton size="sm" label="Leave netting" kind="ghost" run={() => write("l1", D.l1.OuroborosRegistry, registryAbi, "setNettingPolicy", [false, Number(gap)])} onDone={refresh} />}
          </div>
        </Card>
      </div>
      <div className="hint">Transaction credit {(Number(BigInt(s.gas) / 10n ** 14n) / 10_000).toLocaleString("en-US")} ORB · Ouroboros L1 gas token, loaded by the operator at KYB.</div>
    </div>
  );
}

function Task({ title, sub, action, done, n }: { title: string; sub?: ReactNode; action?: ReactNode; done?: boolean; n?: string }) {
  return (
    <div className={done ? "task done" : "task"}>
      <span className="task-check">{done ? "✓" : n ?? ""}</span>
      <div><div className="task-title">{title}</div>{sub && <div className="task-sub">{sub}</div>}</div>
      <div>{action}</div>
    </div>
  );
}
