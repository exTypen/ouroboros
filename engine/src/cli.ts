import { readFileSync, writeFileSync } from "node:fs";
import { planNetting, netPositions } from "./planner.js";
import { settleCalldata } from "./calldata.js";
import { demoDataset } from "./demo-data.js";
import { Status, type Edge, type FirmPolicy } from "./types.js";

/**
 * Kullanım:
 *   tsx src/cli.ts --demo                    # kurgusal ağ verisiyle çalıştır
 *   tsx src/cli.ts graph.json [--out plan.json]
 * graph.json: { now, firms: FirmPolicy[], edges: Edge[] (remaining string) }
 */
const args = process.argv.slice(2);
const outIdx = args.indexOf("--out");
const outPath = outIdx >= 0 ? args[outIdx + 1] : undefined;
const now = Math.floor(Date.now() / 1000);

let firms: FirmPolicy[];
let edges: Edge[];
let t = now;
if (args[0] === "--demo" || !args[0]) {
  ({ firms, edges } = demoDataset(now));
} else {
  const raw = JSON.parse(readFileSync(args[0], "utf8"));
  t = raw.now ?? now;
  firms = raw.firms;
  edges = raw.edges.map((e: Edge & { remaining: string }) => ({ ...e, remaining: BigInt(e.remaining), status: e.status ?? Status.Active }));
}

const label = (a: string) => firms.find((f) => f.address.toLowerCase() === a.toLowerCase())?.label ?? a.slice(0, 10);
const tl = (x: bigint) => `${(Number(x) / 1e6).toLocaleString("tr-TR", { minimumFractionDigits: 2, maximumFractionDigits: 2 })} USDC`;

const plan = planNetting(edges, firms, { now: t });
const before = netPositions(edges);
const rem = new Map(edges.map((e) => [e.id, e.remaining]));
for (const c of plan.cycles) for (const id of c.ids) rem.set(id, rem.get(id)! - c.amount);
const after = netPositions(edges, rem);

console.log(`\nOuroboros mahsup planı — ${firms.length} firma, ${plan.stats.edgesConsidered} açık fatura\n`);
plan.cycles.forEach((c, i) => {
  const chain = [...c.firms, c.firms[0]!].map(label).join(" → ");
  console.log(`#${i + 1}  ${tl(c.amount).padStart(14)}  ×${c.ids.length}  vade farkı ${c.dueSpreadDays}g   ${chain}`);
});
const s = plan.stats;
console.log(`\nBrüt açık borç   : ${tl(s.grossBefore)}`);
console.log(`Mahsup sonrası   : ${tl(s.grossAfter)}`);
console.log(`Nakitsiz kapanan : ${tl(s.netted)}  (%${((Number(s.netted) / Number(s.grossBefore)) * 100).toFixed(1)})`);
console.log(`Teorik alt sınır : ${tl(s.lowerBound)}  → verim %${(s.efficiencyBps / 100).toFixed(1)}`);
let neutral = true;
for (const [a, v] of before) if ((after.get(a) ?? 0n) !== v) neutral = false;
console.log(`Net pozisyonlar  : ${neutral ? "değişmedi ✓ (değer-nötr)" : "DEĞİŞTİ ✗"}`);
if (plan.needsReconfirm.length) console.log(`Teyit bekleyen   : ${plan.needsReconfirm.length} fatura`);

if (outPath) {
  const out = {
    now: t,
    cycles: plan.cycles.map((c) => ({ ...c, amount: c.amount.toString(), calldata: settleCalldata(c) })),
    needsReconfirm: plan.needsReconfirm,
    stats: Object.fromEntries(Object.entries(s).map(([k, v]) => [k, typeof v === "bigint" ? v.toString() : v])),
  };
  writeFileSync(outPath, JSON.stringify(out, null, 2));
  console.log(`\nPlan yazıldı: ${outPath}`);
}
