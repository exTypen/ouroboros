import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { decodeFunctionData } from "viem";
import { planNetting, netPositions } from "../src/planner.js";
import { validateCycle, lc } from "../src/validate.js";
import { settleCalldata, ledgerAbi } from "../src/calldata.js";
import { demoDataset } from "../src/demo-data.js";
import { CHAIN_RULES, Status, type Address, type Edge, type FirmPolicy, type Hex32 } from "../src/types.js";

const NOW = 1_800_000_000;
const DAY = 86400;
const A = "0x000000000000000000000000000000000000000a" as Address;
const B = "0x000000000000000000000000000000000000000b" as Address;
const C = "0x000000000000000000000000000000000000000c" as Address;
const D = "0x000000000000000000000000000000000000000d" as Address;
const firm = (address: Address, maxGapDays = 30, eligible = true): FirmPolicy => ({ address, eligible, maxGapDays });
let n = 0;
const edge = (debtor: Address, creditor: Address, amt: bigint, dueDays = 30, extra: Partial<Edge> = {}): Edge => ({
  id: `0x${(++n).toString(16).padStart(64, "0")}` as Hex32,
  debtor,
  creditor,
  remaining: amt,
  dueDate: NOW + dueDays * DAY,
  confirmedAt: NOW - DAY,
  status: Status.Active,
  financed: false,
  ...extra,
});

/** Planı uygula ve tüm güvenlik özelliklerini kontrol et. */
function applyAndCheck(edges: Edge[], firms: FirmPolicy[]) {
  const plan = planNetting(edges, firms, { now: NOW });
  const byId = new Map(edges.map((e) => [e.id, e]));
  const fm = new Map(firms.map((f) => [lc(f.address), f]));
  const rem = new Map(edges.map((e) => [e.id, e.remaining]));
  for (const c of plan.cycles) {
    const view = new Map([...byId].map(([k, e]) => [k, { ...e, remaining: rem.get(k)! }]));
    expect(validateCycle(c, view, fm, NOW)).toEqual({ ok: true });
    for (const id of c.ids) {
      rem.set(id, rem.get(id)! - c.amount);
      expect(rem.get(id)!).toBeGreaterThanOrEqual(0n);
    }
  }
  const before = netPositions(edges);
  const after = netPositions(edges, rem);
  for (const [a, v] of before) expect(after.get(a) ?? 0n).toBe(v);
  return { plan, rem };
}

