import { useEffect, useState } from "react";
import { keccak256, parseEther, toHex, type Address, type Hex } from "viem";
import { api, type Plan, type Session } from "../api";
import { D, write } from "../chain";
import { day, FLAG, tl } from "../fmt";
import { Badge, Card, Mock, Stat, TxButton } from "../ui";
import registryAbi from "../abi/OuroborosRegistry.json";
import ledgerAbi from "../abi/OuroborosLedger.json";

type Op = {
  firms: { address: Address; label?: string; eligible: boolean; maxGapDays: number; firm: { active: boolean; riskTier: number; flag: number } }[];
  disputes: { id: Hex; debtor: Address; creditor: Address; remaining: string; dueDate: number }[];
  overdue: { id: Hex; debtor: Address; remaining: string; dueDate: number }[];
  counts: { obligations: number; active: number };
};

/** Tüm OSB borç grafiği: firmalar çember üzerinde, oklar borçludan alacaklıya, kalınlık tutarla. */
function Graph({ g, hot }: { g: NonNullable<Plan["graph"]>; hot: Set<string> }) {
  const n = g.nodes.length, R = 210, cx = 300, cy = 250;
  const pos = new Map(g.nodes.map((v, i) => [v.address.toLowerCase(), [cx + R * Math.cos((2 * Math.PI * i) / n - Math.PI / 2), cy + R * Math.sin((2 * Math.PI * i) / n - Math.PI / 2)] as const]));
  const max = Math.max(1, ...g.edges.map((e) => Number(BigInt(e.remaining) / 10n ** 18n)));
  return (
    <svg viewBox="0 0 600 500" className="graph" role="img" aria-label="OSB borç grafiği">
      <defs>
        <marker id="g-arrow" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="5" markerHeight="5" orient="auto-start-reverse"><path d="M0 0L10 5L0 10z" className="ring-head" /></marker>
        <marker id="g-arrow-hot" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="5" markerHeight="5" orient="auto-start-reverse"><path d="M0 0L10 5L0 10z" className="hot-head" /></marker>
      </defs>
      {g.edges.map((e) => {
        const [x1, y1] = pos.get(e.from.toLowerCase())!, [x2, y2] = pos.get(e.to.toLowerCase())!;
        const dx = x2 - x1, dy = y2 - y1, L = Math.hypot(dx, dy), k = 30 / L;
        const w = 1 + (5 * Number(BigInt(e.remaining) / 10n ** 18n)) / max;
        const h = hot.has(e.id);
        return <line key={e.id} x1={x1 + dx * k - dy * 0.03} y1={y1 + dy * k + dx * 0.03} x2={x2 - dx * k - dy * 0.03} y2={y2 - dy * k + dx * 0.03} strokeWidth={w} className={h ? "g-edge hot" : e.financed ? "g-edge fin" : "g-edge"} markerEnd={h ? "url(#g-arrow-hot)" : "url(#g-arrow)"} />;
      })}
      {g.nodes.map((v) => {
        const [x, y] = pos.get(v.address.toLowerCase())!;
        return (
          <g key={v.address}>
            <circle cx={x} cy={y} r="27" className={v.eligible ? "ring-node" : "ring-node off"} />
            <text x={x} y={y - 1} textAnchor="middle" className="ring-label">{v.label.split(" ")[0]!.slice(0, 8)}</text>
            <text x={x} y={y + 11} textAnchor="middle" className="ring-label sub">{(v.label.split(" ")[1] ?? "").slice(0, 8)}</text>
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
  const [f, setF] = useState({ addr: "", vkn: "", tier: "2" });
  const [inv, setInv] = useState({ ettn: "", debtor: "", creditor: "", amount: "", days: "30" });
  const load = async () => {
    try {
      const [o, p] = await Promise.all([api<Op>("/api/operator", session), api<Plan>("/api/plan?view=operator", session)]);
      setOp(o);
      setPlan(p);
    } catch (e) {
      setErr((e as Error).message);
    }
  };
  useEffect(() => void load(), []);

  if (err) return <Card title="Operatör konsolu"><p>{err === "operatör değil" ? "Bu ekran yalnızca konsorsiyum operatörü (fatura oracle'ı / yönetici) içindir." : err}</p></Card>;
  if (!op || !plan) return <div className="loading">Konsorsiyum görünümü yükleniyor…</div>;
  const hot = new Set(plan.cycles.flatMap((c) => c.ids));
  const st = plan.stats;
  const name = (a: string) => op.firms.find((x) => x.address.toLowerCase() === a.toLowerCase())?.label ?? a.slice(0, 10);
  return (
    <div className="grid">
      <div className="stats">
        <Stat label="Firmalar" value={String(op.firms.length)} sub={`${op.counts.active} açık fatura`} />
        <Stat label="Brüt açık borç" value={tl(st.grossBefore)} />
        <Stat label="Mahsupla kapanabilecek" value={tl(st.netted)} sub={`${plan.cycles.length} döngü · %${((Number(st.netted) / Math.max(1, Number(st.grossBefore))) * 100).toFixed(1)}`} tone="good" />
        <Stat label="Nakit ihtiyacı alt sınırı" value={tl(st.lowerBound)} sub="Σ pozitif net pozisyon" />
      </div>

      <Card title="OSB borç grafiği" hint="Turuncu oklar motorun bulduğu döngülere giren faturalar; kesikli oklar finanse edilmiş faturalar (mahsup dışı). Bu görünüm yalnızca konsorsiyumdadır.">
        {plan.graph && <Graph g={plan.graph} hot={hot} />}
        <div className="row">
          <TxButton
            label={`Tüm döngüleri mahsup et (${plan.cycles.length})`}
            run={async () => {
              const out = [];
              for (const c of plan.cycles) out.push(await write("l1", D.l1.OuroborosLedger, ledgerAbi, "settleCycle", [c.ids, BigInt(c.amount)]));
              return out;
            }}
            onDone={load}
          />
        </div>
        {plan.cycles.map((c, i) => <div key={i} className="hint">#{i + 1} {tl(c.amount)} · {[...c.firms, c.firms[0]].join(" → ")}</div>)}
      </Card>

      <Card title="Firma onboarding (KYB onayı)" hint="Tek işlemde: kayıt + TxAllowList'e ekleme + 1 ORB işlem kredisi (NativeMinter). Zincire yalnızca VKN özeti yazılır.">
        <div className="form">
          <label>Firma adresi <input value={f.addr} onChange={(e) => setF({ ...f, addr: e.target.value })} placeholder="0x…" /></label>
          <label>VKN <input value={f.vkn} onChange={(e) => setF({ ...f, vkn: e.target.value })} /></label>
          <label>Risk sınıfı (0–5) <input value={f.tier} onChange={(e) => setF({ ...f, tier: e.target.value })} size={2} /></label>
          <TxButton label="Onayla ve hesabı aç" run={() => write("l1", D.l1.OuroborosRegistry, registryAbi, "onboard", [f.addr as Address, keccak256(toHex(`VKN-${f.vkn}`)), Number(f.tier)])} onDone={load} />
        </div>
      </Card>

      <Card title="e-Fatura kaydı" hint="Üründe GİB entegratörü KABUL yanıtıyla imzalar; demoda operatör anahtarı.">
        <p><Mock>GİB entegrasyonu simüle</Mock></p>
        <div className="form">
          <label>ETTN <input value={inv.ettn} onChange={(e) => setInv({ ...inv, ettn: e.target.value })} /></label>
          <label>Borçlu <input value={inv.debtor} onChange={(e) => setInv({ ...inv, debtor: e.target.value })} placeholder="0x…" /></label>
          <label>Alacaklı <input value={inv.creditor} onChange={(e) => setInv({ ...inv, creditor: e.target.value })} placeholder="0x…" /></label>
          <label>Tutar (TL) <input value={inv.amount} onChange={(e) => setInv({ ...inv, amount: e.target.value })} /></label>
          <label>Vade (gün) <input value={inv.days} onChange={(e) => setInv({ ...inv, days: e.target.value })} /></label>
          <TxButton
            label="Kaydet"
            run={() => write("l1", D.l1.OuroborosLedger, ledgerAbi, "attestInvoice", [keccak256(toHex(inv.ettn.trim().toUpperCase())), inv.debtor as Address, inv.creditor as Address, parseEther(inv.amount), BigInt(Math.floor(Date.now() / 1000) + Number(inv.days) * 86400)])}
            onDone={load}
          />
        </div>
      </Card>

      <Card title="Firmalar">
        <table>
          <thead><tr><th>Firma</th><th>Sınıf</th><th>Mahsup</th><th>Bayrak</th><th></th></tr></thead>
          <tbody>
            {op.firms.map((x) => (
              <tr key={x.address}>
                <td>{x.label ?? x.address.slice(0, 10)}</td>
                <td>{x.firm.riskTier}</td>
                <td>{x.eligible ? <Badge tone="good">açık</Badge> : <Badge>kapalı</Badge>}{x.firm.active ? "" : <Badge tone="bad">pasif</Badge>}</td>
                <td>{x.firm.flag ? <Badge tone="bad">{FLAG[x.firm.flag]}</Badge> : "—"}</td>
                <td className="actions">
                  {x.firm.flag === 0 && <TxButton label="Konkordato bayrağı" kind="danger" run={() => write("l1", D.l1.OuroborosRegistry, registryAbi, "setFlag", [x.address, 2])} onDone={load} />}
                  {x.firm.flag !== 0 && <TxButton label="Bayrağı kaldır" kind="ghost" run={() => write("l1", D.l1.OuroborosRegistry, registryAbi, "clearFlag", [x.address])} onDone={load} />}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </Card>

      <Card title="Uyuşmazlıklar ve vadesi geçenler">
        {op.disputes.length + op.overdue.length === 0 && <p className="hint">Açık uyuşmazlık veya tolerans süresini aşmış borç yok.</p>}
        {op.disputes.map((o) => (
          <div key={o.id} className="row">
            <Badge tone="warn">İtiraz</Badge> {name(o.debtor)} → {name(o.creditor)} · {tl(o.remaining)}
            <TxButton label="Fatura geçerli" kind="ghost" run={() => write("l1", D.l1.OuroborosLedger, ledgerAbi, "resolveDispute", [o.id, false])} onDone={load} />
            <TxButton label="Fatura geçersiz (iptal)" kind="danger" run={() => write("l1", D.l1.OuroborosLedger, ledgerAbi, "resolveDispute", [o.id, true])} onDone={load} />
          </div>
        ))}
        {op.overdue.map((o) => (
          <div key={o.id} className="row">
            <Badge tone="bad">Vadesi geçti</Badge> {name(o.debtor)} · {tl(o.remaining)} · {day(o.dueDate)}
            <TxButton label="Temerrüt işle" kind="danger" run={() => write("l1", D.l1.OuroborosLedger, ledgerAbi, "markDefault", [o.id])} onDone={load} />
          </div>
        ))}
      </Card>
    </div>
  );
}
