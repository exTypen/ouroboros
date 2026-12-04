import { useState } from "react";
import { maxUint256, parseEther } from "viem";
import type { Plan, Snapshot } from "../api";
import { D, write } from "../chain";
import { day, FLAG, tl } from "../fmt";
import { Badge, Card, Mock, Stat, TxButton } from "../ui";
import remoteAbi from "../abi/ERC20TokenRemote.json";
import registryAbi from "../abi/OuroborosRegistry.json";
import homeAbi from "../abi/ERC20TokenHome.json";
import mtryAbi from "../abi/MockTRY.json";

const ZERO = "0x0000000000000000000000000000000000000000";

export default function Panel({ s, plan, refresh }: { s: Snapshot; plan: Plan | null; refresh: () => void }) {
  const me = s.me.toLowerCase();
  const open = s.obligations.filter((o) => o.status === 2 || o.status === 3);
  const recv = open.filter((o) => o.creditor.toLowerCase() === me).reduce((a, o) => a + BigInt(o.remaining), 0n);
  const pay = open.filter((o) => o.debtor.toLowerCase() === me).reduce((a, o) => a + BigInt(o.remaining), 0n);
  const dueSoon = open.filter((o) => o.debtor.toLowerCase() === me && o.dueDate < s.now + 30 * 86400);
  const dueSoonSum = dueSoon.reduce((a, o) => a + BigInt(o.remaining), 0n);
  const pendingNet = (plan?.cycles ?? []).reduce((a, c) => a + BigInt(c.amount) * BigInt(c.mine.length > 0 ? 1 : 0), 0n);
  const autoPay = BigInt(s.autoPayAllowance) > 10n ** 30n;
  const [amt, setAmt] = useState("100000");
  const [gap, setGap] = useState(String(s.firm.maxMaturityGapDays || 30));

  if (!s.firm.active)
    return (
      <Card title="Hesabınız henüz açılmadı">
        <p>Bu adres Ouroboros'ta kayıtlı bir firmaya ait değil. Operatör KYB'yi onaylayınca hesabınız açılır, Ouroboros L1'e işlem gönderebilirsiniz ve 1 ORB işlem kredisi yüklenir.</p>
        <p className="hint">Adresinizi operatöre iletin: <code>{s.me}</code></p>
      </Card>
    );

  return (
    <div className="grid">
      <div className="stats">
        <Stat label="Bakiyem" value={tl(s.balance)} sub="Ouroboros L1'de TL (TRY.d)" />
        <Stat label="Net pozisyonum" value={tl(recv - pay < 0n ? pay - recv : recv - pay)} sub={recv >= pay ? "alacaklıyım" : "borçluyum"} tone={recv >= pay ? "good" : "warn"} />
        <Stat label="30 gün içinde vadesi gelen" value={tl(dueSoonSum)} sub={`${dueSoon.length} fatura`} tone={dueSoonSum > BigInt(s.balance) ? "bad" : undefined} />
        <Stat label="Mahsupla kapanabilecek borcum" value={tl(pendingNet)} sub={`${plan?.cycles.length ?? 0} döngü hazır`} tone="good" />
      </div>

      <Card title="Hesap" hint="Risk sınıfı finansman fiyatını belirler. Bayrak varsa mahsup ve finansman kapalıdır.">
        <div className="kv">
          <span>Durum</span><span><Badge tone="good">Aktif · KYB onaylı</Badge></span>
          <span>Risk sınıfı</span><span>{s.firm.riskTier || "derecelendirilmemiş"}</span>
          <span>Bayrak</span><span>{s.firm.flag ? <Badge tone="bad">{FLAG[s.firm.flag]}</Badge> : "Yok"}</span>
          <span>İşlem kredisi</span><span>{(Number(BigInt(s.gas) / 10n ** 14n) / 10_000).toLocaleString("tr-TR")} ORB</span>
        </div>
      </Card>

      <Card title="Vadede otomatik ödeme" hint="Yetki yalnızca vadesi gelmiş kendi borcunuzu, doğru alacaklıya, tam kalan tutar kadar ödemeye yarar.">
        <p>{autoPay ? "Açık: vadesi gelen borçlarınız bakiyenizden otomatik ödenir." : "Kapalı: borçlarınızı elle ödersiniz."}</p>
        <TxButton
          label={autoPay ? "Otomatik ödemeyi kapat" : "Otomatik ödemeyi aç"}
          kind={autoPay ? "ghost" : "primary"}
          run={() => write("l1", D.l1.ERC20TokenRemote, remoteAbi, "approve", [D.l1.OuroborosLedger, autoPay ? 0n : maxUint256])}
          onDone={refresh}
        />
      </Card>

      <Card title="Mahsup politikası" hint="Aynı döngüdeki faturaların vadeleri arasında kabul ettiğiniz en büyük fark. Döngüde en katı firmanın toleransı uygulanır.">
        <p>{s.firm.nettingOptIn ? `Mahsuba açıksınız · vade farkı ≤ ${s.firm.maxMaturityGapDays} gün` : "Mahsuba kapalısınız."}</p>
        <div className="row">
          <label>Vade farkı (gün) <input value={gap} onChange={(e) => setGap(e.target.value)} size={4} /></label>
          <TxButton label="Mahsuba katıl / güncelle" run={() => write("l1", D.l1.OuroborosRegistry, registryAbi, "setNettingPolicy", [true, Number(gap)])} onDone={refresh} />
          {s.firm.nettingOptIn && <TxButton label="Mahsuptan çık" kind="ghost" run={() => write("l1", D.l1.OuroborosRegistry, registryAbi, "setNettingPolicy", [false, Number(gap)])} onDone={refresh} />}
        </div>
      </Card>

      <Card title="Bakiyeye TL yükle" hint="C-Chain'deki TL, ICTT köprüsüyle Ouroboros L1'deki tek bakiyenize geçer (birkaç saniye). C-Chain işlemleri için az miktar test AVAX gerekir.">
        <p>
          <Mock>Test TL (mTRY)</Mock> musluktan alınır, köprüye onaylanır ve gönderilir: 3 imza.
        </p>
        <div className="row">
          <label>Tutar (TL) <input value={amt} onChange={(e) => setAmt(e.target.value)} size={10} /></label>
          <TxButton
            label="Yükle"
            run={async () => {
              const a = parseEther(amt);
              const r1 = await write("c", D.c.MockTRY, mtryAbi, "faucet", []);
              const r2 = await write("c", D.c.MockTRY, mtryAbi, "approve", [D.c.ERC20TokenHome, a]);
              const r3 = await write("c", D.c.ERC20TokenHome, homeAbi, "send", [
                { destinationBlockchainID: D.l1.blockchainID, destinationTokenTransferrerAddress: D.l1.ERC20TokenRemote, recipient: s.me, primaryFeeTokenAddress: D.c.MockTRY, primaryFee: 0n, secondaryFee: 0n, requiredGasLimit: 250_000n, multiHopFallback: ZERO },
                a,
              ]);
              return [r1, r2, r3];
            }}
            onDone={refresh}
          />
        </div>
      </Card>

      <Card title="Yaklaşan vadeler">
        <table>
          <thead><tr><th>Vade</th><th>Kime / kimden</th><th>Kalan</th><th></th></tr></thead>
          <tbody>
            {open.slice(0, 8).map((o) => (
              <tr key={o.id}>
                <td>{day(o.dueDate)}</td>
                <td>{o.counterpartyLabel ?? o.counterparty.slice(0, 10)}</td>
                <td className={o.debtor.toLowerCase() === me ? "neg" : "pos"}>{o.debtor.toLowerCase() === me ? "−" : "+"}{tl(o.remaining)}</td>
                <td>{o.financed && <Badge tone="info">Finanse</Badge>}{o.status === 3 && <Badge tone="warn">Donduruldu</Badge>}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </Card>
    </div>
  );
}
