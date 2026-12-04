// Network admin console. The operator works from an exception queue: disputes, overdue items, companies outside netting
// on top. Then network state (metrics + debt graph), registration actions and the company table. Risky actions
// (concordat/seizure flags) sit in the row menu, behind confirmed buttons.
import { useEffect, useMemo, useState } from "react";
import { keccak256, toHex, type Address, type Hex } from "viem";
import { api, type Plan, type Session } from "../api";
import { D, write } from "../chain";
import { day, FLAG, parseUsdc, pct, usdc, plural } from "../fmt";
import { FileText, RefreshCw, Scale } from "lucide-react";
import { Amount, Badge, Card, Empty, Menu, Metric, Mock, PageHead, TxButton } from "../ui";
import registryAbi from "../abi/OuroborosRegistry.json";
import ledgerAbi from "../abi/OuroborosLedger.json";

type Op = {
  firms: { address: Address; label?: string; eligible: boolean; maxGapDays: number; firm: { active: boolean; riskTier: number; flag: number } }[];
  disputes: { id: Hex; debtor: Address; creditor: Address; remaining: string; dueDate: number }[];
  overdue: { id: Hex; debtor: Address; remaining: string; dueDate: number }[];
  counts: { obligations: number; active: number };
};

/** The network's full debt graph: companies on a circle, arrows from debtor to creditor, thickness by amount. Clicking a
 *  company keeps only its payable/receivable arrows; hovering an arrow shows the amount. */
function Graph({ g, hot, sel, onSel, name }: { g: NonNullable<Plan["graph"]>; hot: Set<string>; sel: string | null; onSel: (a: string | null) => void; name: (a: string) => string }) {
  const n = g.nodes.length, R = 205, cx = 300, cy = 245;
  const pos = new Map(g.nodes.map((v, i) => [v.address.toLowerCase(), [cx + R * Math.cos((2 * Math.PI * i) / n - Math.PI / 2), cy + R * Math.sin((2 * Math.PI * i) / n - Math.PI / 2)] as const]));
  const max = Math.max(1, ...g.edges.map((e) => Number(e.remaining)));
  const touches = (e: { from: string; to: string }) => !sel || e.from.toLowerCase() === sel || e.to.toLowerCase() === sel;
  const linked = new Set(sel ? g.edges.filter(touches).flatMap((e) => [e.from.toLowerCase(), e.to.toLowerCase()]) : []);
  return (
    <svg viewBox="0 0 600 490" className="graph" role="img" aria-label="Debt graph" onClick={() => onSel(null)}>
      <defs>
        <marker id="g-arrow" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="5" markerHeight="5" orient="auto-start-reverse"><path d="M0 0L10 5L0 10z" className="ring-head" /></marker>
        <marker id="g-arrow-hot" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="5" markerHeight="5" orient="auto-start-reverse"><path d="M0 0L10 5L0 10z" className="hot-head" /></marker>
        <marker id="g-arrow-in" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="5" markerHeight="5" orient="auto-start-reverse"><path d="M0 0L10 5L0 10z" fill="var(--good)" /></marker>
        <marker id="g-arrow-out" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="5" markerHeight="5" orient="auto-start-reverse"><path d="M0 0L10 5L0 10z" fill="var(--bad)" /></marker>
      </defs>
      {g.edges.map((e) => {
        const a = pos.get(e.from.toLowerCase()), b = pos.get(e.to.toLowerCase());
        if (!a || !b) return null;
        const [x1, y1] = a, [x2, y2] = b;
        const dx = x2 - x1, dy = y2 - y1, L = Math.hypot(dx, dy), k = 31 / L;
        const w = 1.2 + (5 * Number(e.remaining)) / max;
        const on = touches(e);
        // With a selection: the company's payables red, receivables green; otherwise cycle/financing colors.
        const cls = sel ? (on ? (e.from.toLowerCase() === sel ? "g-edge out" : "g-edge in") : "g-edge dim") : hot.has(e.id) ? "g-edge hot" : e.financed ? "g-edge fin" : "g-edge";
        const mk = sel ? (on ? (e.from.toLowerCase() === sel ? "url(#g-arrow-out)" : "url(#g-arrow-in)") : "url(#g-arrow)") : hot.has(e.id) ? "url(#g-arrow-hot)" : "url(#g-arrow)";
        const p = [x1 + dx * k - dy * 0.03, y1 + dy * k + dx * 0.03, x2 - dx * k - dy * 0.03, y2 - dy * k + dx * 0.03] as const;
        return (
          <g key={e.id} className="g-edge-g">
            <line x1={p[0]} y1={p[1]} x2={p[2]} y2={p[3]} strokeWidth={w} className={cls} markerEnd={mk} />
            <line x1={p[0]} y1={p[1]} x2={p[2]} y2={p[3]} className="g-hit"><title>{`${name(e.from)} → ${name(e.to)} · ${usdc(e.remaining)}${e.financed ? " · financed" : ""}`}</title></line>
            {sel && on && (() => {
              // keep the label near the counterparty so labels don't pile up around the selected company
              const t = e.from.toLowerCase() === sel ? 0.66 : 0.34;
              return <text x={p[0] + (p[2] - p[0]) * t} y={p[1] + (p[3] - p[1]) * t - 5} textAnchor="middle" className="g-amt">{usdc(e.remaining)}</text>;
            })()}
          </g>
        );
      })}
      {g.nodes.map((v) => {
        const [x, y] = pos.get(v.address.toLowerCase())!;
        const a = v.address.toLowerCase();
        const state = !sel ? "" : a === sel ? " sel" : linked.has(a) ? "" : " dim";
        return (
          <g key={v.address} className={`g-node${state}`} onClick={(ev) => (ev.stopPropagation(), onSel(a === sel ? null : a))}>
            <circle cx={x} cy={y} r="29" className={v.eligible ? "ring-node" : "ring-node off"} />
            <text x={x} y={y - 1} textAnchor="middle" className="ring-label">{v.label.split(" ")[0]!.slice(0, 9)}</text>
            <text x={x} y={y + 11} textAnchor="middle" className="ring-label sub">{(v.label.split(" ")[1] ?? "").slice(0, 9)}</text>
          </g>
        );
      })}
    </svg>
  );
}

