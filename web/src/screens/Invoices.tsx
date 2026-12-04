// Faturalar. Önce kullanıcıdan karar bekleyenler (borç onayı, teyit), sonra vadeye göre sıralı defter.
// Her satırda tek birincil işlem; seyrek ve riskli işlemler (itiraz, elden ödendi) "⋯" menüsünde.
import { useState } from "react";
import { keccak256, toHex, type Address } from "viem";
import type { Page } from "../App";
import type { Obligation, Snapshot } from "../api";
import { D, write } from "../chain";
import type { Derived } from "../derive";
import { day, FRESH, parseUsdc, rel, STATUS, usdc } from "../fmt";
import { ArrowDownLeft, ArrowRight, ArrowUpRight, Inbox } from "lucide-react";
import { Amount, Badge, Card, Empty, Menu, Metric, PageHead, TxButton } from "../ui";
import ledgerAbi from "../abi/OuroborosLedger.json";
import remoteAbi from "../abi/ERC20TokenRemote.json";

const tone = (o: Obligation) => (o.status === 2 ? (o.financed ? "info" : "good") : o.status === 1 || o.status === 3 ? "warn" : o.status === 5 ? "bad" : "");

export default function Invoices({ s, d, refresh, go }: { s: Snapshot; d: Derived; refresh: () => void; go: (p: Page) => void }) {
  const [side, setSide] = useState<"alacak" | "borç">(d.toAccept.length ? "borç" : "alacak");
  const [closed, setClosed] = useState(false);
  const [form, setForm] = useState(false);
  const [p, setP] = useState({ ettn: "", debtor: "", amount: "", days: "30" });
  const mineSide = (o: Obligation) => (side === "borç" ? d.isDebt(o) : !d.isDebt(o));
  const all = s.obligations.filter(mineSide).sort((a, b) => a.dueDate - b.dueDate);
  const live = all.filter((o) => o.status <= 3);
  const rows = closed ? all : live;
  const nRecv = s.obligations.filter((o) => !d.isDebt(o) && o.status <= 3).length;
  const nPay = s.obligations.filter((o) => d.isDebt(o) && o.status <= 3).length;

  return (
    <div className="page">
      <PageHead title="Faturalar" sub="e-Fatura kayıtlarınız Ouroboros L1'de; karşı taraf dışında kimse göremez."
        actions={<button className="ghost" onClick={() => setForm((x) => !x)}>{form ? "Formu kapat" : "TEMEL fatura bildir"}</button>} />

      <div className="cols-3">
        <div className="card"><Metric icon={<ArrowDownLeft size={16} />} label="Açık alacaklarım" sub={`${d.receivables.length} fatura`}><span className="pos"><Amount v={d.recvSum} /></span></Metric></div>
        <div className="card"><Metric icon={<ArrowUpRight size={16} />} label="Açık borçlarım" sub={`${d.payables.length} fatura · ${d.due30.length} tanesi 30 gün içinde`}><Amount v={d.paySum} /></Metric></div>
        <div className="card"><Metric icon={<Inbox size={16} />} label="Kararınızı bekleyen" tone={d.invoiceActions ? "warn" : undefined} sub={`${d.toAccept.length} borç onayı · ${d.stale.length} alacak teyidi`}>{d.invoiceActions}</Metric></div>
      </div>

      {form && (
        <Card title="TEMEL fatura bildir" sub="Ticari faturalar GİB KABUL'üyle otomatik gelir. TEMEL faturalar alıcı uygulamada onaylayana kadar borç sayılmaz. Zincire yalnızca ETTN özeti yazılır." tone="tint">
          <div className="cols" style={{ gridTemplateColumns: "2fr 2fr 1fr 1fr" }}>
            <label className="field">ETTN<input value={p.ettn} onChange={(e) => setP({ ...p, ettn: e.target.value })} placeholder="e-Fatura evrensel no" /></label>
            <label className="field">Alıcı adresi<input value={p.debtor} onChange={(e) => setP({ ...p, debtor: e.target.value })} placeholder="0x…" /></label>
            <label className="field">Tutar ({D.c.stableSymbol})<input value={p.amount} onChange={(e) => setP({ ...p, amount: e.target.value })} inputMode="decimal" /></label>
            <label className="field">Vade (gün)<input value={p.days} onChange={(e) => setP({ ...p, days: e.target.value })} inputMode="numeric" /></label>
          </div>
          <div className="row" style={{ marginTop: 12 }}>
            <TxButton label="Alıcının onayına gönder"
              disabled={!p.ettn || !/^0x[0-9a-fA-F]{40}$/.test(p.debtor) || !p.amount}
              run={() => write("l1", D.l1.OuroborosLedger, ledgerAbi, "proposeObligation", [keccak256(toHex(p.ettn.trim().toUpperCase())), p.debtor as Address, parseUsdc(p.amount), BigInt(s.now + Number(p.days) * 86400)])}
              onDone={() => (setForm(false), refresh())} />
          </div>
        </Card>
      )}

      {d.toAccept.length > 0 && (
        <Card tone="alert" title={`Borç olarak onayınızı bekleyen ${d.toAccept.length} fatura`} sub="Onaylarsanız borç defterinize girer ve mahsuba katılabilir. Size ait değilse reddedin." flush>
          <table>
            <tbody>
              {d.toAccept.map((o) => (
                <tr key={o.id}>
                  <td><div className="cell-main">{o.counterpartyLabel ?? o.counterparty.slice(0, 10)}</div><div className="cell-sub">vade {day(o.dueDate)}</div></td>
                  <td className="r"><b><Amount v={o.amount} /></b></td>
                  <td className="act">
                    <TxButton size="sm" label="Reddet" kind="danger" run={() => write("l1", D.l1.OuroborosLedger, ledgerAbi, "rejectProposal", [o.id])} onDone={refresh} />
                    <TxButton size="sm" label="Onayla" run={() => write("l1", D.l1.OuroborosLedger, ledgerAbi, "acceptObligation", [o.id])} onDone={refresh} />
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
            <button className={side === "alacak" ? "on" : ""} onClick={() => setSide("alacak")}>Alacaklarım<span className="n">{nRecv}</span></button>
            <button className={side === "borç" ? "on" : ""} onClick={() => setSide("borç")}>Borçlarım<span className="n">{nPay}</span></button>
          </div>
        }
        aside={<label className="row hint" style={{ cursor: "pointer" }}><input type="checkbox" checked={closed} onChange={(e) => setClosed(e.target.checked)} /> Kapananları göster</label>}
        foot={side === "borç" ? "\"Şimdi öde\" otomatik ödeme yetkinizi o tutara indirir; Genel bakış'tan yeniden açabilirsiniz." : "7 günden eski teyitli alacaklar mahsuba girmez: \"Hâlâ geçerli\" ile yenileyin."}>
        {rows.length === 0 ? <Empty title={side === "alacak" ? "Açık alacağınız yok" : "Açık borcunuz yok"} /> : (
          <table>
            <thead><tr><th>{side === "alacak" ? "Borçlu" : "Alacaklı"}</th><th>Vade</th><th>Durum</th><th className="r">Tutar</th><th className="r">Kalan</th><th /></tr></thead>
            <tbody>
              {rows.map((o) => {
                const stale = o.status === 2 && s.now - o.confirmedAt > FRESH;
                const late = o.status === 2 && o.dueDate < s.now;
                return (
                  <tr key={o.id} className={o.status > 3 ? "dim" : ""}>
                    <td><div className="cell-main">{o.counterpartyLabel ?? o.counterparty.slice(0, 10)}</div>{o.debtorTier && side === "alacak" ? <div className="cell-sub">risk sınıfı {o.debtorTier}</div> : null}</td>
                    <td><div>{day(o.dueDate)}</div><div className={`cell-sub ${late ? "neg" : ""}`}>{o.status <= 3 ? rel(o.dueDate, s.now) : ""}</div></td>
                    <td>
                      <Badge tone={tone(o)}>{o.financed && o.status === 2 ? "Erken ödendi" : STATUS[o.status]}</Badge>
                      {BigInt(o.remaining) < BigInt(o.amount) && o.status === 2 && <Badge tone="good">kısmen mahsup</Badge>}
                      {stale && <Badge tone="warn">teyit gerekli</Badge>}
                    </td>
                    <td className="r muted"><Amount v={o.amount} /></td>
                    <td className="r"><b><Amount v={o.remaining} /></b></td>
                    <td className="act">
                      {side === "alacak" && stale && <TxButton size="sm" label="Hâlâ geçerli" run={() => write("l1", D.l1.OuroborosLedger, ledgerAbi, "reconfirm", [o.id])} onDone={refresh} />}
                      {side === "alacak" && !stale && o.status === 2 && !o.financed && o.dueDate > s.now && (o.debtorTier ?? 0) > 0 && <button className="ghost sm" onClick={() => go("erken-odeme")}>Erken öde <ArrowRight size={13} /></button>}
                      {side === "borç" && o.status === 2 && (
                        <TxButton size="sm" label="Şimdi öde"
                          run={async () => [
                            await write("l1", D.l1.ERC20TokenRemote, remoteAbi, "approve", [D.l1.OuroborosLedger, BigInt(o.remaining)]),
                            await write("l1", D.l1.OuroborosLedger, ledgerAbi, "payEarly", [o.id, BigInt(o.remaining)]),
                          ]}
                          onDone={refresh}
                          disabled={BigInt(s.balance) < BigInt(o.remaining)}
                          title={BigInt(s.balance) < BigInt(o.remaining) ? `Bakiye yetersiz (${usdc(s.balance)})` : undefined} />
                      )}
                      {(o.status === 2 || (o.status === 3 && o.frozenBy.toLowerCase() === d.me)) && (
                        <Menu>
                          {o.status === 2 && side === "alacak" && !stale && <TxButton size="sm" kind="ghost" label="Yeniden teyit et" run={() => write("l1", D.l1.OuroborosLedger, ledgerAbi, "reconfirm", [o.id])} onDone={refresh} />}
                          {o.status === 2 && side === "alacak" && !o.financed && <TxButton size="sm" kind="ghost" label="Elden tahsil edildi" run={() => write("l1", D.l1.OuroborosLedger, ledgerAbi, "markPaidOffchain", [o.id, BigInt(o.remaining)])} onDone={refresh} />}
                          {o.status === 2 && <TxButton size="sm" kind="danger" label="İtiraz et (dondur)" run={() => write("l1", D.l1.OuroborosLedger, ledgerAbi, "freeze", [o.id])} onDone={refresh} />}
                          {o.status === 3 && <TxButton size="sm" kind="ghost" label="İtirazı geri çek" run={() => write("l1", D.l1.OuroborosLedger, ledgerAbi, "unfreeze", [o.id])} onDone={refresh} />}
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
