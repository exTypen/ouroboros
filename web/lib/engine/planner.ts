import { CHAIN_RULES, Status, type Address, type Cycle, type Edge, type FirmPolicy, type Hex32, type Plan, type PlanOptions } from "./types.js";
import { lc, validateCycle } from "./validate.js";

/**
 * Mahsup planlayıcı (açgözlü döngü iptali).
 *
 * 1. Uygun kenarları süz: Active, finanse edilmemiş, taze, borçlu ve alacaklı mahsuba açık.
 *    Taze olmayanlar `needsReconfirm` listesine (uygulama alacaklıdan tek tıkla teyit ister).
 * 2. Kenarları kalan tutara göre büyükten küçüğe dolaş; her kenar için alacaklıdan borçluya geri dönen,
 *    en fazla L-1 adımlık, vade penceresi kuralını sağlayan ve darboğazı en büyük olan yolu DFS ile ara.
 * 3. Bulunan döngünün darboğazı kadar her kenardan düş (yerel kalan tutarlarda), döngüyü kaydet, tekrarla.
 * 4. Her döngü, kontratın kontrollerini birebir taklit eden `validateCycle`'dan geçer.
 *
 * Mahsup değer-nötrdür: her firmada giren ve çıkan aynı tutarda azalır, net pozisyon değişmez.
 * Optimal (MTCS / min-cost flow) çözüm yol haritasında; açgözlü yöntem küçük OSB grafiklerinde yeterli.
 */
export function planNetting(edgesIn: Edge[], firmsIn: FirmPolicy[], opts: PlanOptions): Plan {
  const now = opts.now;
  const L = Math.min(opts.maxCycleLength ?? CHAIN_RULES.MAX_CYCLE_LENGTH, CHAIN_RULES.MAX_CYCLE_LENGTH);
  const minAmount = opts.minAmount ?? 1n;
  let budget = opts.searchBudget ?? 200_000;

  const firms = new Map<Address, FirmPolicy>(firmsIn.map((f) => [lc(f.address), f]));
  const allEdges = new Map<Hex32, Edge>(edgesIn.map((e) => [e.id, e]));
  const eligible = (a: Address) => firms.get(lc(a))?.eligible === true;

  const needsReconfirm: Hex32[] = [];
  const usable: Edge[] = [];
  for (const e of edgesIn) {
    if (e.status !== Status.Active || e.financed || e.remaining <= 0n) continue;
    if (!eligible(e.debtor) || !eligible(e.creditor)) continue;
    if (now - e.confirmedAt > CHAIN_RULES.FRESHNESS_WINDOW) {
      needsReconfirm.push(e.id);
      continue;
    }
    usable.push(e);
  }

  // yerel kalan tutarlar (planlama sırasında azalır)
  const rem = new Map<Hex32, bigint>(usable.map((e) => [e.id, e.remaining]));
  const out = new Map<Address, Edge[]>();
  for (const e of usable) {
    const k = lc(e.debtor);
    if (!out.has(k)) out.set(k, []);
    out.get(k)!.push(e);
  }
  for (const list of out.values()) list.sort((a, b) => cmpBig(b.remaining, a.remaining));
  const gapOf = (a: Address) => firms.get(lc(a))!.maxGapDays * 86400;

  const cycles: Cycle[] = [];
  const order = [...usable].sort((a, b) => cmpBig(b.remaining, a.remaining));

  let progress = true;
  while (progress && budget > 0) {
    progress = false;
    for (const start of order) {
      if ((rem.get(start.id) ?? 0n) < minAmount) continue;
      const best = findBestCycle(start);
      if (!best) continue;
      const cyc: Cycle = {
        ids: best.path.map((e) => e.id),
        amount: best.bottleneck,
        firms: best.path.map((e) => e.debtor),
        dueSpreadDays: (Math.max(...best.path.map((e) => e.dueDate)) - Math.min(...best.path.map((e) => e.dueDate))) / 86400,
      };
      // zincirin göreceği durum: kalan tutar = yerel kalan
      const view = new Map(allEdges);
      for (const e of best.path) view.set(e.id, { ...e, remaining: rem.get(e.id)! });
      const v = validateCycle(cyc, view, firms, now);
      if (!v.ok) throw new Error(`planner bug: üretilen döngü geçersiz (${v.error})`);
      for (const e of best.path) rem.set(e.id, rem.get(e.id)! - best.bottleneck);
      cycles.push(cyc);
      progress = true;
    }
  }

  return { cycles, needsReconfirm, stats: computeStats(usable, rem, cycles) };

  // ------------------------------------------------------------------ DFS
  function findBestCycle(start: Edge): { path: Edge[]; bottleneck: bigint } | null {
    const target = lc(start.debtor);
    let best: { path: Edge[]; bottleneck: bigint } | null = null;
    const path: Edge[] = [start];
    const usedEdges = new Set<Hex32>([start.id]);
    const visited = new Set<Address>([target, lc(start.creditor)]);

    const dfs = (node: Address, bottleneck: bigint, minDue: number, maxDue: number, minGap: number) => {
      if (--budget <= 0) return;
      if (best && bottleneck <= best.bottleneck) return; // daha iyi olamaz
      if (node === target) {
        if (path.length >= CHAIN_RULES.MIN_CYCLE_LENGTH) best = { path: [...path], bottleneck };
        return;
      }
      if (path.length >= L) return;
      for (const e of out.get(node) ?? []) {
        if (usedEdges.has(e.id)) continue;
        const r = rem.get(e.id)!;
        if (r < minAmount) continue;
        const nMin = Math.min(minDue, e.dueDate);
        const nMax = Math.max(maxDue, e.dueDate);
        const nGap = Math.min(minGap, gapOf(e.debtor));
        if (nMax - nMin > nGap) continue; // vade penceresi kuralı (kontratla aynı)
        // Yalnızca basit döngü: her firma bir kez. Kontrat 8'li figüre izin verir ama kullanıcıya
        // "A → B → C → A" diye anlatılabilir olması için basit döngüler tercih edilir (her kapalı yürüyüş
        // basit döngülere ayrışır; mahsup edilebilir tutar değişmez).
        const nxt = lc(e.creditor);
        if (nxt !== target && visited.has(nxt)) continue;
        usedEdges.add(e.id);
        visited.add(nxt);
        path.push(e);
        dfs(nxt, r < bottleneck ? r : bottleneck, nMin, nMax, nGap);
        path.pop();
        visited.delete(nxt);
        usedEdges.delete(e.id);
      }
    };
    dfs(lc(start.creditor), rem.get(start.id)!, start.dueDate, start.dueDate, gapOf(start.debtor));
    return best;
  }
}

