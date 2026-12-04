// Browser-side chain access: writes are signed with the company's own wallet.
// The wallet reaches the L1 via rpc-gate's "wallet" role (sends txs, reads receipts; cannot read business data).
import { createPublicClient, createWalletClient, custom, defineChain, http, type Abi, type Address, type Hex } from "viem";
import dep from "../deployments.json";
import type { Deployments } from "../lib/deployments";

export const D = dep as unknown as Deployments;

export const l1Chain = defineChain({
  id: D.l1.chainId,
  name: D.l1.name,
  nativeCurrency: { name: "Ouroboros Gas", symbol: "ORB", decimals: 18 },
  rpcUrls: { default: { http: [D.l1.walletRpc] } },
  blockExplorers: D.l1.explorer ? { default: { name: "Ouroboros", url: D.l1.explorer } } : undefined,
});
export const cChain = defineChain({
  id: D.c.chainId,
  name: D.c.chainId === 43113 ? "Avalanche Fuji" : "C-Chain",
  nativeCurrency: { name: "Avalanche", symbol: "AVAX", decimals: 18 },
  rpcUrls: { default: { http: [D.c.rpc] } },
  blockExplorers: { default: { name: "Snowtrace", url: D.c.explorer } },
});

export const pubC = createPublicClient({ chain: cChain, transport: http() });
export const pubL1 = createPublicClient({ chain: l1Chain, transport: http() });

type Eth = { request: (a: { method: string; params?: unknown[] }) => Promise<unknown> };
const eth = (): Eth => {
  const e = (window as unknown as { ethereum?: Eth }).ethereum;
  if (!e) throw new Error("No wallet found in the browser (install MetaMask or Core).");
  return e;
};

export async function connect(): Promise<Address> {
  const [a] = (await eth().request({ method: "eth_requestAccounts" })) as Address[];
  return a!;
}

async function ensureChain(which: "l1" | "c") {
  const chain = which === "l1" ? l1Chain : cChain;
  const hex = `0x${chain.id.toString(16)}`;
  if ((await eth().request({ method: "eth_chainId" })) === hex) return;
  try {
    await eth().request({ method: "wallet_switchEthereumChain", params: [{ chainId: hex }] });
  } catch (e) {
    if ((e as { code?: number }).code !== 4902) throw e;
    await eth().request({
      method: "wallet_addEthereumChain",
      params: [{ chainId: hex, chainName: chain.name, nativeCurrency: chain.nativeCurrency, rpcUrls: chain.rpcUrls.default.http, blockExplorerUrls: chain.blockExplorers ? [chain.blockExplorers.default.url] : undefined }],
    });
  }
}

export type TxResult = { hash: Hex; chain: "l1" | "c"; url: string | null };

/** A single contract write: switch chain, sign, wait for the receipt. */
export async function write(which: "l1" | "c", address: Address, abi: Abi | readonly unknown[], functionName: string, args: unknown[]): Promise<TxResult> {
  await ensureChain(which);
  const chain = which === "l1" ? l1Chain : cChain;
  const [account] = (await eth().request({ method: "eth_accounts" })) as Address[];
  const w = createWalletClient({ account: account!, chain, transport: custom(eth()) });
  const hash = await w.writeContract({ address, abi: abi as Abi, functionName, args, chain } as never);
  const pub = which === "l1" ? pubL1 : pubC;
  // checkReplacement off: rpc-gate's wallet role does not serve eth_getTransactionByHash (so others' calldata cannot leak).
  const r = await pub.waitForTransactionReceipt({ hash, checkReplacement: false, pollingInterval: 1000, timeout: 120_000 });
  if (r.status !== "success") throw new Error("Transaction reverted");
  return { hash, chain: which, url: chain.blockExplorers ? `${chain.blockExplorers.default.url}/tx/${hash}` : null };
}

export async function signSession(address: Address, message: string): Promise<Hex> {
  return (await eth().request({ method: "personal_sign", params: [message, address] })) as Hex;
}
