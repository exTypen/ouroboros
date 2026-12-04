import { useEffect, useState } from "react";
import { toHex } from "viem";
import type { Snapshot } from "../api";
import { D, pubC, write } from "../chain";
import { day, FSTATUS, tl } from "../fmt";
import { Badge, Card, TxButton } from "../ui";
import gatewayAbi from "../abi/OuroborosGateway.json";
import poolAbi from "../abi/OuroborosPool.json";

type Terms = { advanceBps: number; maxTenorDays: number; apr: number[] };

const STEPS = ["Talep", "Havuz kararı", "Avans hesabınızda", "Vadede kapandı"];
const stepOf = (st: number) => (st === 1 ? 1 : st === 2 ? 2 : st === 3 ? 4 : 0);

export default function Financing({ s, refresh }: { s: Snapshot; refresh: () => void }) {
  const [t, setT] = useState<Terms | null>(null);
  useEffect(() => {
    (async () => {
      const r = (await pubC.readContract({ address: D.c.OuroborosPool, abi: poolAbi, functionName: "risk" })) as readonly [number, number, number, bigint, bigint];
      const apr = await Promise.all([1, 2, 3, 4, 5].map((i) => pubC.readContract({ address: D.c.OuroborosPool, abi: poolAbi, functionName: "aprBps", args: [BigInt(i)] })));
      setT({ advanceBps: Number(r[0]), maxTenorDays: Number(r[2]), apr: [0, ...apr.map(Number)] });
    })().catch(() => setT(null));
  }, []);

  const me = s.me.toLowerCase();
  const mine = s.obligations.filter((o) => o.creditor.toLowerCase() === me);
  const candidates = mine.filter((o) => o.status === 2 && !o.financed && o.dueDate > s.now);
  const inFlight = mine.filter((o) => s.financing[o.id]);

  return (
    <div className="grid">
      <Card title="Erken ödeme nasıl çalışır" hint="Ouroboros kredi vermez: avansı C-Chain'deki lisanslı finansör havuzu verir.">
        <ol className="steps">
          <li>Faturanızı seçersiniz. Talep Ouroboros L1'den C-Chain'e <b>ICM</b> mesajıyla gider; havuz yalnızca bir taahhüt hash'i, tutar, vade ve risk sınıfı görür.</li>
          <li>Havuz kurallarla otomatik karar verir; onaylarsa avans <b>ICTT</b> ile birkaç saniyede bakiyenize gelir.</li>
          <li>Vadede alıcı öder: havuz avans + iskontoyu alır, kalan (%{t ? (100 - t.advanceBps / 100).toFixed(0) : "10"} eksi iskonto) size döner.</li>
        </ol>
      </Card>

      {inFlight.length > 0 && (
        <Card title="Finansman taleplerim">
          {inFlight.map((o) => {
            const f = s.financing[o.id]!;
            const k = stepOf(f.status);
            return (
              <div key={o.id} className="fin">
                <div className="fin-head">
                  <b>{o.counterpartyLabel ?? o.counterparty.slice(0, 10)}</b> · {tl(o.amount)} · vade {day(o.dueDate)}
                  <Badge tone={f.status === 5 || f.status === 4 ? "bad" : f.status >= 2 ? "good" : "info"}>{FSTATUS[f.status]}</Badge>
                </div>
                {f.status <= 3 && (
                  <div className="stepper">
                    {STEPS.map((x, i) => (
                      <div key={x} className={i < k ? "done" : i === k ? "now" : ""}>{x}</div>
                    ))}
                  </div>
                )}
                {f.status >= 2 && <div className="hint">Avans {tl(f.advance)} · iskonto {tl(f.fee, 2)} · taahhüt <code>{f.commitment.slice(0, 14)}…</code></div>}
              </div>
            );
          })}
        </Card>
      )}

      <Card title="Erken ödenebilecek faturalarım" hint={`Koşullar: aktif, teyitli, finanse edilmemiş, vadesi ≤ ${t?.maxTenorDays ?? 120} gün, alıcının risk sınıfı var.`}>
        <table>
          <thead><tr><th>Alıcı</th><th>Tutar</th><th>Vade</th><th>Sınıf</th><th>Teklif</th><th></th></tr></thead>
          <tbody>
            {candidates.length === 0 && <tr><td colSpan={6} className="hint">Uygun fatura yok.</td></tr>}
            {candidates.map((o) => {
              const face = BigInt(o.remaining);
              const tier = o.debtorTier ?? 0;
              const days = Math.ceil((o.dueDate - s.now) / 86400);
              const ok = t && tier > 0 && t.apr[tier]! > 0 && days <= t.maxTenorDays;
              const adv = t ? (face * BigInt(t.advanceBps)) / 10_000n : 0n;
              const fee = t && tier ? (face * BigInt(t.apr[tier]!) * BigInt(days)) / (10_000n * 365n) : 0n;
              return (
                <tr key={o.id}>
                  <td>{o.counterpartyLabel ?? o.counterparty.slice(0, 10)}</td>
                  <td>{tl(face)}</td>
                  <td>{day(o.dueDate)} ({days} gün)</td>
                  <td>{tier || "—"}{t && tier ? ` · %${t.apr[tier]! / 100} yıllık` : ""}</td>
                  <td>{ok ? <>şimdi <b>{tl(adv)}</b>, vadede {tl(face - adv - fee)} · iskonto ≈ {tl(fee)}</> : <span className="hint">uygun değil</span>}</td>
                  <td>
                    {ok && (
                      <TxButton
                        label="Erken öde"
                        run={() => write("l1", D.l1.OuroborosGateway, gatewayAbi, "requestFinancing", [o.id, toHex(crypto.getRandomValues(new Uint8Array(32)))])}
                        onDone={refresh}
                      />
                    )}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
        <p className="hint">Talep edilen fatura mahsuptan çıkar ve ikinci kez finanse edilemez. Durum her 8 saniyede yenilenir.</p>
      </Card>
    </div>
  );
}
