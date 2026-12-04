import type { Address, Hex } from "viem";
import dep from "../deployments.json" with { type: "json" };

/** web/deployments.json: contracts/deployments/*.json çıktılarından seed betiği üretir (veya elle). */
export type Deployments = {
  c: { chainId: number; blockchainID: Hex; rpc: string; explorer: string; Stable: Address; stableDecimals: number; stableSymbol: string; ERC20TokenHome: Address; OuroborosPool: Address };
  l1: { chainId: number; blockchainID: Hex; name: string; walletRpc: string; explorer?: string; fromBlock?: number; ERC20TokenRemote: Address; OuroborosRegistry: Address; OuroborosLedger: Address; OuroborosGateway: Address };
};

export const deployments = (): Deployments => dep as unknown as Deployments;
