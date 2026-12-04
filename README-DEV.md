# Ouroboros — developer notes

The jury-facing description is in `README.md`. This file is for working on the code.

## Layout

| Folder | What is in it |
|---|---|
| `contracts/` | Foundry project. `src/l1` (Registry, Ledger, Gateway), `src/cchain` (Pool), `src/shared` (message format, precompile interfaces), `script/Deploy.s.sol`, `test/`, `deployments/` (deploy outputs) |
| `engine/` | Netting engine (TypeScript): finds cycles with the contract's rules and builds `settleCycle` calldata |
| `web/` | React app (`src/`), API endpoints (`api/`, served by `server/index.ts`), shared server code (`lib/`), demo seed and deployment scripts (`scripts/`) |
| `rpc-gate/` | Token-gated, method-filtered JSON-RPC proxy in front of the L1 (no dependencies) |
| `relayer/` | Fixed relayer identity (`make-identity.sh`) and a Fuji config example |
| `l1/` | L1 genesis |
| `ops/` | EC2 provisioning, systemd units, Caddy, health check, web deploy script (see `ops/README.md`) |

## Commands

```bash
cd contracts && ./setup-deps.sh && forge build && forge test     # 47 tests
cd engine && npm ci && npm test && npm run demo                   # 10 tests + demo plan
cd engine && npx tsx src/export-fixture.ts                        # writes the engine plan as a Foundry fixture
cd web && npm ci && npm run dev:api & npm run dev                 # API on :8787, UI on :5173
```

## Deploying (Fuji + Ouroboros L1)

```bash
set -a; source .env; set +a; cd contracts
forge script script/Deploy.s.sol:DeployCChain --rpc-url fuji         --broadcast --skip-simulation --slow --verify
forge script script/Deploy.s.sol:DeployL1     --rpc-url ouroboros_l1 --broadcast --skip-simulation --slow
forge script script/Deploy.s.sol:WireCChain   --rpc-url fuji         --broadcast --skip-simulation
```

- `--skip-simulation` is required. Foundry's local EVM has no Avalanche precompiles: the ICTT constructor calls the Warp precompile. The script stubs them in simulation; the real transactions run against the real precompiles.
- The stablecoin is Circle's Fuji USDC (`0x5425890298aed601595a70AB815c96711a31Bc65`, 6 decimals) unless `STABLE` is set.
- Outputs go to `deployments/cchain-<chainId>.json` and `deployments/l1-<chainId>.json`. Copy every address into README 3.1 and `hackathon.json` → `deployments`, with the deploy tx from `broadcast/`.

Pitfalls:
- With TxAllowList on, the Teleporter deployer `0x618FEdD9A45a8C456812ecAAE70C671c6249DfaC` and the relayer address must be allowlisted in genesis.
- `validatorOnly` cuts off the relayer: add the relayer's NodeID to `allowedNodes` (`relayer/make-identity.sh`).
- USDC.d on the L1 only comes from the bridge: firm balances are topped up from C-Chain with ICTT `send`.

## rpc-gate

Three token roles:

| Role | Who | Can do |
|---|---|---|
| `verifier` | The jury (URL in `hackathon.json`) | Chain basics, code, block headers; receipts only for the transactions in the manifest |
| `wallet` | The browser wallet (public) | Send transactions, read nonces and receipts; logs and tx lists are stripped |
| `operator` | The API server only | Full reads, high rate limit |

```bash
node rpc-gate/server.mjs --new-token                                   # prints a token and its sha256
node rpc-gate/from-manifest.mjs hackathon.json <sha256> > config.json  # jury allowlist from the manifest
rpc-gate/smoke.sh <listedTx> <otherTx> <ledger>                        # 20 role checks against a live L1
```

## Web

```bash
cd web && npm ci
# 1) addresses come from the deploy outputs (never typed by hand)
C_DEPLOYMENTS=../contracts/deployments/cchain-43113.json L1_DEPLOYMENTS=../contracts/deployments/l1-487731.json \
  L1_WALLET_RPC=https://<host>/v/<wallet-token> npm run deployments
# 2) demo data: 10 firms, 24 invoices, LP pool. USDC cannot be minted: the seed spends SEED_BUDGET_USDC
#    (default 40) from the operator's Fuji USDC (faucet.circle.com), half to the pool, the rest bridged to the firms.
#    SEED_OWNER=<address> puts a real wallet in place of one demo firm and gives it the operator roles.
SEED_OPERATOR_PK=<operator key> L1_RPC_URL=<operator rpc-gate URL> npm run seed
# 3) local run
L1_RPC_URL=https://<host>/v/<operator-token> npm run dev:api & npm run dev
# 4) production: ops/deploy-web.sh (see ops/README.md)
```

Privacy model: the browser cannot read the L1. A firm signs a session and gets only its own invoices and the cycles it is in from `/api/me` and `/api/plan`; firms it has no direct relation with appear as "Company 1", "Company 2". The operator (`ATTESTER` / `ADMIN`) sees the whole graph through `/api/operator`. Firm names are not on chain; they come from `FIRM_LABELS_JSON`.

`web/lib/engine/` is a copy of the engine (`npm run sync-engine`).
