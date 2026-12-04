// Server side (API endpoints): reads the L1 with operator access, returns each company only its own data.
// Privacy model: the browser cannot read the L1 (eth_call/getLogs are closed on rpc-gate); reads go through this API with a signed session.
import { createPublicClient, http, parseAbiItem, verifyMessage, type Address, type Hex } from "viem";
import { readFileSync, existsSync } from "node:fs";
import registryAbi from "../src/abi/OuroborosRegistry.json" with { type: "json" };
import ledgerAbi from "../src/abi/OuroborosLedger.json" with { type: "json" };
import gatewayAbi from "../src/abi/OuroborosGateway.json" with { type: "json" };
import remoteAbi from "../src/abi/ERC20TokenRemote.json" with { type: "json" };
import { planNetting } from "./engine/planner.js";
import { settleCalldata } from "./engine/calldata.js";
import { Status, type Edge, type FirmPolicy } from "./engine/types.js";
import { deployments, type Deployments } from "./deployments.js";

const env = (k: string, d?: string) => process.env[k] ?? d ?? "";

export function cfg(): Deployments & { l1Rpc: string } {
  return { ...deployments(), l1Rpc: env("L1_RPC_URL") };
}

export function l1() {
  // JSON-RPC batch: rpc-gate rate-limits per HTTP request; 20 calls = 1 request.
  return createPublicClient({ transport: http(cfg().l1Rpc, { batch: { batchSize: 20, wait: 10 } }) });
}

/** Company names live in the API, not on chain (commercial privacy). Written by seed-demo.ts. */
export function labels(): Record<string, string> {
  const raw = env("FIRM_LABELS_JSON");
  if (raw) return JSON.parse(raw);
  const p = new URL("../data/firms.json", import.meta.url);
  return existsSync(p) ? JSON.parse(readFileSync(p, "utf8")) : {};
}

// ------------------------------------------------------------------ session

export const sessionMessage = (addr: string, ts: number) => `Ouroboros session\nAddress: ${addr.toLowerCase()}\nTime: ${ts}`;

/** Signed session: { address, ts, sig } from headers. Valid for 1 hour. */
export async function authenticate(h: Record<string, string | string[] | undefined>): Promise<Address> {
  const address = String(h["x-ouroboros-address"] ?? "") as Address;
  const ts = Number(h["x-ouroboros-ts"] ?? 0);
  const sig = String(h["x-ouroboros-sig"] ?? "") as Hex;
  if (!/^0x[0-9a-fA-F]{40}$/.test(address) || !sig) throw new HttpError(401, "no session");
  if (Math.abs(Date.now() / 1000 - ts) > 3600) throw new HttpError(401, "session expired");
  const ok = await verifyMessage({ address, message: sessionMessage(address, ts), signature: sig }).catch(() => false);
  if (!ok) throw new HttpError(401, "invalid signature");
  return address;
}

export class HttpError extends Error {
  constructor(public status: number, message: string) {
    super(message);
  }
}

// ------------------------------------------------------------------ chain reads

const recorded = parseAbiItem(
  "event ObligationRecorded(bytes32 indexed id, address indexed debtor, address indexed creditor, uint256 amount, uint64 dueDate, bool attested)",
);
const proposed = parseAbiItem(
  "event ObligationProposed(bytes32 indexed id, address indexed debtor, address indexed creditor, uint256 amount, uint64 dueDate)",
);

export type Obl = {
  id: Hex;
  debtor: Address;
  creditor: Address;
  amount: string;
  remaining: string;
  dueDate: number;
  confirmedAt: number;
  status: number;
  financed: boolean;
  frozenBy: Address;
};

