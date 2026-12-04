// Finansör havuzu. Finansörün ilk sorusu: "Param ne durumda, ne kazandırıyor, çekebilir miyim?" Pozisyon ve havuz
// sağlığı (kullanım oranı, boş likidite, zarar) en üstte; yatır/çek yanında; fiyatlandırma ve son işlemler altta.
import { useEffect, useState } from "react";
import { decodeEventLog, erc20Abi, formatUnits, toEventSelector, type Abi, type Address, type Hex } from "viem";
import { D, pubC, write } from "../chain";
import { num, parseUsdc, pct, usdc } from "../fmt";
import { TrendingUp, Wallet } from "lucide-react";
import { Amount, Badge, Card, Empty, Meter, Metric, PageHead, TxButton } from "../ui";
import poolAbi from "../abi/OuroborosPool.json";

type PoolState = { total: bigint; idle: bigint; out: bigint; fees: bigint; losses: bigint; apr: number[]; util: number; maxUtil: number; shares: bigint; myAssets: bigint; maxW: bigint; isLp: boolean; wallet: bigint; deals: { c: string; adv: bigint; fee: bigint; tier: number; due: number }[] };

/** DealFunded olayları. Genel Fuji RPC'si eth_getLogs'u 100 blokla sınırlar; geçmiş için explorer'ın
 *  (Routescan, Etherscan uyumlu) log API'si kullanılır, başka ağda son 100 bloğa düşülür. */
async function dealLogs(head: bigint): Promise<unknown[]> {
  if (D.c.chainId === 43113) {
    const ev = (poolAbi as Abi).find((x) => x.type === "event" && x.name === "DealFunded")!;
    const url = `https://api.routescan.io/v2/network/testnet/evm/43113/etherscan/api?module=logs&action=getLogs&address=${D.c.OuroborosPool}&topic0=${toEventSelector(ev as never)}&fromBlock=0&toBlock=latest`;
    const j = (await fetch(url).then((r) => r.json()).catch(() => null)) as { result?: { topics: Hex[]; data: Hex }[] } | null;
    if (Array.isArray(j?.result)) return j.result.map((l) => decodeEventLog({ abi: poolAbi as Abi, topics: l.topics as [Hex], data: l.data }));
  }
  return pubC.getContractEvents({ address: D.c.OuroborosPool, abi: poolAbi, eventName: "DealFunded", fromBlock: head > 99n ? head - 99n : 0n }).catch(() => []);
}

