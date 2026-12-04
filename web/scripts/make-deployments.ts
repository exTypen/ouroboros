// contracts/deployments/{cchain,l1}-*.json çıktılarından web/deployments.json üretir (adresler elle yazılmaz).
//   C_DEPLOYMENTS=../contracts/deployments/cchain-43113.json L1_DEPLOYMENTS=../contracts/deployments/l1-<id>.json \
//   L1_WALLET_RPC=https://<alan>/v/<wallet-token> npx tsx scripts/make-deployments.ts
import { readFileSync, writeFileSync } from "node:fs";

const c = JSON.parse(readFileSync(process.env.C_DEPLOYMENTS!, "utf8"));
const l = JSON.parse(readFileSync(process.env.L1_DEPLOYMENTS!, "utf8"));
const fuji = Number(c.chainId) === 43113;
const out = {
  c: {
    chainId: Number(c.chainId), blockchainID: c.blockchainID,
    rpc: process.env.C_RPC ?? (fuji ? "https://api.avax-test.network/ext/bc/C/rpc" : "http://127.0.0.1:9650/ext/bc/C/rpc"),
    explorer: process.env.C_EXPLORER ?? (fuji ? "https://testnet.snowtrace.io" : "http://localhost"),
    Stable: c.Stable, stableDecimals: Number(c.stableDecimals), stableSymbol: c.stableSymbol, ERC20TokenHome: c.ERC20TokenHome, OuroborosPool: c.OuroborosPool,
  },
  l1: {
    chainId: Number(l.chainId), blockchainID: l.blockchainID, name: process.env.L1_NAME ?? "Ouroboros L1",
    walletRpc: process.env.L1_WALLET_RPC!, explorer: process.env.L1_EXPLORER || undefined, fromBlock: Number(process.env.L1_FROM_BLOCK ?? 0),
    ERC20TokenRemote: l.ERC20TokenRemote, OuroborosRegistry: l.OuroborosRegistry, OuroborosLedger: l.OuroborosLedger, OuroborosGateway: l.OuroborosGateway,
  },
};
if (!out.l1.walletRpc) throw new Error("L1_WALLET_RPC gerekli (rpc-gate wallet rolü URL'i)");
writeFileSync(new URL("../deployments.json", import.meta.url), JSON.stringify(out, null, 2));
console.log("web/deployments.json yazıldı");