export function computeStats(usable: Edge[], remAfter: Map<Hex32, bigint>, cycles: Cycle[]) {
  let grossBefore = 0n;
  let grossAfter = 0n;
  const net = new Map<Address, bigint>();
  for (const e of usable) {
    grossBefore += e.remaining;
    grossAfter += remAfter.get(e.id) ?? e.remaining;
    net.set(lc(e.creditor), (net.get(lc(e.creditor)) ?? 0n) + e.remaining);
    net.set(lc(e.debtor), (net.get(lc(e.debtor)) ?? 0n) - e.remaining);
  }
  let lowerBound = 0n;
  for (const v of net.values()) if (v > 0n) lowerBound += v;
  const netted = cycles.reduce((s, c) => s + c.amount * BigInt(c.ids.length), 0n);
  const reducible = grossBefore - lowerBound;
  const efficiencyBps = reducible > 0n ? Number((netted * 10_000n) / reducible) : 0;
  return { edgesConsidered: usable.length, grossBefore, grossAfter, netted, lowerBound, efficiencyBps };
}

/** Bir firmanın net pozisyonu (alacak - borç) — mahsup öncesi/sonrası karşılaştırma için. */
export function netPositions(edges: Edge[], rem?: Map<Hex32, bigint>): Map<Address, bigint> {
  const m = new Map<Address, bigint>();
  for (const e of edges) {
    if (e.status !== Status.Active && e.status !== Status.Frozen) continue;
    const r = rem?.get(e.id) ?? e.remaining;
    m.set(lc(e.creditor), (m.get(lc(e.creditor)) ?? 0n) + r);
    m.set(lc(e.debtor), (m.get(lc(e.debtor)) ?? 0n) - r);
  }
  return m;
}

function cmpBig(a: bigint, b: bigint) {
  return a > b ? 1 : a < b ? -1 : 0;
}
