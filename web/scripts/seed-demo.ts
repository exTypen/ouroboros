// Demo verisi: kurgusal tekstil tedarik ağı (engine/demo-data ile aynı 10 firma, 24 fatura) zincire yüklenir.
//   SEED_OPERATOR_PK=0x..  L1_RPC_URL=..  [C_RPC_URL=..]  [SEED_BUDGET_USDC=40]  [SEED_OWNER=0x.. [SEED_OWNER_LABEL=Yıldız İplik]]
//   npx tsx scripts/seed-demo.ts
// SEED_OWNER: gerçek bir cüzdan (ör. sunum yapanın MetaMask'ı) SEED_OWNER_LABEL firmasının yerine geçer ve operatör
// rollerini alır. Anahtarı bizde olmadığı için o firmanın mahsup politikası ve otomatik ödeme onayı arayüzden imzalanır.
// Operatör = registry ONBOARDER + ledger ATTESTER + havuz LP (Deploy.s.sol bunları deployer'a verir).
// Stabil coin basılamaz (Fuji'de Circle test USDC): bütçe operatörün kendi USDC bakiyesinden harcanır,
// yarısı havuza LP, kalanı firmalara eşit ICTT köprü bakiyesi.
// Firma anahtarları data/demo-keys.json'a yazılır (GİTİGNORE'DA; yalnızca test ağı). Etiketler data/firms.json'a.
import { createPublicClient, createWalletClient, defineChain, erc20Abi, formatUnits, http, keccak256, maxUint256, parseUnits, toHex, type Address, type Hex } from "viem";
import { generatePrivateKey, privateKeyToAccount } from "viem/accounts";
import { existsSync, readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { deployments } from "../lib/deployments.js";
import { DEMO_FIRMS, demoInvoices } from "../lib/demo.js";
import registryAbi from "../src/abi/OuroborosRegistry.json" with { type: "json" };
import ledgerAbi from "../src/abi/OuroborosLedger.json" with { type: "json" };
import remoteAbi from "../src/abi/ERC20TokenRemote.json" with { type: "json" };
import homeAbi from "../src/abi/ERC20TokenHome.json" with { type: "json" };
import poolAbi from "../src/abi/OuroborosPool.json" with { type: "json" };

const d = deployments();
const opPk = process.env.SEED_OPERATOR_PK as Hex;
if (!opPk) throw new Error("SEED_OPERATOR_PK gerekli");
const op = privateKeyToAccount(opPk);
const l1Chain = defineChain({ id: d.l1.chainId, name: d.l1.name, nativeCurrency: { name: "ORB", symbol: "ORB", decimals: 18 }, rpcUrls: { default: { http: [process.env.L1_RPC_URL!] } } });
const cChain = defineChain({ id: d.c.chainId, name: "C-Chain", nativeCurrency: { name: "AVAX", symbol: "AVAX", decimals: 18 }, rpcUrls: { default: { http: [process.env.C_RPC_URL ?? d.c.rpc] } } });
const L = createPublicClient({ chain: l1Chain, transport: http() });
const C = createPublicClient({ chain: cChain, transport: http() });
const wL = (pk: Hex) => createWalletClient({ account: privateKeyToAccount(pk), chain: l1Chain, transport: http() });
const wC = createWalletClient({ account: op, chain: cChain, transport: http() });

async function tx(client: ReturnType<typeof createPublicClient>, hash: Hex, what: string) {
  const r = await client.waitForTransactionReceipt({ hash });
  if (r.status !== "success") throw new Error(`${what} başarısız: ${hash}`);
  console.log(`  ✓ ${what}  ${hash}`);
  return r;
}

const usd = (x: bigint) => `${formatUnits(x, d.c.stableDecimals)} ${d.c.stableSymbol}`;
const budget = parseUnits(process.env.SEED_BUDGET_USDC ?? "40", d.c.stableDecimals);
const lp = budget / 2n;
const perFirm = (budget - lp) / BigInt(DEMO_FIRMS.length);
const have = await C.readContract({ address: d.c.Stable, abi: erc20Abi, functionName: "balanceOf", args: [op.address] });
if (have < budget) throw new Error(`${op.address} bakiyesi ${usd(have)} < SEED_BUDGET_USDC ${usd(budget)}. faucet.circle.com'dan (Avalanche Fuji) yükleyin veya bütçeyi düşürün.`);
console.log(`bütçe ${usd(budget)}: havuz ${usd(lp)}, firma başına ${usd(perFirm)} (bakiye ${usd(have)})`);

mkdirSync(new URL("../data/", import.meta.url), { recursive: true });
const keysPath = new URL("../data/demo-keys.json", import.meta.url);
const keys: Record<string, Hex> = existsSync(keysPath) ? JSON.parse(readFileSync(keysPath, "utf8")) : {};
for (const f of DEMO_FIRMS) keys[f.label] ??= generatePrivateKey();
writeFileSync(keysPath, JSON.stringify(keys, null, 2));
const owner = process.env.SEED_OWNER as Address | undefined;
const ownerLabel = process.env.SEED_OWNER_LABEL ?? DEMO_FIRMS[0]!.label;
if (owner && !/^0x[0-9a-fA-F]{40}$/.test(owner)) throw new Error("SEED_OWNER geçersiz adres");
if (owner && !DEMO_FIRMS.some((f) => f.label === ownerLabel)) throw new Error(`SEED_OWNER_LABEL bilinmiyor: ${ownerLabel}`);
const firms = DEMO_FIRMS.map((f) =>
  owner && f.label === ownerLabel
    ? { ...f, pk: undefined, address: owner }
    : { ...f, pk: keys[f.label]!, address: privateKeyToAccount(keys[f.label]!).address },
);
writeFileSync(new URL("../data/firms.json", import.meta.url), JSON.stringify(Object.fromEntries(firms.map((f) => [f.address.toLowerCase(), f.label])), null, 2));

console.log("1) onboarding + mahsup politikası");
for (const f of firms) {
  const firm = (await L.readContract({ address: d.l1.OuroborosRegistry, abi: registryAbi, functionName: "firmOf", args: [f.address] })) as { active: boolean };
  if (!firm.active) await tx(L, await wL(opPk).writeContract({ address: d.l1.OuroborosRegistry, abi: registryAbi, functionName: "onboard", args: [f.address, keccak256(toHex(`VKN-${f.label}`)), f.tier] }), `onboard ${f.label}`);
  if (!f.pk) continue; // sahip cüzdanı: arayüzden kendisi imzalar
  await tx(L, await wL(f.pk).writeContract({ address: d.l1.OuroborosRegistry, abi: registryAbi, functionName: "setNettingPolicy", args: [true, 30] }), `politika ${f.label}`);
  await tx(L, await wL(f.pk).writeContract({ address: d.l1.ERC20TokenRemote, abi: remoteAbi, functionName: "approve", args: [d.l1.OuroborosLedger, maxUint256] }), `otomatik ödeme ${f.label}`);
}

if (owner) {
  console.log(`1b) operatör rolleri → ${owner} (${ownerLabel})`);
  const grants: [Address, unknown, string][] = [
    [d.l1.OuroborosRegistry, registryAbi, "DEFAULT_ADMIN_ROLE"], [d.l1.OuroborosRegistry, registryAbi, "ONBOARDER_ROLE"], [d.l1.OuroborosRegistry, registryAbi, "FLAGGER_ROLE"],
    [d.l1.OuroborosLedger, ledgerAbi, "DEFAULT_ADMIN_ROLE"], [d.l1.OuroborosLedger, ledgerAbi, "ATTESTER_ROLE"], [d.l1.OuroborosLedger, ledgerAbi, "ARBITER_ROLE"],
  ];
  for (const [address, abi, role] of grants) {
    const r = role === "DEFAULT_ADMIN_ROLE" ? (`0x${"0".repeat(64)}` as Hex) : ((await L.readContract({ address, abi: abi as never, functionName: role })) as Hex);
    if (await L.readContract({ address, abi: abi as never, functionName: "hasRole", args: [r, owner] })) continue;
    await tx(L, await wL(opPk).writeContract({ address, abi: abi as never, functionName: "grantRole", args: [r, owner] }), `${role} @ ${address.slice(0, 10)}`);
  }
  // operatör işlemleri (KYB, fatura kaydı, mahsup) için ORB gazı; onboard yalnızca 1 ORB verir
  if ((await L.getBalance({ address: owner })) < parseUnits("10", 18))
    await tx(L, await wL(opPk).sendTransaction({ to: owner, value: parseUnits("50", 18) }), "50 ORB gaz");
}

console.log(`2) ${d.c.stableSymbol}: operatör bakiyesinden havuza LP olarak yatır, firmalara ICTT ile köprüle`);
await tx(C, await wC.writeContract({ address: d.c.Stable, abi: erc20Abi, functionName: "approve", args: [d.c.OuroborosPool, lp] }), "havuz onayı");
await tx(C, await wC.writeContract({ address: d.c.OuroborosPool, abi: poolAbi, functionName: "deposit", args: [lp, op.address] }), "LP yatırımı");
await tx(C, await wC.writeContract({ address: d.c.Stable, abi: erc20Abi, functionName: "approve", args: [d.c.ERC20TokenHome, perFirm * BigInt(firms.length)] }), "köprü onayı");
for (const f of firms) {
  await tx(C, await wC.writeContract({
    address: d.c.ERC20TokenHome, abi: homeAbi, functionName: "send",
    args: [{ destinationBlockchainID: d.l1.blockchainID, destinationTokenTransferrerAddress: d.l1.ERC20TokenRemote, recipient: f.address, primaryFeeTokenAddress: d.c.Stable, primaryFee: 0n, secondaryFee: 0n, requiredGasLimit: 250_000n, multiHopFallback: "0x0000000000000000000000000000000000000000" }, perFirm],
  }), `köprü → ${f.label}`);
}

console.log("3) e-Fatura kayıtları (operatör = demo oracle)");
const now = Number((await L.getBlock()).timestamp);
for (const inv of demoInvoices()) {
  const id = keccak256(toHex(inv.ettn));
  const o = (await L.readContract({ address: d.l1.OuroborosLedger, abi: ledgerAbi, functionName: "getObligation", args: [id] })) as { status: number };
  if (o.status !== 0) continue;
  await tx(L, await wL(opPk).writeContract({
    address: d.l1.OuroborosLedger, abi: ledgerAbi, functionName: "attestInvoice",
    args: [id, firms[inv.debtor]!.address, firms[inv.creditor]!.address, parseUnits(inv.amountUsdc, d.c.stableDecimals), BigInt(now + inv.dueDays * 86400)],
  }), `${inv.ettn} ${firms[inv.debtor]!.label} → ${firms[inv.creditor]!.label} ${inv.amountUsdc} ${d.c.stableSymbol}`);
}

console.log("4) köprü teslimatı bekleniyor (relayer)");
for (const f of firms) {
  for (let i = 0; i < 60; i++) {
    const b = (await L.readContract({ address: d.l1.ERC20TokenRemote, abi: remoteAbi, functionName: "balanceOf", args: [f.address] })) as bigint;
    if (b >= perFirm) break;
    await new Promise((r) => setTimeout(r, 1000));
    if (i === 59) throw new Error(`${f.label} bakiyesi gelmedi`);
  }
}
console.log("tamam: 10 firma, 24 fatura, havuz dolu. Firma anahtarları: web/data/demo-keys.json (MetaMask'a içe aktarılabilir).");
if (owner) console.log(`${ownerLabel} = ${owner}: arayüzde "Tek bakiye" → "Mahsuba katıl" ve "Otomatik ödeme" adımlarını kendi cüzdanınla imzala.`);