/** All edges (operator view). On the small demo chain a log scan from block 0 is enough. */
export async function allObligations(filter?: { party?: Address }): Promise<Obl[]> {
  const c = l1();
  const { OuroborosLedger } = cfg().l1;
  const fromBlock = BigInt(cfg().l1.fromBlock ?? 0);
  const ids = new Set<Hex>();
  for (const event of [recorded, proposed]) {
    const args = filter?.party ? [{ debtor: filter.party }, { creditor: filter.party }] : [undefined];
    for (const a of args) {
      const logs = await c.getLogs({ address: OuroborosLedger, event, args: a as never, fromBlock, toBlock: "latest" });
      for (const l of logs) ids.add(l.args.id as Hex);
    }
  }
  const out: Obl[] = [];
  for (const id of ids) {
    const o = (await c.readContract({ address: OuroborosLedger, abi: ledgerAbi, functionName: "getObligation", args: [id] })) as {
      debtor: Address; creditor: Address; amount: bigint; remaining: bigint; dueDate: bigint; confirmedAt: bigint; status: number; financed: boolean; frozenBy: Address;
    };
    out.push({
      id, debtor: o.debtor, creditor: o.creditor, amount: o.amount.toString(), remaining: o.remaining.toString(),
      dueDate: Number(o.dueDate), confirmedAt: Number(o.confirmedAt), status: o.status, financed: o.financed, frozenBy: o.frozenBy,
    });
  }
  return out.sort((a, b) => a.dueDate - b.dueDate);
}

export async function firmPolicies(addrs: Address[]): Promise<FirmPolicy[]> {
  const c = l1();
  const { OuroborosRegistry } = cfg().l1;
  const res: FirmPolicy[] = [];
  for (const a of addrs) {
    const [eligible, gap] = await Promise.all([
      c.readContract({ address: OuroborosRegistry, abi: registryAbi, functionName: "isEligibleForNetting", args: [a] }),
      c.readContract({ address: OuroborosRegistry, abi: registryAbi, functionName: "maxGapOf", args: [a] }),
    ]);
    res.push({ address: a, eligible: eligible as boolean, maxGapDays: Number(gap), label: labels()[a.toLowerCase()] });
  }
  return res;
}

export async function firmSnapshot(me: Address) {
  const c = l1();
  const d = cfg().l1;
  const [firm, balance, allowance, gas, now] = await Promise.all([
    c.readContract({ address: d.OuroborosRegistry, abi: registryAbi, functionName: "firmOf", args: [me] }),
    c.readContract({ address: d.ERC20TokenRemote, abi: remoteAbi, functionName: "balanceOf", args: [me] }),
    c.readContract({ address: d.ERC20TokenRemote, abi: remoteAbi, functionName: "allowance", args: [me, d.OuroborosLedger] }),
    c.getBalance({ address: me }),
    c.getBlock().then((b) => Number(b.timestamp)),
  ]);
  const obls = await allObligations({ party: me });
  const L = labels();
  const tiers: Record<string, number> = {};
  for (const a of new Set(obls.map((o) => o.debtor.toLowerCase()))) {
    tiers[a] = Number(await c.readContract({ address: d.OuroborosRegistry, abi: registryAbi, functionName: "riskTierOf", args: [a as Address] }));
  }
  const financing: Record<string, { status: number; advance: string; fee: string; commitment: Hex }> = {};
  for (const o of obls.filter((o) => o.creditor.toLowerCase() === me.toLowerCase())) {
    const commitment = (await c.readContract({ address: d.OuroborosGateway, abi: gatewayAbi, functionName: "commitmentOf", args: [o.id] })) as Hex;
    if (/^0x0+$/.test(commitment)) continue;
    const f = (await c.readContract({ address: d.OuroborosGateway, abi: gatewayAbi, functionName: "financings", args: [commitment] })) as readonly unknown[];
    financing[o.id] = { commitment, advance: String(f[3]), fee: String(f[4]), status: Number(f[6]) };
  }
  return {
    now,
    me,
    isOperator: await isOperator(me),
    label: L[me.toLowerCase()] ?? null,
    firm: firm as { active: boolean; nettingOptIn: boolean; maxMaturityGapDays: number; riskTier: number; flag: number },
    balance: String(balance),
    autoPayAllowance: String(allowance),
    gas: String(gas),
    obligations: obls.map((o) => ({ ...o, counterparty: o.debtor.toLowerCase() === me.toLowerCase() ? o.creditor : o.debtor, counterpartyLabel: L[(o.debtor.toLowerCase() === me.toLowerCase() ? o.creditor : o.debtor).toLowerCase()] ?? null, debtorTier: tiers[o.debtor.toLowerCase()] ?? 0 })),
    financing,
  };
}

/** Netting plan. Company view: only cycles the company is part of; companies other than its direct
 *  counterparties are anonymized ("Company 3"). Operator view: the full graph. */
