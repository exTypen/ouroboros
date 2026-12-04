import { writeFileSync, mkdirSync } from "node:fs";
import { encodeAbiParameters } from "viem";
import { planNetting } from "./planner.js";
import { demoDataset } from "./demo-data.js";

/**
 * Motorun demo planını Foundry testine fikstür olarak yazar (contracts/test/fixtures/demo-plan.hex).
 * OuroborosEngineFixture.t.sol bu planı gerçek OuroborosLedger üzerinde yürütür: motor ↔ kontrat çapraz doğrulama.
 */
const NOW = 1_800_000_000;
const { firms, edges, invoices } = demoDataset(NOW);
const plan = planNetting(edges, firms, { now: NOW });
const idx = new Map(edges.map((e, i) => [e.id, BigInt(i)]));
const rem = new Map(edges.map((e) => [e.id, e.remaining]));
for (const c of plan.cycles) for (const id of c.ids) rem.set(id, rem.get(id)! - c.amount);

const hex = encodeAbiParameters(
  [
    { type: "uint256" }, // firma sayısı
    { type: "uint256[4][]" }, // kenar: [borçlu idx, alacaklı idx, tutar, vade gün]
    { type: "uint256[][]" }, // döngüler (kenar indeksleri)
    { type: "uint256[]" }, // döngü tutarları
    { type: "uint256[]" }, // beklenen kalanlar
  ],
  [
    BigInt(firms.length),
    invoices.map((v, i) => [BigInt(v[0]), BigInt(v[1]), edges[i]!.remaining, BigInt(v[3])] as const),
    plan.cycles.map((c) => c.ids.map((id) => idx.get(id)!)),
    plan.cycles.map((c) => c.amount),
    edges.map((e) => rem.get(e.id)!),
  ],
);
mkdirSync(new URL("../../contracts/test/fixtures/", import.meta.url), { recursive: true });
writeFileSync(new URL("../../contracts/test/fixtures/demo-plan.hex", import.meta.url), hex);
console.log(`fixture: ${plan.cycles.length} döngü, ${edges.length} kenar`);
