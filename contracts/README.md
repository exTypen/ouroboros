# contracts/

Ouroboros contracts (Foundry). Setup: `./setup-deps.sh && forge build && forge test` (47 tests).

| Contract | Chain | Role |
|---|---|---|
| `src/l1/OuroborosRegistry.sol` | Ouroboros L1 | Firms (KYB), TxAllowList + NativeMinter hooks, netting consent, risk tier, flags |
| `src/l1/OuroborosLedger.sol` | Ouroboros L1 | Invoice obligations, multilateral netting (`settleCycle`), payment at maturity, disputes, default |
| `src/l1/OuroborosGateway.sol` | Ouroboros L1 | Early-payment request (ICM), advance (ICTT), holdback, repayment |
| `src/cchain/OuroborosPool.sol` | C-Chain | ERC-4626 financier pool, rule-based financing decision |
| `src/shared/OuroborosMessages.sol` | both | ICM/ICTT message format |

ICTT uses the official `ERC20TokenHome` / `ERC20TokenRemote` from ava-labs/icm-contracts. The stablecoin is Circle's Fuji USDC. Deploying: `script/Deploy.s.sol` (`--skip-simulation` is required; see `README-DEV.md` at the root).

Comments inside the deployed sources are left as deployed so the verified source on the explorer stays reproducible from this repo.
