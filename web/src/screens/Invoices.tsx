import { useState } from "react";
import { keccak256, parseEther, toHex, type Address } from "viem";
import type { Obligation, Snapshot } from "../api";
import { D, write } from "../chain";
import { day, FRESH, STATUS, tl } from "../fmt";
import { Badge, Card, TxButton } from "../ui";
import ledgerAbi from "../abi/OuroborosLedger.json";
import remoteAbi from "../abi/ERC20TokenRemote.json";

const tone = (o: Obligation) => (o.status === 2 ? (o.financed ? "info" : "good") : o.status === 3 ? "warn" : o.status === 5 ? "bad" : "");

export default function Invoices({ s, refresh }: { s: Snapshot; refresh: () => void }) {
  const me = s.me.toLowerCase();
  const [side, setSide] = useState<"alacak" | "borç">("alacak");
  const rows = s.obligations.filter((o) => (side === "alacak" ? o.creditor : o.debtor).toLowerCase() === me);
  const [p, setP] = useState({ ettn: "", debtor: "", amount: "", days: "30" });

  return (
    <div className="grid">
      <Card title="Faturalarım" hint="Ticari e-Faturalar alıcı GİB'de KABUL verince entegratör kaydıyla açılır; TEMEL faturalar karşı tarafın onayını bekler.">
        <div className="seg">
          <button className={side === "alacak" ? "on" : ""} onClick={() => setSide("alacak")}>Alacaklarım</button>
          <button className={side === "borç" ? "on" : ""} onClick={() => setSide("borç")}>Borçlarım</button>
        </div>
        <table>
          <thead>
            <tr><th>{side === "alacak" ? "Borçlu" : "Alacaklı"}</th><th>Tutar</th><th>Kalan</th><th>Vade</th><th>Durum</th><th>İşlemler</th></tr>
          </thead>
          <tbody>
            {rows.length === 0 && <tr><td colSpan={6} className="hint">Kayıt yok.</td></tr>}
            {rows.map((o) => {
              const stale = o.status === 2 && s.now - o.confirmedAt > FRESH;
              return (
                <tr key={o.id}>
                  <td>{o.counterpartyLabel ?? o.counterparty.slice(0, 10)}</td>
                  <td>{tl(o.amount)}</td>
                  <td>{tl(o.remaining)}</td>
                  <td>{day(o.dueDate)}</td>
                  <td>
                    <Badge tone={tone(o)}>{o.financed && o.status === 2 ? "Finanse" : STATUS[o.status]}</Badge>
                    {BigInt(o.remaining) < BigInt(o.amount) && o.status === 2 && <Badge tone="good">kısmen mahsup</Badge>}
                    {stale && <Badge tone="warn">teyit bekliyor</Badge>}
                  </td>
                  <td className="actions">
                    {side === "alacak" && o.status === 2 && (
                      <TxButton label="Teyit et" kind="ghost" run={() => write("l1", D.l1.OuroborosLedger, ledgerAbi, "reconfirm", [o.id])} onDone={refresh} />
                    )}
                    {side === "alacak" && o.status === 2 && !o.financed && (
                      <TxButton label="Elden ödendi" kind="ghost" run={() => write("l1", D.l1.OuroborosLedger, ledgerAbi, "markPaidOffchain", [o.id, BigInt(o.remaining)])} onDone={refresh} />
                    )}
                    {side === "borç" && o.status === 1 && (
                      <>
                        <TxButton label="Onayla" run={() => write("l1", D.l1.OuroborosLedger, ledgerAbi, "acceptObligation", [o.id])} onDone={refresh} />
                        <TxButton label="Reddet" kind="danger" run={() => write("l1", D.l1.OuroborosLedger, ledgerAbi, "rejectProposal", [o.id])} onDone={refresh} />
                      </>
                    )}
                    {side === "borç" && o.status === 2 && (
                      <TxButton
                        label="Şimdi öde"
                        run={async () => [
                          await write("l1", D.l1.ERC20TokenRemote, remoteAbi, "approve", [D.l1.OuroborosLedger, BigInt(o.remaining)]),
                          await write("l1", D.l1.OuroborosLedger, ledgerAbi, "payEarly", [o.id, BigInt(o.remaining)]),
                        ]}
                        onDone={refresh}
                      />
                    )}
                    {o.status === 2 && (
                      <TxButton label="İtiraz et" kind="danger" run={() => write("l1", D.l1.OuroborosLedger, ledgerAbi, "freeze", [o.id])} onDone={refresh} />
                    )}
                    {o.status === 3 && o.frozenBy.toLowerCase() === me && (
                      <TxButton label="İtirazı geri çek" kind="ghost" run={() => write("l1", D.l1.OuroborosLedger, ledgerAbi, "unfreeze", [o.id])} onDone={refresh} />
                    )}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
        <p className="hint">"Şimdi öde" otomatik ödeme yetkinizi o tutara indirir; tekrar açmak için Tek bakiye ekranını kullanın.</p>
      </Card>

      <Card title="TEMEL fatura bildir" hint="Alıcı uygulamada onaylayana kadar borç sayılmaz. Zincire yalnızca ETTN'nin özeti yazılır.">
        <div className="form">
          <label>ETTN <input value={p.ettn} onChange={(e) => setP({ ...p, ettn: e.target.value })} placeholder="e-Fatura evrensel no" /></label>
          <label>Alıcı adresi <input value={p.debtor} onChange={(e) => setP({ ...p, debtor: e.target.value })} placeholder="0x…" /></label>
          <label>Tutar (TL) <input value={p.amount} onChange={(e) => setP({ ...p, amount: e.target.value })} /></label>
          <label>Vade (gün) <input value={p.days} onChange={(e) => setP({ ...p, days: e.target.value })} /></label>
          <TxButton
            label="Onaya gönder"
            run={() =>
              write("l1", D.l1.OuroborosLedger, ledgerAbi, "proposeObligation", [
                keccak256(toHex(p.ettn.trim().toUpperCase())), p.debtor as Address, parseEther(p.amount), BigInt(s.now + Number(p.days) * 86400),
              ])
            }
            onDone={refresh}
          />
        </div>
      </Card>
    </div>
  );
}
