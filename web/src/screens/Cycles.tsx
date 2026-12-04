import type { Hex } from "viem";
import type { Plan, PlanCycle, Session, Snapshot } from "../api";
import { D, write } from "../chain";
import { tl } from "../fmt";
import { Badge, Card, Stat, TxButton } from "../ui";
import ledgerAbi from "../abi/OuroborosLedger.json";

/** Döngüyü halka olarak çizer: firmalar düğüm, oklar borç yönü (borçlu → alacaklı). */
function Ring({ c, me }: { c: PlanCycle; me: string | null }) {
  const n = c.firms.length, R = 78, cx = 130, cy = 104;
  const pt = (i: number) => [cx + R * Math.cos((2 * Math.PI * i) / n - Math.PI / 2), cy + R * Math.sin((2 * Math.PI * i) / n - Math.PI / 2)] as const;
  return (
    <svg viewBox="0 0 260 212" className="ring" role="img" aria-label={`Döngü: ${c.firms.join(" → ")}`}>
      <defs>
        <marker id="ring-arrow" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse">
          <path d="M0 0L10 5L0 10z" className="ring-head" />
        </marker>
      </defs>
      {c.firms.map((_, i) => {
        const [x1, y1] = pt(i), [x2, y2] = pt((i + 1) % n);
        const dx = x2 - x1, dy = y2 - y1, L = Math.hypot(dx, dy), k = 26 / L;
        return <line key={i} x1={x1 + dx * k} y1={y1 + dy * k} x2={x2 - dx * k} y2={y2 - dy * k} className="ring-edge" markerEnd="url(#ring-arrow)" />;
      })}
      {c.firms.map((f, i) => {
        const [x, y] = pt(i);
        const mine = me !== null && c.mine.length > 0 && f === me;
        return (
          <g key={i}>
            <circle cx={x} cy={y} r="22" className={mine ? "ring-node me" : "ring-node"} />
            <text x={x} y={y + 4} textAnchor="middle" className="ring-label">{f.split(" ")[0]!.slice(0, 7)}</text>
          </g>
        );
      })}
      <text x={cx} y={cy + 4} textAnchor="middle" className="ring-amount">{tl(c.amount)}</text>
    </svg>
  );
}

export default function Cycles({ s, plan, refresh }: { s: Snapshot; plan: Plan | null; refresh: () => void; session: Session }) {
  if (!plan) return <div className="loading">Mahsup motoru çalışıyor…</div>;
  const st = plan.stats;
  const myIds = new Set(s.obligations.filter((o) => o.creditor.toLowerCase() === s.me.toLowerCase()).map((o) => o.id));
  const mineToConfirm = plan.needsReconfirm.filter((id) => myIds.has(id));
  return (
    <div className="grid">
      <div className="stats">
        <Stat label="Döngüleriniz" value={String(plan.cycles.length)} sub="sizi içeren kapalı borç zincirleri" />
        <Stat label="Sizin kapanacak borcunuz" value={tl(plan.cycles.reduce((a, c) => a + BigInt(c.amount), 0n))} sub="aynı tutarda alacağınız da kapanır" tone="good" />
        <Stat label="OSB genelinde nakitsiz kapanan" value={tl(st.netted)} sub={`${tl(st.grossBefore)} açık borcun %${((Number(st.netted) / Math.max(1, Number(st.grossBefore))) * 100).toFixed(1)}'i`} />
      </div>

      {mineToConfirm.length > 0 && (
        <Card title="Teyit bekleyen alacaklarınız" hint="7 günden eski teyitli faturalar mahsuba girmez: hâlâ geçerli olduklarını tek tıkla onaylayın.">
          {mineToConfirm.map((id: Hex) => (
            <div key={id} className="row">
              <code>{id.slice(0, 12)}…</code>
              <TxButton label="Hâlâ geçerli" run={() => write("l1", D.l1.OuroborosLedger, ledgerAbi, "reconfirm", [id])} onDone={refresh} />
            </div>
          ))}
        </Card>
      )}

      {plan.cycles.length === 0 && (
        <Card title="Şu an sizi içeren döngü yok">
          <p>Motor açık faturalarda sizinle başlayıp size dönen bir borç zinciri bulamadı. Yeni faturalar geldikçe tekrar bakılır.</p>
        </Card>
      )}

      {plan.cycles.map((c, i) => (
        <Card key={c.ids.join()} title={`Döngü ${i + 1} · ${c.firms.length} firma · vade farkı ${c.dueSpreadDays} gün`}>
          <div className="cycle">
            <Ring c={c} me={s.label} />
            <div className="cycle-body">
              <div className="path">{[...c.firms, c.firms[0]].join(" → ")}</div>
              <p>
                Her ok bir fatura borcudur. Bu döngüde her firmanın borcu ve alacağı <b>{tl(c.amount)}</b> azalır. Para hareket etmez; kimsenin net pozisyonu değişmez.
              </p>
              <div className="row">
                {c.mine.map((m) => (
                  <Badge key={m.id} tone={m.side === "borç" ? "warn" : "good"}>{m.side === "borç" ? `borcunuz −${tl(c.amount)}` : `alacağınız −${tl(c.amount)}`}</Badge>
                ))}
              </div>
              <TxButton label="Mahsubu çalıştır" run={() => write("l1", D.l1.OuroborosLedger, ledgerAbi, "settleCycle", [c.ids, BigInt(c.amount)])} onDone={refresh} />
              <p className="hint">Kontrat tüm kuralları zincirde yeniden kontrol eder: kapalı döngü, tazelik, rıza, vade farkı, finanse edilmemiş kenar.</p>
            </div>
          </div>
        </Card>
      ))}
    </div>
  );
}
