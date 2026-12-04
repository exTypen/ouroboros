import type { Address, Hex } from "viem";
import { signSession } from "./chain";

export type Session = { address: Address; ts: number; sig: Hex };
export const sessionMessage = (addr: string, ts: number) => `Ouroboros session\nAddress: ${addr.toLowerCase()}\nTime: ${ts}`;

export async function login(address: Address): Promise<Session> {
  const ts = Math.floor(Date.now() / 1000);
  return { address, ts, sig: await signSession(address, sessionMessage(address, ts)) };
}

export async function api<T>(path: string, s: Session): Promise<T> {
  const r = await fetch(path, { headers: { "x-ouroboros-address": s.address, "x-ouroboros-ts": String(s.ts), "x-ouroboros-sig": s.sig } });
  const j = await r.json();
  if (!r.ok) throw new Error(j.error ?? `HTTP ${r.status}`);
  return j as T;
}

export type Obligation = {
  id: Hex; debtor: Address; creditor: Address; amount: string; remaining: string; dueDate: number; confirmedAt: number;
  status: number; financed: boolean; frozenBy: Address; counterparty: Address; counterpartyLabel: string | null; debtorTier?: number;
};
export type Snapshot = {
  now: number; me: Address; isOperator: boolean; label: string | null;
  firm: { active: boolean; nettingOptIn: boolean; maxMaturityGapDays: number; riskTier: number; flag: number };
  balance: string; autoPayAllowance: string; gas: string;
  obligations: Obligation[];
  financing: Record<string, { status: number; advance: string; fee: string; commitment: Hex }>;
};
export type PlanCycle = { ids: Hex[]; amount: string; firms: string[]; dueSpreadDays: number; calldata: Hex; mine: { id: Hex; side: string }[] };
export type Plan = {
  cycles: PlanCycle[]; needsReconfirm: Hex[]; potential: null | { cycles: number; amount: string };
  stats: { grossBefore: string; grossAfter: string; netted: string; lowerBound: string; efficiencyBps: number; edges: number };
  graph: null | { nodes: { address: Address; label: string; eligible: boolean }[]; edges: { id: Hex; from: Address; to: Address; remaining: string; status: number; financed: boolean }[] };
};
