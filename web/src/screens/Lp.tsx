import { useEffect, useState } from "react";
import { parseEther, type Address } from "viem";
import { D, pubC, write } from "../chain";
import { tl } from "../fmt";
import { Badge, Card, Mock, Stat, TxButton } from "../ui";
import poolAbi from "../abi/OuroborosPool.json";
import mtryAbi from "../abi/MockTRY.json";

type PoolState = { total: bigint; idle: bigint; out: bigint; fees: bigint; losses: bigint; apr: number[]; util: number; shares: bigint; myAssets: bigint; maxW: bigint; isLp: boolean; deals: { c: string; adv: bigint; fee: bigint; tier: number; due: number }[] };

export default function Lp({ me }: { me: Address }) {
  const [p, setP] = useState<PoolState | null>(null);
  const [amt, setAmt] = useState("100000");
  const load = async () => {
    const r = (fn: string, args: unknown[] = []) => pubC.readContract({ address: D.c.OuroborosPool, abi: poolAbi, functionName: fn, args });
    const [total, idle, out, fees, losses, shares, maxW, lpRole] = (await Promise.all([r("totalAssets"), r("idle"), r("outstanding"), r("totalFeesEarned"), r("totalLosses"), r("balanceOf", [me]), r("maxWithdraw", [me]), r("LP_ROLE")])) as bigint[];
    const isLp = (await r("hasRole", [lpRole, me])) as boolean;
    const myAssets = (await r("convertToAssets", [shares])) as bigint;
    const apr = (await Promise.all([1, 2, 3, 4, 5].map((i) => r("aprBps", [BigInt(i)])))).map(Number);
    const head = await pubC.getBlockNumber();
    const logs = await pubC.getContractEvents({ address: D.c.OuroborosPool, abi: poolAbi, eventName: "DealFunded", fromBlock: head > 2000n ? head - 2000n : 0n }).catch(() => []);
    const deals = logs.slice(-8).reverse().map((l) => {
      const a = (l as unknown as { args: { commitment: string; advance: bigint; fee: bigint; tier: number; dueDate: bigint } }).args;
      return { c: a.commitment, adv: a.advance, fee: a.fee, tier: Number(a.tier), due: Number(a.dueDate) };
    });
    setP({ total, idle, out, fees, losses, apr, util: total > 0n ? Number((out * 10_000n) / total) / 100 : 0, shares, myAssets, maxW, isLp, deals });
  };
  useEffect(() => {
    void load();
    const t = setInterval(load, 10_000);
    return () => clearInterval(t);
  }, [me]);

  if (!p) return <div className="loading">C-Chain'deki havuz okunuyor…</div>;
  return (
    <div className="grid">
      <div className="stats">
        <Stat label="Havuz varlığı" value={tl(p.total)} sub={`boşta ${tl(p.idle)}`} />
        <Stat label="Dışarıdaki avans" value={tl(p.out)} sub={`kullanım %${p.util.toFixed(1)}`} />
        <Stat label="İskonto geliri" value={tl(p.fees, 2)} tone="good" sub={`zarar ${tl(p.losses)}`} />
        <Stat label="Payım" value={tl(p.myAssets)} sub={p.isLp ? `çekilebilir ${tl(p.maxW)}` : "LP değilsiniz"} />
      </div>

      <Card title="Risk sınıfına göre yıllık iskonto" hint="Sınıfı Ouroboros konsorsiyumu belirler (güven varsayımı). Havuz faturayı ve firmayı görmez.">
        <div className="row">{p.apr.map((a, i) => <Badge key={i}>Sınıf {i + 1}: %{(a / 100).toFixed(0)}</Badge>)}</div>
      </Card>

      <Card title="Yatır / çek" hint="Yalnızca KYB'li finansörler (LP_ROLE) yatırabilir; paylar yalnızca finansörler arasında dolaşır. Çekim boştaki likiditeyle sınırlıdır.">
        {!p.isLp ? (
          <p>Bu adres finansör olarak kayıtlı değil. Operatör LP_ROLE verdikten sonra yatırabilirsiniz.</p>
        ) : (
          <div className="row">
            <label>Tutar (<Mock>mTRY</Mock>) <input value={amt} onChange={(e) => setAmt(e.target.value)} size={10} /></label>
            <TxButton label="Yatır" run={async () => [await write("c", D.c.MockTRY, mtryAbi, "approve", [D.c.OuroborosPool, parseEther(amt)]), await write("c", D.c.OuroborosPool, poolAbi, "deposit", [parseEther(amt), me])]} onDone={load} />
            <TxButton label="Çek" kind="ghost" run={() => write("c", D.c.OuroborosPool, poolAbi, "withdraw", [parseEther(amt), me, me])} onDone={load} />
          </div>
        )}
      </Card>

      <Card title="Son finanse edilen alacaklar" hint="Görünen tek kimlik tuzlu taahhüt hash'idir; borçlu ve alacaklı Ouroboros L1'de gizli kalır.">
        <table>
          <thead><tr><th>Taahhüt</th><th>Avans</th><th>İskonto</th><th>Sınıf</th><th>Vade</th></tr></thead>
          <tbody>
            {p.deals.length === 0 && <tr><td colSpan={5} className="hint">Son 2000 blokta işlem yok.</td></tr>}
            {p.deals.map((d) => (
              <tr key={d.c}>
                <td><a href={`${D.c.explorer}/address/${D.c.OuroborosPool}`} target="_blank" rel="noreferrer"><code>{d.c.slice(0, 14)}…</code></a></td>
                <td>{tl(d.adv)}</td><td>{tl(d.fee, 2)}</td><td>{d.tier}</td><td>{new Date(d.due * 1000).toLocaleDateString("tr-TR")}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </Card>
    </div>
  );
}