export async function nettingPlan(viewer: Address | "operator") {
  const obls = await allObligations();
  const parties = [...new Set(obls.flatMap((o) => [o.debtor, o.creditor]))] as Address[];
  const firms = await firmPolicies(parties);
  const now = await l1().getBlock().then((b) => Number(b.timestamp));
  const edges: Edge[] = obls.map((o) => ({
    id: o.id, debtor: o.debtor, creditor: o.creditor, remaining: BigInt(o.remaining), dueDate: o.dueDate,
    confirmedAt: o.confirmedAt, status: o.status as Status, financed: o.financed,
  }));
  const plan = planNetting(edges, firms, { now });
  const L = labels();
  const me = viewer === "operator" ? null : viewer.toLowerCase();
  // To show a company not opted into netting "what would close if you joined": recompute the plan treating it as eligible.
  let potential: { cycles: number; amount: string } | null = null;
  const mine = me ? firms.find((f) => f.address.toLowerCase() === me) : undefined;
  if (mine && !mine.eligible) {
    const alt = planNetting(edges, firms.map((f) => (f === mine ? { ...f, eligible: true, maxGapDays: f.maxGapDays || 30 } : f)), { now });
    const cs = alt.cycles.filter((c) => c.firms.some((f) => f.toLowerCase() === me));
    potential = { cycles: cs.length, amount: cs.reduce((a, c) => a + c.amount, 0n).toString() };
  }
  const neighbours = new Set(obls.filter((o) => me && (o.debtor.toLowerCase() === me || o.creditor.toLowerCase() === me)).flatMap((o) => [o.debtor.toLowerCase(), o.creditor.toLowerCase()]));
  const anon = new Map<string, string>();
  const name = (a: string) => {
    const k = a.toLowerCase();
    if (!me || neighbours.has(k)) return L[k] ?? `${a.slice(0, 6)}…${a.slice(-4)}`;
    if (!anon.has(k)) anon.set(k, `Company ${anon.size + 1}`);
    return anon.get(k)!;
  };
  const cycles = plan.cycles
    .filter((c) => !me || c.firms.some((f) => f.toLowerCase() === me))
    .map((c) => ({
      ids: c.ids, amount: c.amount.toString(), firms: c.firms.map(name), dueSpreadDays: c.dueSpreadDays, calldata: settleCalldata(c),
      mine: me ? obls.filter((o) => c.ids.includes(o.id) && (o.debtor.toLowerCase() === me || o.creditor.toLowerCase() === me)).map((o) => ({ id: o.id, side: o.debtor.toLowerCase() === me ? "payable" : "receivable" })) : [],
    }));
  const s = plan.stats;
  return {
    cycles,
    potential,
    needsReconfirm: me ? plan.needsReconfirm.filter((id) => obls.find((o) => o.id === id && o.creditor.toLowerCase() === me)) : plan.needsReconfirm,
    stats: { grossBefore: s.grossBefore.toString(), grossAfter: s.grossAfter.toString(), netted: s.netted.toString(), lowerBound: s.lowerBound.toString(), efficiencyBps: s.efficiencyBps, edges: s.edgesConsidered },
    graph: viewer === "operator" ? { nodes: firms.map((f) => ({ address: f.address, label: name(f.address), eligible: f.eligible })), edges: obls.filter((o) => o.status === Status.Active || o.status === Status.Frozen).map((o) => ({ id: o.id, from: o.debtor, to: o.creditor, remaining: o.remaining, status: o.status, financed: o.financed })) } : null,
  };
}

/** Operator = holder of ATTESTER_ROLE or DEFAULT_ADMIN_ROLE on the ledger. */
export async function isOperator(a: Address) {
  const c = l1();
  const { OuroborosLedger } = cfg().l1;
  const attester = (await c.readContract({ address: OuroborosLedger, abi: ledgerAbi, functionName: "ATTESTER_ROLE" })) as Hex;
  const [x, y] = await Promise.all([
    c.readContract({ address: OuroborosLedger, abi: ledgerAbi, functionName: "hasRole", args: [attester, a] }),
    c.readContract({ address: OuroborosLedger, abi: ledgerAbi, functionName: "hasRole", args: [`0x${"0".repeat(64)}`, a] }),
  ]);
  return Boolean(x || y);
}
