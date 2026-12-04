// Erken ödeme. İlk soru: "Bugün ne kadar nakde çevirebilirim ve maliyeti ne?" Toplam avans ve havuz likiditesi en
// üstte; yolda olan talepler (durum takibi) ardından; teklif tablosunda birincil sütun "şimdi alacağınız".
import { useEffect, useState } from "react";
import { toHex } from "viem";
import type { Snapshot } from "../api";
import { D, pubC, write } from "../chain";
import type { Derived } from "../derive";
import { day, daysTo, FSTATUS, pct, rel, usdc } from "../fmt";
import { Clock, Info, Landmark, Zap } from "lucide-react";
import { Amount, Badge, Card, Empty, Metric, PageHead, TxButton } from "../ui";
import gatewayAbi from "../abi/OuroborosGateway.json";
import poolAbi from "../abi/OuroborosPool.json";

type Terms = { advanceBps: number; maxTenorDays: number; apr: number[]; idle: bigint };

const STEPS = ["Talep L1'den gönderildi", "Havuz kararı (C-Chain)", "Avans bakiyenizde", "Vadede kapandı"];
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
    const why = !t ? "koşullar okunuyor" : apr === 0 ? "alıcının risk sınıfı finanse edilmiyor" : days > t.maxTenorDays ? `vade ${t.maxTenorDays} günden uzun` : adv > t.idle ? "havuzda yeterli likidite yok" : null;
    return { o, face, tier, days, apr, adv, fee, rest: face - adv - fee, why };
  }).sort((a, b) => (a.why ? 1 : 0) - (b.why ? 1 : 0) || Number(b.adv - a.adv));
  const available = offers.filter((x) => !x.why);
  const totalAdv = available.reduce((a, x) => a + x.adv, 0n);

  return (
    <div className="page">
      <PageHead title="Erken ödeme" sub="Alacağınızı vadesini beklemeden nakde çevirin. Avansı C-Chain'deki lisanslı finansör havuzu verir; Ouroboros kredi vermez." />

      <div className="cols-3">
        <div className="card"><Metric icon={<Zap size={16} />} label="Şimdi çekilebilir avans" sub={`${available.length} uygun alacak · tutarın %${t ? t.advanceBps / 100 : 90}'ı`}><Amount v={totalAdv} /></Metric></div>
        <div className="card"><Metric icon={<Landmark size={16} />} label="Havuzda boş likidite" sub="tek talepte alınabilecek en yüksek avans">{t ? <Amount v={t.idle} /> : "—"}</Metric></div>
        <div className="card"><Metric icon={<Clock size={16} />} label="Yolda / aktif finansman" sub={`${inFlight.filter((o) => s.financing[o.id]!.status === 2).length} avans vadesini bekliyor`}>{inFlight.filter((o) => s.financing[o.id]!.status <= 2).length}</Metric></div>
      </div>

      {inFlight.length > 0 && (
        <Card title="Finansman taleplerim" sub="ICM ve ICTT durumu birkaç saniyede bir güncellenir" flush>
          <table>
            <tbody>
              {inFlight.map((o) => {
                const f = s.financing[o.id]!;
                const k = stepOf(f.status);
                return (
                  <tr key={o.id}>
                    <td style={{ width: "34%" }}>
                      <div className="cell-main">{o.counterpartyLabel ?? o.counterparty.slice(0, 10)} · <Amount v={o.amount} /></div>
                      <div className="cell-sub">vade {day(o.dueDate)} · taahhüt <span className="mono">{f.commitment.slice(0, 12)}…</span></div>
                    </td>
                    <td>
                      {f.status <= 3 ? (
                        <div className="stepper" style={{ marginTop: 0 }}>{STEPS.map((x, i) => <div key={x} className={i < k ? "done" : i === k ? "now" : ""}>{i === 3 && f.status === 2 ? "Vade bekleniyor" : x}</div>)}</div>
                      ) : <Badge tone="bad">{FSTATUS[f.status]}</Badge>}
                    </td>
                    <td className="r" style={{ width: 170 }}>
                      {f.status >= 2 && f.status <= 3 ? <><div className="cell-main pos"><Amount v={f.advance} sign="+" /></div><div className="cell-sub">iskonto {usdc(f.fee)}</div></> : <span className="hint">{FSTATUS[f.status]}</span>}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </Card>
      )}

      <Card title="Teklifler" sub={`Aktif, teyitli, finanse edilmemiş ve vadesi ≤ ${t?.maxTenorDays ?? 120} gün olan alacaklarınız. Fiyat alıcınızın risk sınıfına göre belirlenir.`} flush
        foot="Talep edilen fatura mahsuptan çıkar ve ikinci kez finanse edilemez. Vadede alıcı öder; havuz avans + iskontoyu alır, kalan size döner.">
        {offers.length === 0 ? <Empty title="Erken ödemeye uygun alacağınız yok">Yeni ticari faturalar alıcı KABUL ettiğinde burada görünür.</Empty> : (
          <table>
            <thead><tr><th>Alıcı</th><th>Vade</th><th className="r">Fatura</th><th className="r">Şimdi alırsınız</th><th className="r">Maliyet</th><th className="r">Vadede kalan</th><th /></tr></thead>
            <tbody>
              {offers.map((x) => (
                <tr key={x.o.id} className={x.why ? "dim" : ""}>
                  <td><div className="cell-main">{x.o.counterpartyLabel ?? x.o.counterparty.slice(0, 10)}</div><div className="cell-sub">risk sınıfı {x.tier} · yıllık {pct(x.apr / 100, 0)}</div></td>
                  <td><div>{day(x.o.dueDate)}</div><div className="cell-sub">{rel(x.o.dueDate, s.now)}</div></td>
                  <td className="r"><Amount v={x.face} /></td>
                  <td className="r"><b className="pos" style={{ fontSize: 15.5 }}><Amount v={x.adv} /></b></td>
                  <td className="r"><Amount v={x.fee} /><div className="cell-sub">faturanın {pct((Number(x.fee) / Math.max(1, Number(x.face))) * 100, 2)}'i</div></td>
                  <td className="r muted"><Amount v={x.rest} /></td>
                  <td className="act">
                    {x.why ? <span className="hint">{x.why}</span> : (
                      <TxButton size="sm" label="Avans al" onDone={refresh}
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
        <summary><Info size={16} />Nasıl çalışır ve havuz ne görür?</summary>
        <ol style={{ margin: "10px 0 0", paddingLeft: 18, lineHeight: 1.65 }}>
          <li>Talep Ouroboros L1'den C-Chain'e <b>ICM</b> mesajıyla gider. Havuz yalnızca tuzlu bir taahhüt hash'i, tutar, vade ve alıcının risk sınıfını görür; firma adları ve fatura L1'de kalır.</li>
          <li>Havuz kurallarla otomatik karar verir (vade, likidite, kullanım tavanı). Onaylarsa avans <b>ICTT</b> köprüsüyle birkaç saniyede bakiyenize gelir; reddederse fatura size geri döner.</li>
          <li>Vadede alıcı öder ya da borç mahsupla kapanır: havuz avans + iskontoyu alır, kalan size ödenir. Alıcı temerrüde düşerse zarar havuzundur.</li>
        </ol>
      </details>
    </div>
  );
}
