// Financier pool. A financier's first question: "Where is my money, what is it earning, can I withdraw?" Position and pool
// health (utilization, idle liquidity, losses) on top; deposit/withdraw beside; pricing and recent deals below.
import { useEffect, useState } from "react";
import { decodeEventLog, erc20Abi, formatUnits, toEventSelector, type Abi, type Address, type Hex } from "viem";
import { D, pubC, write } from "../chain";
import { day, parseUsdc, pct, usdc } from "../fmt";
import { TrendingUp, Wallet } from "lucide-react";
import { Amount, Badge, Card, Empty, Meter, Metric, PageHead, TxButton } from "../ui";
import poolAbi from "../abi/OuroborosPool.json";

type PoolState = { total: bigint; idle: bigint; out: bigint; fees: bigint; losses: bigint; apr: number[]; util: number; maxUtil: number; shares: bigint; myAssets: bigint; maxW: bigint; isLp: boolean; wallet: bigint; deals: { c: string; adv: bigint; fee: bigint; tier: number; due: number }[] };

/** DealFunded events. The public Fuji RPC caps eth_getLogs at 100 blocks; history comes from the explorer's
 *  (Routescan, Etherscan-compatible) logs API; on other networks it falls back to the last 100 blocks. */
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
  const [mode, setMode] = useState<"deposit" | "withdraw">("deposit");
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

  if (!p) return <div className="loading">Reading the pool on C-Chain…</div>;
  const net = p.fees - p.losses;
  return (
    <div className="page">
      <PageHead title="Financier pool" sub={<>C-Chain · ERC-4626 vault · share token <span className="mono">oUSDC-LP</span> {p.isLp ? <Badge tone="good">KYB'd financier</Badge> : <Badge>Not a financier</Badge>}</>} />

      <div className="cols-main">
        <div className="stack">
          <div className="cols">
            <div className="card"><Metric icon={<Wallet size={16} />} label="My position" sub={p.shares > 0n ? `${usdc(p.maxW)} withdrawable · rest in advances` : "No shares yet"}><Amount v={p.myAssets} /></Metric></div>
            <div className="card"><Metric icon={<TrendingUp size={16} />} label="Pool net return" tone={net >= 0n ? "good" : "bad"} sub={`discount fees ${usdc(p.fees)} · losses ${usdc(p.losses)}`}><Amount v={net < 0n ? -net : net} sign={net < 0n ? "−" : "+"} /></Metric></div>
          </div>
          <Card title="Pool health" aside={<span className="hint">total assets {usdc(p.total)}</span>}>
            <div className="spread" style={{ marginBottom: 8 }}>
              <span><b>{pct(p.util)}</b> <span className="muted">utilized</span></span>
              <span className="hint">cap {pct(p.maxUtil, 0)}</span>
            </div>
            <Meter value={p.util} max={100} cap={p.maxUtil / 100} tone={p.util > p.maxUtil * 0.85 ? "warn" : undefined} />
            <div className="legend" style={{ marginTop: 10 }}>
              <span><i style={{ background: "var(--accent)" }} />Outstanding advances {usdc(p.out)}</span>
              <span><i style={{ background: "var(--sunk)", border: "1px solid var(--line)" }} />Idle liquidity {usdc(p.idle)}</span>
            </div>
          </Card>
        </div>

        <Card title={p.isLp ? "Deposit / withdraw" : "Become a financier"} sub={p.isLp ? "Withdrawals are capped by idle liquidity; shares move only between KYB'd financiers." : undefined}>
          {!p.isLp ? (
            <p className="muted" style={{ margin: 0 }}>This address is not registered as a financier. Only KYB'd financiers (LP_ROLE) can deposit; this opens once the network operator grants the role.</p>
          ) : (
            <div style={{ display: "grid", gap: 12 }}>
              <div className="seg">
                <button className={mode === "deposit" ? "on" : ""} onClick={() => setMode("deposit")}>Deposit</button>
                <button className={mode === "withdraw" ? "on" : ""} onClick={() => setMode("withdraw")}>Withdraw</button>
              </div>
              <div className="input-group">
                <input value={amt} onChange={(e) => setAmt(e.target.value)} inputMode="decimal" aria-label="Amount" />
                <span className="suffix">{D.c.stableSymbol}</span>
                <button onClick={() => setAmt(formatUnits(mode === "deposit" ? p.wallet : p.maxW, D.c.stableDecimals))}>Max</button>
              </div>
              <div className="hint">{mode === "deposit" ? `${usdc(p.wallet)} in your wallet` : `${usdc(p.maxW)} withdrawable`}</div>
              {mode === "deposit" ? (
                <TxButton label="Deposit to pool" onDone={load}
                  run={async () => [await write("c", D.c.Stable, erc20Abi, "approve", [D.c.OuroborosPool, parseUsdc(amt)]), await write("c", D.c.OuroborosPool, poolAbi, "deposit", [parseUsdc(amt), me])]} />
              ) : (
                <TxButton label="Withdraw from pool" onDone={load} run={() => write("c", D.c.OuroborosPool, poolAbi, "withdraw", [parseUsdc(amt), me, me])} />
              )}
            </div>
          )}
        </Card>
      </div>

      <div className="cols">
        <Card title="Pricing" sub="Annual discount fee by risk tier. The network operator assigns tiers; the pool never sees the invoice or company." flush>
          <table>
            <thead><tr><th>Risk tier</th><th className="r">Annual</th><th className="r">Per 1,000 {D.c.stableSymbol} for 30 days</th></tr></thead>
            <tbody>
              {p.apr.map((a, i) => (
                <tr key={i}><td>Tier {i + 1}</td><td className="r">{pct(a / 100, 0)}</td><td className="r">{(1000 * (a / 10_000) * (30 / 365)).toLocaleString("en-US", { maximumFractionDigits: 2 })} {D.c.stableSymbol}</td></tr>
              ))}
            </tbody>
          </table>
        </Card>
        <Card title="Recently financed receivables" sub="The only visible identifier is a salted commitment hash; debtor and creditor stay private on the L1." flush>
          {p.deals.length === 0 ? <Empty title="No financing in recent blocks" /> : (
            <table>
              <thead><tr><th>Commitment</th><th>Tier</th><th className="r">Advance</th><th className="r">Discount fee</th></tr></thead>
              <tbody>
                {p.deals.map((x) => (
                  <tr key={x.c}>
                    <td><a href={`${D.c.explorer}/address/${D.c.OuroborosPool}`} target="_blank" rel="noreferrer" className="mono">{x.c.slice(0, 12)}…</a><div className="cell-sub">due {day(x.due)}</div></td>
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