export default function Operator({ session }: { session: Session }) {
  const [op, setOp] = useState<Op | null>(null);
  const [plan, setPlan] = useState<Plan | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [form, setForm] = useState<"kyb" | "invoice" | null>(null);
  const [sel, setSel] = useState<string | null>(null);
  const [f, setF] = useState({ addr: "", vkn: "", tier: "2" });
  const [inv, setInv] = useState({ ettn: "", debtor: "", creditor: "", amount: "", days: "30" });
  const load = async () => {
    try {
      const [o, p] = await Promise.all([api<Op>("/api/operator", session), api<Plan>("/api/plan?view=operator", session)]);
      setOp(o);
      setPlan(p);
      setErr(null);
    } catch (e) {
      setErr((e as Error).message);
    }
  };
  useEffect(() => {
    void load();
    const t = setInterval(load, 15_000);
    return () => clearInterval(t);
  }, []);

  // Open payables/receivables per company (from the operator graph)
  const exposure = useMemo(() => {
    const m = new Map<string, { pay: bigint; recv: bigint }>();
    for (const e of plan?.graph?.edges ?? []) {
      const a = m.get(e.from.toLowerCase()) ?? { pay: 0n, recv: 0n }; a.pay += BigInt(e.remaining); m.set(e.from.toLowerCase(), a);
      const b = m.get(e.to.toLowerCase()) ?? { pay: 0n, recv: 0n }; b.recv += BigInt(e.remaining); m.set(e.to.toLowerCase(), b);
    }
    return m;
  }, [plan]);

  if (err) return <div className="page"><Card title="Network admin"><p className="muted">{err === "not an operator" ? "This section is only for network operators (invoice recording and administration)." : err}</p></Card></div>;
  if (!op || !plan) return <div className="loading">Loading network view…</div>;
  const hot = new Set(plan.cycles.flatMap((c) => c.ids));
  const st = plan.stats;
  const name = (a: string) => op.firms.find((x) => x.address.toLowerCase() === a.toLowerCase())?.label ?? `${a.slice(0, 6)}…${a.slice(-4)}`;
  const outOfNetting = op.firms.filter((x) => x.firm.active && !x.eligible);
  const queue = op.disputes.length + op.overdue.length;

  return (
    <div className="page">
      <PageHead title="Network admin" sub="The full debt graph, KYB and invoice recording, dispute and default handling. Visible to network operators only."
        actions={<>
          <button className="ghost" onClick={() => setForm(form === "kyb" ? null : "kyb")}>Add company (KYB)</button>
          <button className="ghost" onClick={() => setForm(form === "invoice" ? null : "invoice")}>Record e-invoice</button>
          {plan.cycles.length > 0 && (
            <TxButton label={`Net all cycles (${plan.cycles.length})`} onDone={load}
              run={async () => { const out = []; for (const c of plan.cycles) out.push(await write("l1", D.l1.OuroborosLedger, ledgerAbi, "settleCycle", [c.ids, BigInt(c.amount)])); return out; }} />
          )}
        </>} />

      {form === "kyb" && (
        <Card title="Company onboarding (KYB approval)" sub="One transaction: registration + TxAllowList entry + 1 ORB gas credit (NativeMinter). Only the tax ID hash goes on chain." tone="tint" aside={<Mock>KYB: operator approval</Mock>}>
          <div className="cols" style={{ gridTemplateColumns: "2fr 1fr 1fr" }}>
            <label className="field">Company wallet address<input value={f.addr} onChange={(e) => setF({ ...f, addr: e.target.value })} placeholder="0x…" /></label>
            <label className="field">Tax ID (VKN)<input value={f.vkn} onChange={(e) => setF({ ...f, vkn: e.target.value })} inputMode="numeric" /></label>
            <label className="field">Risk tier (1 best – 5)
              <select value={f.tier} onChange={(e) => setF({ ...f, tier: e.target.value })}>{[1, 2, 3, 4, 5].map((t) => <option key={t}>{t}</option>)}</select>
            </label>
          </div>
          <div className="row" style={{ marginTop: 12 }}>
            <TxButton label="Approve and open account" disabled={!/^0x[0-9a-fA-F]{40}$/.test(f.addr) || !f.vkn}
              run={() => write("l1", D.l1.OuroborosRegistry, registryAbi, "onboard", [f.addr as Address, keccak256(toHex(`VKN-${f.vkn}`)), Number(f.tier)])} onDone={() => (setForm(null), load())} />
          </div>
        </Card>
      )}
      {form === "invoice" && (
        <Card title="e-invoice record" sub="In production the GİB integrator signs on the buyer's ACCEPT response; in the demo, the operator key." tone="tint" aside={<Mock>GİB integration simulated</Mock>}>
          <div className="cols" style={{ gridTemplateColumns: "1.4fr 1fr 1fr 1fr .7fr" }}>
            <label className="field">ETTN<input value={inv.ettn} onChange={(e) => setInv({ ...inv, ettn: e.target.value })} /></label>
            <label className="field">Debtor<select value={inv.debtor} onChange={(e) => setInv({ ...inv, debtor: e.target.value })}><option value="">Select</option>{op.firms.map((x) => <option key={x.address} value={x.address}>{name(x.address)}</option>)}</select></label>
            <label className="field">Creditor<select value={inv.creditor} onChange={(e) => setInv({ ...inv, creditor: e.target.value })}><option value="">Select</option>{op.firms.map((x) => <option key={x.address} value={x.address}>{name(x.address)}</option>)}</select></label>
            <label className="field">Amount ({D.c.stableSymbol})<input value={inv.amount} onChange={(e) => setInv({ ...inv, amount: e.target.value })} inputMode="decimal" /></label>
            <label className="field">Due in (days)<input value={inv.days} onChange={(e) => setInv({ ...inv, days: e.target.value })} inputMode="numeric" /></label>
          </div>
          <div className="row" style={{ marginTop: 12 }}>
            <TxButton label="Record" disabled={!inv.ettn || !inv.debtor || !inv.creditor || inv.debtor === inv.creditor || !inv.amount}
              run={() => write("l1", D.l1.OuroborosLedger, ledgerAbi, "attestInvoice", [keccak256(toHex(inv.ettn.trim().toUpperCase())), inv.debtor as Address, inv.creditor as Address, parseUsdc(inv.amount), BigInt(Math.floor(Date.now() / 1000) + Number(inv.days) * 86400)])}
              onDone={() => (setForm(null), load())} />
          </div>
        </Card>
      )}

      {/* 1) Exception queue */}
      <Card title={queue ? `Exception queue · ${queue}` : "Exception queue"} tone={queue ? "alert" : undefined} flush>
        {queue === 0 ? <Empty title="No open disputes or default candidates ✓">Disputed invoices and debts past the grace period show up here.</Empty> : (
          <table>
            <tbody>
              {op.disputes.map((o) => (
                <tr key={o.id}>
                  <td><Badge tone="warn">Dispute</Badge></td>
                  <td><div className="cell-main">{name(o.debtor)} → {name(o.creditor)}</div><div className="cell-sub">due {day(o.dueDate)}</div></td>
                  <td className="r"><Amount v={o.remaining} /></td>
                  <td className="act">
                    <TxButton size="sm" kind="ghost" label="Invoice valid" run={() => write("l1", D.l1.OuroborosLedger, ledgerAbi, "resolveDispute", [o.id, false])} onDone={load} />
                    <TxButton size="sm" kind="danger" label="Invalid, cancel" run={() => write("l1", D.l1.OuroborosLedger, ledgerAbi, "resolveDispute", [o.id, true])} onDone={load} />
                  </td>
                </tr>
              ))}
              {op.overdue.map((o) => (
                <tr key={o.id}>
                  <td><Badge tone="bad">Overdue</Badge></td>
                  <td><div className="cell-main">{name(o.debtor)}</div><div className="cell-sub">due {day(o.dueDate)} · grace period over</div></td>
                  <td className="r"><Amount v={o.remaining} /></td>
                  <td className="act"><TxButton size="sm" kind="danger" label="Mark default" run={() => write("l1", D.l1.OuroborosLedger, ledgerAbi, "markDefault", [o.id])} onDone={load} /></td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
        {outOfNetting.length > 0 && <div className="card-foot">{outOfNetting.length} companies outside netting: {outOfNetting.map((x) => name(x.address)).join(", ")}. Their cycles open once they join.</div>}
      </Card>

      {/* 2) Network state */}
      <div className="cols-3">
        <div className="card"><Metric icon={<FileText size={16} />} label="Gross open debt" sub={`${plural(op.counts.active, "open invoice")} · ${op.firms.length} companies`}><Amount v={st.grossBefore} /></Metric></div>
        <div className="card"><Metric icon={<RefreshCw size={16} />} label="Closable by netting" sub={`${plan.cycles.length} cycles · ${pct((Number(st.netted) / Math.max(1, Number(st.grossBefore))) * 100)} of gross`}><Amount v={st.netted} /></Metric></div>
        <div className="card"><Metric icon={<Scale size={16} />} label="Cash need lower bound" sub="Σ positive net positions: no netting can go below this"><Amount v={st.lowerBound} /></Metric></div>
      </div>

      <div className="cols-main">
        <Card title="Debt graph" sub={sel ? <>Selected: <b>{name(sel)}</b> · red payables, green receivables. Click empty space to clear.</> : "Arrows run debtor to creditor, thickness by amount. Click a company; hover an arrow for the amount."}
          aside={sel ? <button className="ghost sm" onClick={() => setSel(null)}>Clear selection</button> : undefined}>
          {plan.graph && <Graph g={plan.graph} hot={hot} sel={sel} onSel={setSel} name={name} />}
          <div className="legend">
            <span><i style={{ background: "var(--ink)" }} />In a netting cycle</span>
            <span><i style={{ background: "var(--warn)" }} />Financed (outside netting)</span>
            <span><i style={{ background: "#fff", border: "1.5px dashed #c9c6bd" }} />Company outside netting</span>
          </div>
        </Card>
        <Card title="Cycles found by the engine" flush>
          {plan.cycles.length === 0 ? <Empty title="No cycles">They appear here once companies opt into netting and invoices stay confirmed.</Empty> : (
            <table>
              <tbody>
                {plan.cycles.map((c, i) => (
                  <tr key={i}>
                    <td><div className="cell-main">#{i + 1} · {c.firms.length} companies</div><div className="cell-sub">{[...c.firms, c.firms[0]].join(" → ")}</div></td>
                    <td className="r"><b><Amount v={c.amount} /></b><div className="cell-sub">×{c.firms.length} invoices</div></td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </Card>
      </div>

      {/* Who owes whom */}
      {plan.graph && (() => {
        const rows = plan.graph.edges
          .filter((e) => !sel || e.from.toLowerCase() === sel || e.to.toLowerCase() === sel)
          .sort((a, b) => Number(BigInt(b.remaining) - BigInt(a.remaining)));
        const total = rows.reduce((a, e) => a + BigInt(e.remaining), 0n);
        const out = sel ? rows.filter((e) => e.from.toLowerCase() === sel).reduce((a, e) => a + BigInt(e.remaining), 0n) : 0n;
        return (
          <Card flush title={sel ? `${name(sel)} · payables and receivables` : "Who owes whom"}
            sub={sel ? `${plural(rows.length, "open invoice")} · receivable ${usdc(total - out)} · payable ${usdc(out)}` : `${plural(rows.length, "open invoice")} · total ${usdc(total)} · click a company to filter`}
            aside={sel ? <button className="ghost sm" onClick={() => setSel(null)}>Show all</button> : undefined}>
            <table>
              <thead><tr><th>Debtor</th><th /><th>Creditor</th><th>Status</th><th className="r">Remaining</th></tr></thead>
              <tbody>
                {rows.map((e) => {
                  const mineOut = sel && e.from.toLowerCase() === sel;
                  return (
                    <tr key={e.id}>
                      <td><button className="link-btn" onClick={() => setSel(e.from.toLowerCase())}>{name(e.from)}</button></td>
                      <td className="muted" style={{ width: 28 }}>→</td>
                      <td><button className="link-btn" onClick={() => setSel(e.to.toLowerCase())}>{name(e.to)}</button></td>
                      <td>{hot.has(e.id) ? <Badge>in netting cycle</Badge> : e.financed ? <Badge tone="warn">financed</Badge> : e.status === 3 ? <Badge tone="bad">disputed</Badge> : <span className="muted">open</span>}</td>
                      <td className={`r ${sel ? (mineOut ? "neg" : "pos") : ""}`}><b><Amount v={e.remaining} sign={sel ? (mineOut ? "−" : "+") : undefined} /></b></td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </Card>
        );
      })()}

      {/* 3) Companies */}
      <Card title="Companies" flush>
        <table>
          <thead><tr><th>Company</th><th>Risk tier</th><th>Netting</th><th className="r">Open receivables</th><th className="r">Open payables</th><th>Flag</th><th /></tr></thead>
          <tbody>
            {op.firms.map((x) => {
              const e = exposure.get(x.address.toLowerCase()) ?? { pay: 0n, recv: 0n };
              return (
                <tr key={x.address}>
                  <td><div className="cell-main">{name(x.address)}</div><div className="cell-sub mono">{x.address.slice(0, 8)}…{x.address.slice(-4)}</div></td>
                  <td>{x.firm.riskTier || "—"}</td>
                  <td>{!x.firm.active ? <Badge tone="bad">inactive</Badge> : x.eligible ? <Badge tone="good">opted in · ≤ {x.maxGapDays} d</Badge> : <Badge>opted out</Badge>}</td>
                  <td className="r pos">{usdc(e.recv)}</td>
                  <td className="r">{usdc(e.pay)}</td>
                  <td>{x.firm.flag ? <Badge tone="bad">{FLAG[x.firm.flag]}</Badge> : <span className="muted">—</span>}</td>
                  <td className="act">
                    <Menu>
                      {x.firm.flag === 0 ? (
                        <>
                          <TxButton size="sm" kind="danger" label="Flag concordat" run={() => write("l1", D.l1.OuroborosRegistry, registryAbi, "setFlag", [x.address, 2])} onDone={load} />
                          <TxButton size="sm" kind="danger" label="Flag seizure" run={() => write("l1", D.l1.OuroborosRegistry, registryAbi, "setFlag", [x.address, 3])} onDone={load} />
                        </>
                      ) : (
                        <TxButton size="sm" kind="ghost" label="Clear flag" run={() => write("l1", D.l1.OuroborosRegistry, registryAbi, "clearFlag", [x.address])} onDone={load} />
                      )}
                      <span className="hint" style={{ padding: "4px 6px" }}>Flagged companies are removed from netting and financing.</span>
                    </Menu>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </Card>
    </div>
  );
}
