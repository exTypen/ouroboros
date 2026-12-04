// hackathon.json'dan jüri token'ının tx allowlist'ini üretir: L1'deki tüm deployTx + demoTransactions.
// check-submission.mjs bu tx'lerin makbuzlarını ister; listede olmayan tx jüriye kapalı kalır.
//   node from-manifest.mjs ../hackathon.json <verifier-token-sha256> > config.json
import { readFileSync } from "node:fs";
const [, , manifestPath, verifierSha, operatorSha] = process.argv;
const m = JSON.parse(readFileSync(manifestPath, "utf8"));
const L1 = Number(m.l1?.chainId);
const txs = [
  ...(m.deployments ?? []).filter((d) => Number(d.chainId) === L1).map((d) => d.deployTx),
  ...(m.demoTransactions ?? []).filter((t) => Number(t.chainId) === L1).map((t) => t.txHash),
].filter(Boolean);
const tokens = [{ sha256: verifierSha, role: "verifier", label: "jury", txAllowlist: [...new Set(txs)] }];
if (operatorSha) tokens.push({ sha256: operatorSha, role: "operator", label: "ops" });
console.log(JSON.stringify({ upstream: process.env.L1_UPSTREAM ?? "http://127.0.0.1:9650/ext/bc/<blockchainID>/rpc", port: 8545, tokens }, null, 2));
