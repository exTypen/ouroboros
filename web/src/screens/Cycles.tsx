// Mahsup. İlk soru: "Ne kadar borcum nakitsiz kapanır ve bunu engelleyen bir şey var mı?" Engel (mahsuba
// katılmamak, teyit bekleyen alacak) en üstte; her döngüde kullanıcının borç/alacağının önce-sonra hali.
import type { Hex } from "viem";
import type { Plan, PlanCycle, Snapshot } from "../api";
import { D, write } from "../chain";
import type { Derived } from "../derive";
import { pct, usdc } from "../fmt";
import { Network, RefreshCw, Scale } from "lucide-react";
import { Amount, Card, Empty, Metric, PageHead, TxButton } from "../ui";
import ledgerAbi from "../abi/OuroborosLedger.json";
import registryAbi from "../abi/OuroborosRegistry.json";

/** Döngüyü halka olarak çizer: firmalar düğüm, oklar borç yönü (borçlu → alacaklı). */
function Ring({ c, me }: { c: PlanCycle; me: string | null }) {
  const n = c.firms.length, R = 78, cx = 120, cy = 100;
  const pt = (i: number) => [cx + R * Math.cos((2 * Math.PI * i) / n - Math.PI / 2), cy + R * Math.sin((2 * Math.PI * i) / n - Math.PI / 2)] as const;
  return (
    <svg viewBox="0 0 240 200" className="ring" role="img" aria-label={`Döngü: ${c.firms.join(" → ")}`}>
      <defs>
        <marker id="ring-arrow" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse">
          <path d="M0 0L10 5L0 10z" className="ring-head" />
        </marker>
      </defs>
      {c.firms.map((_, i) => {
        const [x1, y1] = pt(i), [x2, y2] = pt((i + 1) % n);
        const dx = x2 - x1, dy = y2 - y1, L = Math.hypot(dx, dy), k = 29 / L;
        return <line key={i} x1={x1 + dx * k} y1={y1 + dy * k} x2={x2 - dx * k} y2={y2 - dy * k} className="ring-edge" markerEnd="url(#ring-arrow)" />;
      })}
      {c.firms.map((f, i) => {
        const [x, y] = pt(i);
        return (
          <g key={i}>
            <circle cx={x} cy={y} r="26" className={f === me ? "ring-node me" : "ring-node"} />
            <text x={x} y={y + 3.5} textAnchor="middle" className="ring-label">{f.split(" ")[0]!.slice(0, 8)}</text>
          </g>
        );
      })}
      <text x={cx} y={cy + 4} textAnchor="middle" className="ring-amount">{usdc(c.amount)}</text>
    </svg>
  );
}