export default function Lp({ me }: { me: Address }) {
  const [p, setP] = useState<PoolState | null>(null);
  const [amt, setAmt] = useState("5");
  const [mode, setMode] = useState<"yatır" | "çek">("yatır");
  const load = async () => {
    const r = (fn: string, args: unknown[] = []) => pubC.readContract({ address: D.c.OuroborosPool, abi: poolAbi, functionName: fn, args });
    const [total, idle, out, fees, losses, shares, maxW, lpRole] = (await Promise.all([r("totalAssets"), r("idle"), r("outstanding"), r("totalFeesEarned"), r("totalLosses"), r("balanceOf", [me]), r("maxWithdraw", [me]), r("LP_ROLE")])) as bigint[];
    const [isLp, myAssets, risk, wallet] = await Promise.all([
      r("hasRole", [lpRole, me]) as Promise<boolean>,
      r("convertToAssets", [shares]) as Promise<bigint>,
      r("risk") as Promise<readonly [number, number, number, bigint, bigint]>,
      pubC.readContract({ address: D.c.Stable, abi: erc20Abi, functionName: "balanceOf", args: [me] }),
    ]);
    const apr = (await Promise.all([1, 2, 3, 4, 5].map((i) => r("aprBps", [BigInt(i)])))).map(Number);
    const head = await pubC.getBlockNumber();
    const logs = await dealLogs(head);
    const deals = logs.slice(-8).reverse().map((l) => {
      const a = (l as unknown as { args: { commitment: string; advance: bigint; fee: bigint; tier: number; dueDate: bigint } }).args;
      return { c: a.commitment, adv: a.advance, fee: a.fee, tier: Number(a.tier), due: Number(a.dueDate) };
    });
    setP({ total, idle, out, fees, losses, apr, util: total > 0n ? Number((out * 10_000n) / total) / 100 : 0, maxUtil: Number(risk[1]) / 100, shares, myAssets, maxW, isLp, wallet, deals });
  };
  useEffect(() => {
    void load().catch(() => {});
    const t = setInterval(() => void load().catch(() => {}), 10_000);
    return () => clearInterval(t);
  }, [me]);

  if (!p) return <div className="loading">C-Chain'deki havuz okunuyor…</div>;
  const net = p.fees - p.losses;
  return (
    <div className="page">
      <PageHead title="Finansör havuzu" sub={<>C-Chain · ERC-4626 kasa · pay tokeni <span className="mono">oUSDC-LP</span> {p.isLp ? <Badge tone="good">KYB'li finansör</Badge> : <Badge>Finansör değil</Badge>}</>} />

      <div className="cols-main">
        <div className="stack">
          <div className="cols">
            <div className="card"><Metric icon={<Wallet size={16} />} label="Pozisyonum" sub={p.shares > 0n ? `çekilebilir ${usdc(p.maxW)} · kalanı avanslarda` : "Henüz payınız yok"}><Amount v={p.myAssets} /></Metric></div>
            <div className="card"><Metric icon={<TrendingUp size={16} />} label="Havuzun net getirisi" tone={net >= 0n ? "good" : "bad"} sub={`iskonto ${usdc(p.fees)} · zarar ${usdc(p.losses)}`}><Amount v={net < 0n ? -net : net} sign={net < 0n ? "−" : "+"} /></Metric></div>
          </div>
          <Card title="Havuz sağlığı" aside={<span className="hint">toplam varlık {usdc(p.total)}</span>}>
            <div className="spread" style={{ marginBottom: 8 }}>
              <span><b>{pct(p.util)}</b> <span className="muted">kullanımda</span></span>
              <span className="hint">tavan {pct(p.maxUtil, 0)}</span>
            </div>
            <Meter value={p.util} max={100} cap={p.maxUtil / 100} tone={p.util > p.maxUtil * 0.85 ? "warn" : undefined} />
            <div className="legend" style={{ marginTop: 10 }}>
              <span><i style={{ background: "var(--accent)" }} />Dışarıdaki avans {usdc(p.out)}</span>
              <span><i style={{ background: "var(--sunk)", border: "1px solid var(--line)" }} />Boş likidite {usdc(p.idle)}</span>
            </div>
          </Card>
        </div>

        <Card title={p.isLp ? "Yatır / çek" : "Finansör olun"} sub={p.isLp ? "Çekim boştaki likiditeyle sınırlıdır; paylar yalnızca KYB'li finansörler arasında dolaşır." : undefined}>
          {!p.isLp ? (
            <p className="muted" style={{ margin: 0 }}>Bu adres finansör olarak kayıtlı değil. Havuza yalnızca KYB'li finansörler (LP_ROLE) yatırabilir; ağ operatörü rol verdikten sonra bu alan açılır.</p>
          ) : (
            <div style={{ display: "grid", gap: 12 }}>
              <div className="seg">
                <button className={mode === "yatır" ? "on" : ""} onClick={() => setMode("yatır")}>Yatır</button>
                <button className={mode === "çek" ? "on" : ""} onClick={() => setMode("çek")}>Çek</button>
              </div>
              <div className="input-group">
                <input value={amt} onChange={(e) => setAmt(e.target.value)} inputMode="decimal" aria-label="Tutar" />
                <span className="suffix">{D.c.stableSymbol}</span>
                <button onClick={() => setAmt(formatUnits(mode === "yatır" ? p.wallet : p.maxW, D.c.stableDecimals))}>Maks</button>
              </div>
              <div className="hint">{mode === "yatır" ? `Cüzdanınızda ${usdc(p.wallet)}` : `Çekilebilir ${usdc(p.maxW)}`}</div>
              {mode === "yatır" ? (
                <TxButton label="Havuza yatır" onDone={load}
                  run={async () => [await write("c", D.c.Stable, erc20Abi, "approve", [D.c.OuroborosPool, parseUsdc(amt)]), await write("c", D.c.OuroborosPool, poolAbi, "deposit", [parseUsdc(amt), me])]} />
              ) : (
                <TxButton label="Havuzdan çek" onDone={load} run={() => write("c", D.c.OuroborosPool, poolAbi, "withdraw", [parseUsdc(amt), me, me])} />
              )}
            </div>
          )}
        </Card>
      </div>

      <div className="cols">
        <Card title="Fiyatlandırma" sub="Risk sınıfına göre yıllık iskonto. Sınıfı ağ operatörü atar; havuz faturayı ve firmayı görmez." flush>
          <table>
            <thead><tr><th>Risk sınıfı</th><th className="r">Yıllık</th><th className="r">30 günlük 1.000 {D.c.stableSymbol} için</th></tr></thead>
            <tbody>
              {p.apr.map((a, i) => (
                <tr key={i}><td>Sınıf {i + 1}</td><td className="r">{pct(a / 100, 0)}</td><td className="r">{(1000 * (a / 10_000) * (30 / 365)).toLocaleString("tr-TR", { maximumFractionDigits: 2 })} {D.c.stableSymbol}</td></tr>
              ))}
            </tbody>
          </table>
        </Card>
        <Card title="Son finanse edilen alacaklar" sub="Görünen tek kimlik tuzlu taahhüt hash'i; borçlu ve alacaklı L1'de gizli." flush>
          {p.deals.length === 0 ? <Empty title="Son bloklarda finansman yok" /> : (
            <table>
              <thead><tr><th>Taahhüt</th><th>Sınıf</th><th className="r">Avans</th><th className="r">İskonto</th></tr></thead>
              <tbody>
                {p.deals.map((x) => (
                  <tr key={x.c}>
                    <td><a href={`${D.c.explorer}/address/${D.c.OuroborosPool}`} target="_blank" rel="noreferrer" className="mono">{x.c.slice(0, 12)}…</a><div className="cell-sub">vade {new Date(x.due * 1000).toLocaleDateString("tr-TR")}</div></td>
                    <td>{x.tier}</td>
                    <td className="r"><Amount v={x.adv} /></td>
                    <td className="r pos"><Amount v={x.fee} /></td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </Card>
      </div>
    </div>
  );
}