describe("planNetting", () => {
  it("dokümandaki 3 firma örneği: 80'lik döngü silinir", () => {
    const ab = edge(A, B, 100n);
    const bc = edge(B, C, 80n);
    const ca = edge(C, A, 120n);
    const { plan, rem } = applyAndCheck([ab, bc, ca], [firm(A), firm(B), firm(C)]);
    expect(plan.cycles).toHaveLength(1);
    expect(plan.cycles[0]!.amount).toBe(80n);
    expect([rem.get(ab.id), rem.get(bc.id), rem.get(ca.id)]).toEqual([20n, 0n, 40n]);
    expect(plan.stats.netted).toBe(240n);
  });

  it("finanse edilmiş, donmuş, kapalı kenarları kullanmaz", () => {
    const es = [edge(A, B, 100n, 30, { financed: true }), edge(B, A, 100n)];
    expect(planNetting(es, [firm(A), firm(B)], { now: NOW }).cycles).toHaveLength(0);
    const fr = [edge(A, B, 100n, 30, { status: Status.Frozen }), edge(B, A, 100n)];
    expect(planNetting(fr, [firm(A), firm(B)], { now: NOW }).cycles).toHaveLength(0);
  });

  it("bayraklı / mahsuba kapalı firmayı atlar", () => {
    const es = [edge(A, B, 100n), edge(B, C, 100n), edge(C, A, 100n)];
    expect(planNetting(es, [firm(A), firm(B, 30, false), firm(C)], { now: NOW }).cycles).toHaveLength(0);
  });

  it("taze olmayan kenarı teyide yollar, döngüye katmaz", () => {
    const stale = edge(A, B, 100n, 30, { confirmedAt: NOW - 8 * DAY });
    const plan = planNetting([stale, edge(B, A, 100n)], [firm(A), firm(B)], { now: NOW });
    expect(plan.cycles).toHaveLength(0);
    expect(plan.needsReconfirm).toEqual([stale.id]);
  });

  it("vade penceresi: en katı firmanın toleransı uygulanır", () => {
    const es = [edge(A, B, 100n, 10), edge(B, C, 100n, 20), edge(C, A, 100n, 90)];
    expect(planNetting(es, [firm(A), firm(B), firm(C)], { now: NOW }).cycles).toHaveLength(0);
    expect(planNetting(es, [firm(A, 90), firm(B, 90), firm(C, 90)], { now: NOW }).cycles).toHaveLength(1);
    expect(planNetting(es, [firm(A, 90), firm(B, 30), firm(C, 90)], { now: NOW }).cycles).toHaveLength(0);
  });

  it("döngü uzunluğu kontrat sınırını (8) aşmaz", () => {
    const ring = Array.from({ length: 10 }, (_, i) => `0x${(0x100 + i).toString(16).padStart(40, "0")}` as Address);
    const es = ring.map((a, i) => edge(a, ring[(i + 1) % 10]!, 50n));
    const plan = planNetting(es, ring.map((a) => firm(a)), { now: NOW });
    expect(plan.cycles).toHaveLength(0); // 10'luk halka zincirde tek işlemle kapatılamaz
    const short = ring.slice(0, 8).map((a, i, arr) => edge(a, arr[(i + 1) % 8]!, 50n));
    expect(planNetting(short, ring.map((a) => firm(a)), { now: NOW }).cycles[0]!.ids).toHaveLength(8);
  });

  it("rastgele grafiklerde: her döngü geçerli, kalan ≥ 0, net pozisyonlar değişmez", () => {
    let seed = 42;
    const rnd = () => ((seed = (seed * 1103515245 + 12345) % 2 ** 31) / 2 ** 31);
    const pool = [A, B, C, D, ...Array.from({ length: 6 }, (_, i) => `0x${(0x200 + i).toString(16).padStart(40, "0")}` as Address)];
    for (let round = 0; round < 200; round++) {
      const firms = pool.map((a) => firm(a, 15 + Math.floor(rnd() * 60), rnd() > 0.1));
      const es: Edge[] = [];
      const m = 5 + Math.floor(rnd() * 40);
      for (let k = 0; k < m; k++) {
        const d = pool[Math.floor(rnd() * pool.length)]!;
        let c = pool[Math.floor(rnd() * pool.length)]!;
        if (c === d) c = pool[(pool.indexOf(d) + 1) % pool.length]!;
        es.push(
          edge(d, c, BigInt(1 + Math.floor(rnd() * 1e6)) * 10n ** 18n, 1 + Math.floor(rnd() * 90), {
            financed: rnd() < 0.1,
            confirmedAt: NOW - Math.floor(rnd() * 9 * DAY),
          }),
        );
      }
      const { plan } = applyAndCheck(es, firms);
      for (const c of plan.cycles) {
        expect(c.ids.length).toBeGreaterThanOrEqual(2);
        expect(new Set(c.firms).size).toBe(c.firms.length); // basit döngü
      }
      expect(plan.stats.grossAfter).toBeGreaterThanOrEqual(plan.stats.lowerBound);
    }
  });

  it("demo OSB verisi: değer-nötr ve ≥ %15 brüt azalma", () => {
    const { firms, edges } = demoDataset(NOW);
    const { plan } = applyAndCheck(edges, firms);
    expect(plan.cycles.length).toBeGreaterThan(0);
    expect(Number((plan.stats.netted * 1000n) / plan.stats.grossBefore)).toBeGreaterThanOrEqual(150);
  });
});

describe("calldata ve kontrat uyumu", () => {
  it("settleCycle calldata geri çözülebilir", () => {
    const c = { ids: [`0x${"1".padStart(64, "0")}`, `0x${"2".padStart(64, "0")}`] as Hex32[], amount: 5n, firms: [A, B], dueSpreadDays: 0 };
    const dec = decodeFunctionData({ abi: ledgerAbi, data: settleCalldata(c) });
    expect(dec.functionName).toBe("settleCycle");
    expect(dec.args).toEqual([c.ids, 5n]);
  });

  it("motor sabitleri OuroborosLedger.sol ile aynı", () => {
    const sol = readFileSync(new URL("../../contracts/src/l1/OuroborosLedger.sol", import.meta.url), "utf8");
    expect(sol).toMatch(/FRESHNESS_WINDOW\s*=\s*7 days/);
    expect(CHAIN_RULES.FRESHNESS_WINDOW).toBe(7 * DAY);
    expect(sol).toMatch(new RegExp(`MAX_CYCLE_LENGTH\\s*=\\s*${CHAIN_RULES.MAX_CYCLE_LENGTH}\\b`));
  });
});