export default function Cycles({ s, d, plan, refresh }: { s: Snapshot; d: Derived; plan: Plan | null; refresh: () => void }) {
  if (!plan) return <div className="loading">Mahsup motoru çalışıyor…</div>;
  const st = plan.stats;
  const byId = new Map(s.obligations.map((o) => [o.id, o]));
  const mineToConfirm = plan.needsReconfirm.filter((id) => d.stale.some((o) => o.id === id));
  // Döngüler aynı faturayı paylaşabilir: sırayla çalıştırıldıklarında kalan tutar birikimli düşer.
  const used = new Map<string, bigint>();
  const before = plan.cycles.map((c) => {
    const m = new Map(c.ids.map((id) => [id, BigInt(byId.get(id)?.remaining ?? "0") - (used.get(id) ?? 0n)]));
    for (const id of c.ids) used.set(id, (used.get(id) ?? 0n) + BigInt(c.amount));
    return m;
  });
  const settle = (c: PlanCycle) => write("l1", D.l1.OuroborosLedger, ledgerAbi, "settleCycle", [c.ids, BigInt(c.amount)]);

  return (
    <div className="page">
      <PageHead title="Mahsup" sub="Kapalı borç zincirleri nakit kullanmadan kapanır. Net pozisyonunuz değişmez; yalnızca brüt borç ve alacak azalır."
        actions={plan.cycles.length > 1 && (
          <TxButton label={`Tüm döngülerimi kapat (${plan.cycles.length})`} onDone={refresh}
            run={async () => { const out = []; for (const c of plan.cycles) out.push(await settle(c)); return out; }} />
        )} />

      {!s.firm.nettingOptIn && (
        <Card tone="alert" title="Mahsuba katılmadınız"
          sub={d.potential && d.potential.cycles > 0
            ? `Katılırsanız ${d.potential.cycles} döngüde ${usdc(d.potential.amount)} borcunuz, aynı tutarda alacağınızla birlikte nakitsiz kapanır.`
            : "Katılmadan faturalarınız hiçbir döngüye girmez."}
          aside={<TxButton label="Mahsuba katıl (≤ 30 gün vade farkı)" run={() => write("l1", D.l1.OuroborosRegistry, registryAbi, "setNettingPolicy", [true, 30])} onDone={refresh} />} />
      )}

      <div className="cols-3">
        <div className="card"><Metric icon={<RefreshCw size={16} />} label="Nakitsiz kapanacak borcum" tone="good" sub={`${plan.cycles.length} döngü · aynı tutarda alacağınız da kapanır`}><Amount v={d.nettable} /></Metric></div>
        <div className="card"><Metric icon={<Scale size={16} />} label="Mahsup sonrası açık borcum" sub={`şu an ${usdc(d.paySum)}`}><Amount v={d.paySum - d.nettable} /></Metric></div>
        <div className="card"><Metric icon={<Network size={16} />} label="Ağ genelinde nakitsiz kapanan" sub={`${usdc(st.grossBefore)} açık borcun ${pct((Number(st.netted) / Math.max(1, Number(st.grossBefore))) * 100)}'i`}><Amount v={st.netted} /></Metric></div>
      </div>

      {mineToConfirm.length > 0 && (
        <Card tone="alert" title={`${mineToConfirm.length} alacağınız teyit bekliyor`} sub="7 günden eski teyitli faturalar mahsuba girmez. Hâlâ geçerliyse tek tıkla yenileyin.">
          <div className="row">
            {mineToConfirm.map((id: Hex) => {
              const o = byId.get(id);
              return <TxButton key={id} size="sm" kind="ghost" label={`${o?.counterpartyLabel ?? id.slice(0, 10)} · ${o ? usdc(o.remaining) : ""} — hâlâ geçerli`} run={() => write("l1", D.l1.OuroborosLedger, ledgerAbi, "reconfirm", [id])} onDone={refresh} />;
            })}
          </div>
        </Card>
      )}

      {plan.cycles.length === 0 && s.firm.nettingOptIn && (
        <Card><Empty title="Şu an sizi içeren döngü yok">Motor açık faturalarda sizinle başlayıp size dönen bir borç zinciri bulamadı. Yeni faturalarla tekrar hesaplanır.</Empty></Card>
      )}

      {plan.cycles.map((c, i) => (
        <Card key={c.ids.join()} title={`Döngü ${i + 1}`} sub={`${c.firms.length} firma · vadeler arası en fazla ${c.dueSpreadDays} gün`}
          aside={<TxButton label="Mahsubu çalıştır" run={() => settle(c)} onDone={refresh} />}
          foot={i > 0 && c.ids.some((id) => plan.cycles.slice(0, i).some((p) => p.ids.includes(id))) ? "Bu döngü önceki döngülerle ortak fatura içeriyor; tutarlar onlar çalıştırıldıktan sonraki kalanı gösterir." : undefined}>
          <div className="cycle">
            <Ring c={c} me={s.label} />
            <div>
              <div className="path">
                {[...c.firms, c.firms[0]!].map((f, k) => (
                  <span key={k} style={{ display: "contents" }}>
                    {k > 0 && <span className="arrow">→</span>}
                    <span className={f === s.label ? "me" : ""}>{f}</span>
                  </span>
                ))}
              </div>
              <div className="delta">
                {c.mine.map((m) => {
                  const o = byId.get(m.id);
                  if (!o) return null;
                  const b0 = before[i]!.get(m.id) ?? BigInt(o.remaining), after = b0 - BigInt(c.amount);
                  return (
                    <span key={m.id} style={{ display: "contents" }}>
                      <span>{m.side === "borç" ? `Borcunuz → ${o.counterpartyLabel ?? "karşı taraf"}` : `Alacağınız ← ${o.counterpartyLabel ?? "karşı taraf"}`}</span>
                      <span className="from num">{usdc(b0)}</span>
                      <span className="muted">→</span>
                      <span className={`to num ${m.side === "borç" ? "pos" : ""}`}>{usdc(after)}</span>
                    </span>
                  );
                })}
              </div>
              <div className="hint">Her ok bir fatura borcu. Para hareket etmez; kontrat kapalı döngü, tazelik, rıza, vade farkı ve finanse edilmemiş kenar kurallarını zincirde yeniden doğrular. Döngüdeki diğer firmalar size anonim gösterilir.</div>
            </div>
          </div>
        </Card>
      ))}
    </div>
  );
}
