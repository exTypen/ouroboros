# Ouroboros

**One balance for businesses that invoice each other: Ouroboros settles circular trade debts without cash on a private Avalanche L1, and turns the remaining receivables into cash early from a public C-Chain financing pool.**

![Ouroboros overview screen](docs/assets/overview.webp)

---

## 1. At a glance

| | |
|---|---|
| **Event** | DeFi Hackathon · 4Vision × Team1 Türkiye · 2–5 Dec 2026 · Arkhaus İstanbul |
| **Challenge / track** | Payments & Stablecoins (also Real-World Assets: invoice receivables) |
| **Short description** | Businesses that sell to each other on credit are usually debtor and creditor at the same time, yet each one pays its debts in cash. Ouroboros keeps every firm's invoices on a permissioned Avalanche L1, finds closed debt cycles and settles them in one transaction with no cash moving. What is left can be sold early to a licensed financier pool on C-Chain over ICM/ICTT, which pays 90% of the invoice in seconds and sees only an amount, a due date and a risk tier. |
| **Repository** | https://github.com/exTypen/ouroboros |
| **Live demo** | https://ouroboros.extypen.me |
| **Demo video** | TODO: 2.5 minutes at most |
| **Pitch deck** | TODO: link, or "N/A" |
| **Network** | Own Avalanche L1 "Ouroboros L1" (chain ID 487731) + Avalanche Fuji C-Chain (43113) |
| **L1 bonus claimed** | Yes, see section 3.3 |
| **Tech stack** | Solidity 0.8, Foundry, OpenZeppelin, Avalanche ICM (Teleporter) + ICTT, Subnet-EVM precompiles, Circle USDC + CCTP, TypeScript, React, Vite, viem |
| **Team** | Yasir Kılınç, Berat Karaca, see [Team](#14-team) |
| **Status** | Working end to end on Fuji. Mocked parts: e-invoice (GİB) feed, KYB checks (section 13) |

## 2. Event partner technologies

**Partner(s) of this event:** Avalanche (main). DT Cloud and Boundless (supporters).

**Did you use the partner's products?** Yes: Avalanche. DT Cloud and Boundless were not used; the L1 validator and the web app run on our own AWS EC2 instance.

**What Avalanche does in this product:** The product is split across two chains on purpose. Who owes whom and how much is a trade secret, so the invoice graph lives on our own permissioned L1, where only allowlisted firms can send transactions and only our validator can read state. The money market has to be public and liquid, so the financing pool lives on C-Chain next to real USDC. ICM carries the financing request and its result between the chains, and ICTT moves the USDC advance into the firm's L1 balance and the repayment back to the pool.

**What you would lose on another EVM chain:**
- Privacy of the invoice graph. On a public chain every firm's suppliers, customers and volumes are readable by anyone. A private rollup would need its own bridge and messaging instead of native ICM/ICTT.
- Chain-level access control: TxAllowList, ContractDeployerAllowList and NativeMinter (our own gas token `ORB`, minted to firms at onboarding so they never need to buy AVAX).

| Partner | Product | What it does in your project | How central is it? |
|---|---|---|---|
| Avalanche | Own L1 (Subnet-EVM, ACP-77, validatorOnly + allowedNodes) | Private ledger of firms, invoices, netting and balances | Core |
| Avalanche | Subnet-EVM precompiles (TxAllowList, DeployerAllowList, NativeMinter, FeeManager, Warp) | Only KYB'd firms transact; firms get gas at onboarding | Core |
| Avalanche | ICM (Teleporter) + ICM relayer | Financing request L1 → C-Chain, pool decision C-Chain → L1 | Core |
| Avalanche | ICTT (ERC20TokenHome / ERC20TokenRemote) | USDC on C-Chain ↔ USDC.d balance on the L1; advances and repayments | Core |
| Avalanche | Fuji C-Chain | ERC-4626 financing pool next to Circle USDC | Core |
| Avalanche | Avalanche MCP server, platform-cli | Docs lookup and the L1 creation / conversion steps | Supporting |
| Circle | USDC on Fuji, CCTP V2 | Real test USDC (moved from Sepolia to Fuji with CCTP) | Supporting |

**Bonus tasks attempted:** L1 bonus (details in section 3.3).

## 3. Onchain deployments

### 3.1 Contracts

Note: the same deployer created both sets, so the L1 contracts share addresses with C-Chain contracts at the same nonce. Check the chain before reading an address.

| Network | Contract / purpose | Address | Explorer link | Verified source |
|---|---|---|---|---|
| Avalanche Fuji | `OuroborosPool`: ERC-4626 financing pool (LP-gated), decides financing requests | `0x8d5569b5685C47E586D89f4D0Ab2031d3C5205F4` | [Snowtrace](https://testnet.snowtrace.io/address/0x8d5569b5685C47E586D89f4D0Ab2031d3C5205F4) | Yes |
| Avalanche Fuji | `ERC20TokenHome` (ICTT): locks USDC that backs USDC.d on the L1 | `0xc599F6f65Ca1E262197fA5Ad08825704c862eD72` | [Snowtrace](https://testnet.snowtrace.io/address/0xc599F6f65Ca1E262197fA5Ad08825704c862eD72) | Yes |
| Avalanche Fuji | Circle test USDC (not ours, used as the stablecoin) | `0x5425890298aed601595a70AB815c96711a31Bc65` | [Snowtrace](https://testnet.snowtrace.io/address/0x5425890298aed601595a70AB815c96711a31Bc65) | Circle |
| Ouroboros L1 (487731) | `OuroborosRegistry`: firms, KYB status, risk tier, netting consent, allowlist + gas minting | `0x2bAc542EC7D084D7541100d845363428EE4fAcA9` | No public explorer (private L1), see 3.3 | No (no explorer) |
| Ouroboros L1 (487731) | `OuroborosLedger`: invoices, cycle netting, payments, disputes | `0xc599F6f65Ca1E262197fA5Ad08825704c862eD72` | see 3.3 | No (no explorer) |
| Ouroboros L1 (487731) | `OuroborosGateway`: sends financing requests over ICM, receives advances over ICTT | `0x8d5569b5685C47E586D89f4D0Ab2031d3C5205F4` | see 3.3 | No (no explorer) |
| Ouroboros L1 (487731) | `ERC20TokenRemote` (ICTT): `USDC.d`, the firm's single balance | `0x75A529991eF2327d059a71f9bD0eE5C2E8f4a139` | see 3.3 | No (no explorer) |

Deploy transactions:

| Contract | Network | Deploy tx |
|---|---|---|
| ERC20TokenHome | Fuji | [`0x4998…90ee`](https://testnet.snowtrace.io/tx/0x4998663548bf14267c846318b7dbf05ef0d84bf99f8b5142d77f58ea1f8890ee) |
| OuroborosPool | Fuji | [`0xfcad…2fb6`](https://testnet.snowtrace.io/tx/0xfcadaf29ed3c48c8cf2b74b2ee4eb9365e551072002d2a17e43b08d28e3c2fb6) |
| ERC20TokenRemote | L1 | `0xbfae17fdd038f3d9d7b8f604fd362e8b4816f511a0cc2661c9b77adcf99aaa16` |
| OuroborosRegistry | L1 | `0xcb458edbb9b1d6aec2ecdea522b45dc679e676a4375926a879ec934ac5819064` |
| OuroborosLedger | L1 | `0x23ab36a889132acbd8f1ae25d22f543514cd1ef9a2159dafced435e6ddbee158` |
| OuroborosGateway | L1 | `0x48f075ed544d71631e0d44e06a3d3ceb4351cb4f57bab050d940b1e933be17db` |

### 3.2 Transactions the demo shows

| What happens | Network | Explorer link |
|---|---|---|
| A firm is onboarded (KYB'd, allowlisted, gas minted) | L1 | `0xde58aee68dc5eff3fd2ee311dc45ccfc1327ecccfa82e1753e020a5e9b826754` |
| A 3-firm debt cycle is netted in one transaction (`settleCycle`) | L1 | `0x467a57311123879b0ee54df3527df3d2fd8e95f14b1b5646eab5750290efe227` |
| A firm requests early payment on an invoice (ICM message to the pool) | L1 | `0xd6aa1f266ceca2846b1a81f4bc9e68775eb748e101b66cdb088d6f827980bf67` |
| The pool approves and sends the 90% advance over ICTT | Fuji | [`0x002f…1a6d`](https://testnet.snowtrace.io/tx/0x002f652a450eb12cf965ca3d983d5be64f5f7ad98caa8b477388d6c704471a6d) |
| A debtor pays an invoice from its single balance | L1 | `0x4ee7ef1a49a5ad341e0f7c66eb5bcc20009790d0a8d638b756b850aafa52123c` |
| A financier deposits USDC into the pool | Fuji | [`0xdb5b…7ea6`](https://testnet.snowtrace.io/tx/0xdb5b78a399be29891b691dbf1fb3812814edd6d620fc21dd6310cf7da5727ea6) |
| A financier withdraws from the pool | Fuji | [`0xc2ab…ec46`](https://testnet.snowtrace.io/tx/0xc2ab62c996b25b01a4fa86cc7011b80872f929bd6249ad9c12acb7a44cd0ec46) |

L1 transactions can be checked with `eth_getTransactionReceipt` through the jury RPC URL in 3.3.

### 3.3 Own Avalanche L1

| | |
|---|---|
| **Name / chain ID** | Ouroboros L1 · EVM chain ID `487731` · Subnet `2ZGZwPA14mB9ap2rKFxDAK2tr4n3pYZuNPHcaq2NUV9NM7qo5c` · Blockchain `23Zx6p8sooLBKAiBgyh8jnUR4LuZviE1jzZGY11qVcaKesPaf9` (Fuji) |
| **RPC URL** | `https://ouroboros.extypen.me/v/lPkwRPe-7o4Y6Zn06BSd7brFt9CfMot-` (jury token). The node's own RPC is closed; this token-gated proxy (`rpc-gate/`) allows read methods plus receipts for the transactions in `hackathon.json`. |
| **Explorer** | None. The L1 is private (`validatorOnly`); a public explorer would defeat the purpose. `hackathon.json` lists the jury RPC URL in the explorer field; verify through it. |
| **Gas token, validators, allowlists** | Gas token `ORB`, minted to each firm at onboarding by `NativeMinter`. One validator (`NodeID-JhtqFNsjbQDD51tCeqVKcoDjgDDbDotHC`) on our AWS EC2 instance, plus the ICM relayer as an allowed node. `validatorOnly` with `allowedNodes`; `TxAllowList` and `ContractDeployerAllowList` limit transactions and deployments to the operator and KYB'd firms. |
| **Why not C-Chain** | The invoice graph (which firm buys from which, how much, when it pays) is commercially sensitive. On C-Chain anyone could read it. The L1 keeps it readable only by our validator, lets only KYB'd firms transact, and pays gas in our own token. The financing pool stays on C-Chain where USDC and financiers are; only a salted commitment, an amount, a due date and a risk tier cross over ICM. |

## 4. Built at the event

- **First commit of the project:** 2026-12-04 11:10 +03:00 (`96e40ec`), after kickoff on 2026-12-02 19:00 Istanbul. The three commits before it are the event template.
- **Open-source libraries / starter kits:**
  - [OpenZeppelin Contracts](https://github.com/OpenZeppelin/openzeppelin-contracts)
  - [ava-labs/icm-contracts](https://github.com/ava-labs/icm-contracts) (Teleporter, ICTT `ERC20TokenHome` / `ERC20TokenRemote`)
  - [icm-relayer](https://github.com/ava-labs/icm-services), [avalanchego](https://github.com/ava-labs/avalanchego) / Subnet-EVM
  - Foundry `forge-std`
  - React, Vite, viem
  - lucide-react
  - Geist fonts
- **How you used AI:** Claude Code (Anthropic) with the Avalanche MCP server. We used it for the architecture, the Solidity contracts and their tests, the netting engine, the L1 genesis and deployment scripts, the AWS setup, the frontend and this documentation. It also ran the end-to-end UI tests in a headless browser. The team reviewed and directed every step.

---

## 5. Problem

Businesses that sell to each other on credit are almost always debtor and creditor at the same time. Firm A owes B 300 for raw material, B owes C 400, and C owes A 500. Each one has to find cash to pay its own debt on the due date, although all three could cancel 300 out of each debt and nobody would pay anything.

Today this does not happen, for three reasons:
- No firm sees the whole chain.
- Firms will not share their customer and supplier lists with each other.
- There is no neutral party that can cancel the debts on everyone's books at once.

The second problem is waiting. A 90-day receivable does not pay this week's salaries. Factoring exists but means paperwork, days of waiting and a bank relationship that small firms often do not have.

## 6. Solution

![Netting screen](docs/assets/cycle.webp)

Ouroboros is a shared, private ledger of trade invoices with one balance per firm.

1. **Onboarding.** An operator KYB's a firm, gives it a risk tier and adds it to the L1. The firm gets gas, so it never needs AVAX.
2. **Invoices.** Commercial e-invoices accepted by the buyer are recorded on the L1 by the operator's attester key. Only the invoice number's hash goes on chain. Firms can also propose an invoice, which counts only after the buyer accepts it.
3. **Netting.** A firm opts in to netting and sets how far apart due dates may be. The engine finds closed cycles of debt among opted-in firms. One `settleCycle` transaction subtracts the same amount from every invoice in the cycle. It is value-neutral: no cash moves and no firm's net position changes.
4. **Paying.** What is not netted is paid from the firm's single USDC.d balance, which is topped up from C-Chain over ICTT. A firm can pay early, or let anyone trigger payment on the due date against an allowance it controls.
5. **Early payment.** A firm can sell a receivable instead of waiting.
   - The request goes to the C-Chain pool over ICM. The pool sees a salted commitment, the face amount, the due date and the buyer's risk tier, not the names.
   - The pool decides by rule: tier priced, tenor ≤ 120 days, liquidity, utilization cap.
   - If approved, 90% of the invoice arrives in the firm's balance over ICTT in a few seconds (3 s in our test).
   - At maturity the buyer pays the pool, the pool keeps the advance plus the discount fee, and the rest goes to the firm.
   - If the buyer defaults, the loss is the pool's. This is non-recourse factoring.
6. **Financiers.** Only KYB'd financiers can deposit USDC into the ERC-4626 pool. Their shares grow with discount fees and fall with defaults.

**What makes it different:**
- It combines multilateral netting with invoice financing in one place. Netting first removes the debt that never needed cash; financing covers the rest.
- Privacy by architecture: the invoice graph never leaves the permissioned L1, and the public pool only prices anonymized claims.

**Business model:** Not implemented in the contracts yet. The plan:
- a subscription per firm for the ledger and netting;
- a small protocol share of the discount fee paid to the pool.

The operator role fits an industry association, a bank or a supply-chain anchor company that already has the firms as members.

## 7. Demo

| | |
|---|---|
| ![Balance and cash flow](docs/assets/balance.webp) | ![Early payment offers](docs/assets/offers.webp) |
| Single balance, upcoming payments and projected balance | Early payment offers: what you get now, the cost, what is left at maturity |
| ![Netting cycle](docs/assets/cycle.webp) | ![Operator debt graph](docs/assets/graph.webp) |
| A netting cycle with before/after per invoice | Operator view: who owes whom (only the operator sees the whole graph) |

**How to try it:**
1. Open https://ouroboros.extypen.me and click "Open app".
2. Connect a wallet. Any wallet can sign in, but only registered firm wallets see data. TODO: decide how judges get a demo firm wallet (e.g. we register their address on request).
3. On **Overview** you see the firm's balance, the top suggestion and the items that need attention.
4. On **Netting**, click "Run netting" on a cycle: the invoices in it shrink in one transaction.
5. On **Early payment**, click "Get advance" on an offer: the advance arrives in a few seconds and the request shows its ICM/ICTT steps.

Never put real secrets or private keys here: demo firm keys are not in the repo.

## 8. Architecture

```mermaid
flowchart LR
    User([Firm / financier / operator]) --> Web[Web app\nReact + viem]
    Web --> Wallet[Browser wallet]
    Web --> API[API server\nsession-scoped reads]
    API --> Gate[rpc-gate\ntoken + method filter]
    Wallet --> Gate
    Gate --> L1[(Ouroboros L1\nRegistry · Ledger · Gateway · USDC.d)]
    Wallet --> C[(Fuji C-Chain\nOuroborosPool · TokenHome · USDC)]
    L1 <-- ICM / ICTT via relayer --> C
    Engine[Netting engine\nTypeScript] --> API
```

**Components**

| Component | Responsibility | Tech |
|---|---|---|
| `OuroborosRegistry` (L1) | Firms, KYB status, risk tier, netting consent, flags; allowlists the firm and mints gas | Solidity, Subnet-EVM precompiles |
| `OuroborosLedger` (L1) | Invoices (obligations), freshness re-confirmation, disputes, cycle netting, payments, defaults | Solidity |
| `OuroborosGateway` (L1) | Sends financing requests over ICM, receives advances over ICTT, repays the pool | Solidity, Teleporter, ICTT |
| `OuroborosPool` (C-Chain) | ERC-4626 pool; rule-based financing decisions, exposure caps, write-offs | Solidity, OpenZeppelin |
| ICTT Home / Remote | USDC on C-Chain ↔ USDC.d on the L1, always 1:1 | ava-labs icm-contracts |
| Netting engine (`engine/`) | Finds cycles with the same rules the contract checks and builds `settleCycle` calldata | TypeScript |
| API server (`web/server`) | Signed-session reads: a firm sees only its own invoices and the cycles it is in | Node, viem |
| rpc-gate (`rpc-gate/`) | The only public door to the L1: per-token method allowlists, rate limits, log stripping | Node, no dependencies |
| Ops (`ops/`) | avalanchego, icm-relayer, rpc-gate, web as hardened systemd services behind Caddy; health check; EBS snapshots | AWS EC2, systemd, Caddy |

**Key flows:**
- **Early payment.**
  1. A firm calls `Gateway.requestFinancing(invoice, salt)`.
  2. The ledger locks the invoice (out of netting, cannot be financed twice) and the gateway sends an ICM message to the pool with a commitment, face amount, due date and tier.
  3. The relayer delivers it.
  4. The pool checks tier, tenor, liquidity and utilization, then sends the advance with ICTT `sendAndCall` to the gateway, which credits the firm's USDC.d balance.
  5. At maturity the debtor's payment goes through the gateway back to the pool over ICTT, and the remainder goes to the firm.
- **Netting.** The engine finds a cycle A→B→C→A. Anyone may call `settleCycle(ids, amount)`. The contract rechecks every rule: closed cycle, all firms opted in and unflagged, every invoice active, unfinanced, re-confirmed within 7 days, within the due-date gap. It then subtracts `amount` from each edge.

**Design decisions:**
- **Two chains, not one.** Privacy for the graph, public liquidity for the money; ICM/ICTT is the narrow bridge between them.
- **Netting is permissionless but value-neutral.** All safety checks live on chain, so the engine is an untrusted helper and a bug in it cannot move money.
- **Financing is non-recourse and rule-based.** No human approves an advance; the pool's risk parameters are on chain and the pool takes the default risk.

### 8.1 Security and risks

| Risk | Applies? | How it is handled | Test |
|---|---|---|---|
| Reentrancy | Yes | `nonReentrant` on every function that moves funds (`settleCycle`, `payDue`, `payEarly`, pool deposit/withdraw, ICM/ICTT receivers); checks-effects-interactions | `invariant_LedgerHoldsNoFunds`, `test_CancelledWhileAdvanceInFlight_RefundsPool` |
| Oracle manipulation / stale prices | Partly | No price oracle. The "oracle" is the invoice attester; only the `ATTESTER` role can record commercial invoices, and creditors must re-confirm within 7 days or the invoice is skipped by netting | `test_Attest_RevertNotAttester`, `test_SettleCycle_RevertStaleEdge` |
| Liquidation / insolvency / bad debt | Yes | Defaults are written off against LP shares. Exposure is capped by advance rate 90%, tenor ≤ 120 days, max utilization, per-request and per-network caps | `test_Default_WritesOffToLPs`, `test_PoolRejectsLiquidityAndUtilization`, `test_PoolRejectsLongTenor_Unassigns` |
| Access control (admin, upgrade, pause) | Yes | OpenZeppelin `AccessControl` roles (onboarder, attester, flagger, arbiter, risk, LP). Cross-chain messages are accepted only from the configured chain and contract. No upgradeable proxies | `test_Gateway_RejectsSpoofedMessages`, `test_Pool_RejectsSpoofedMessages`, `test_Ledger_GatewayHooksOnlyGateway`, `test_Registry_OnlyOnboarderAndGapLimit` |
| Decimals and rounding | Yes | USDC.d copies USDC's 6 decimals; the fee rounds up in the pool's favour; netting subtracts the same integer from every edge | `testFuzz_SettleCycle_NetNeutral`, `invariant_NettingIsValueNeutral` |
| Front-running / MEV | Low | The L1 is permissioned and private. On C-Chain the pool only acts on ICM messages; a financing request cannot be front-run for profit. Double financing is blocked | `test_FinancedEdge_ExcludedFromNetting_AndNoDoubleFinancing` |
| First-depositor / share inflation (vaults) | Yes | ERC-4626 virtual share offset of 6 decimals; deposits LP-gated | `test_InflationAttack_Unprofitable`, `test_LPGating_DepositAndShareTransfer` |

**Static analysis:** Not run.

## 9. Tech stack

| Layer | Technology | Why this choice |
|---|---|---|
| Contracts | Solidity 0.8, Foundry, OpenZeppelin, ava-labs icm-contracts | Audited building blocks for roles, ERC-4626 and the ICTT bridge; fuzz and invariant tests in Foundry |
| Frontend | React 18, Vite, viem, lucide-react | Small bundle, direct contract calls from the wallet |
| Backend / indexing | Node API server (esbuild bundle), Routescan logs API for C-Chain history | Session-scoped reads keep other firms' data out of the browser; the public Fuji RPC caps `eth_getLogs` at 100 blocks |
| Oracles / data | Operator attester key (stand-in for the GİB e-invoice feed) | See section 13 |
| AI / ML | N/A | The product has no AI component |
| Blockchain | Own Avalanche L1 (Subnet-EVM) + Fuji C-Chain, ICM relayer, platform-cli | See section 2 |

## 10. AI and agents

N/A: the product has no AI component. (AI was used to build it, see section 4.)

## 11. Getting started

**Prerequisites:**
- Node.js 22+ and Foundry.
- A wallet with Fuji test AVAX from https://build.avax.network/console/primary-network/faucet.
- Fuji USDC from https://faucet.circle.com.
- Running your own L1 also needs avalanchego, platform-cli and the icm-relayer; see `README-DEV.md` and `ops/README.md`.

```bash
git clone https://github.com/exTypen/ouroboros
cd ouroboros
cp .env.example .env   # then add your own keys
cd contracts && ./setup-deps.sh && forge build && forge test
cd ../engine && npm ci && npm test
cd ../web && npm ci && npm run dev:api & npm run dev
```

**Environment variables:** values stay in your own `.env`, which is never committed.

| Variable | Required | What it is for |
|---|---|---|
| `FUJI_RPC_URL` | Yes | Fuji RPC endpoint |
| `DEPLOYER_PK` | Only to deploy | Fuji/L1 deployer key (test funds only) |
| `TELEPORTER_REGISTRY_C` | Only to deploy | TeleporterRegistry address on C-Chain |
| `ATTESTER` | Only to deploy | Address allowed to record commercial invoices |
| `FALLBACK_C` | No | ICTT fallback recipient on C-Chain |
| `C_DEPLOYMENTS` | Only for the web build | Path to the C-Chain deployment JSON |
| `RPC_GATE_CONFIG` | Only for rpc-gate | Token hashes and method allowlists |
| `FIRM_LABELS_JSON` | No | Firm names shown by the API (names are not on chain) |
| `SEED_OPERATOR_PK` | Only for demo seed | Operator key used by `npm run seed` |
| `SEED_BUDGET_USDC` | No | USDC the seed may spend (default 40) |
| `STABLE` | No | Stablecoin on C-Chain (default: Circle Fuji USDC) |
| `SEED_OWNER`, `SEED_OWNER_LABEL` | No | A real wallet that replaces one demo firm in the seed and gets the operator roles |

**Tests:**
- `forge test`: 47 tests in total.
  - Unit tests for registry, ledger and netting.
  - The financing flow with mocked ICM/ICTT.
  - Fuzzing of netting neutrality.
  - Invariants: double entry, aggregates match edges, netting is value-neutral, the ledger holds no funds.
- `npm test` in `engine/`: 10 tests of the cycle planner.
- `rpc-gate/smoke.sh`: 20 role checks (jury, wallet, operator) against the live L1, all passing.
- The UI flow was also tested end to end on Fuji with a headless browser: 8/8 flows passed.

## 12. Project structure

```text
.
├── contracts/      Foundry: src/l1 (Registry, Ledger, Gateway), src/cchain (Pool), tests, Deploy.s.sol, deployments/
├── engine/         netting engine (TypeScript): finds cycles, builds settleCycle calldata
├── web/            React app, API server (web/server), demo seed, firm labels
├── rpc-gate/       token-gated, method-filtered JSON-RPC proxy in front of the L1
├── relayer/        ICM relayer identity and config example
├── l1/             L1 genesis (precompiles, allowlists)
├── ops/            EC2 provisioning, systemd units, Caddyfile, deploy script, health check
├── docs/assets/    screenshots
└── hackathon.json  facts for the jury and the judge tool
```

## 13. What works, what does not

| Feature | Status | Notes |
|---|---|---|
| Own L1 with allowlists, own gas token, private state | ✅ Working | On Fuji, one validator on AWS |
| Firm onboarding (allowlist + gas mint) | ✅ Working | |
| Invoice records, buyer acceptance, re-confirmation, disputes | ✅ Working | |
| Cycle netting | ✅ Working | Tested from the UI on Fuji |
| Single balance top-up C-Chain → L1 (ICTT) | ✅ Working | |
| Early payment L1 → C-Chain → L1 (ICM + ICTT) | ✅ Working | Advance arrives in ~3–5 s |
| Financier pool deposit / withdraw | ✅ Working | LP-gated |
| Real USDC | ✅ Working | Circle Fuji USDC, moved from Sepolia with CCTP; demo amounts are small |
| Repayment at maturity to the pool | 🟡 Partial | Contracts and tests done; no financed invoice has matured on Fuji yet |
| Automatic due-date payment / scheduled netting | 🟡 Partial | Anyone can trigger them; no keeper bot runs yet, the UI buttons do it |
| e-Invoice (GİB) acceptance feed | 🧪 Mocked | The operator's attester key records invoices by hand |
| KYB | 🧪 Mocked | The operator approves an address; no document check |
| Risk tiers and pricing | 🧪 Mocked | Tier set by hand; pool APRs (35–75% a year by tier) are demo values |

**Known limitations:**
- One validator. If the EC2 instance goes down, the L1 stops until it comes back. Health checks and EBS snapshots are in place. The validator set cannot be changed: the ValidatorManager contract the L1 was converted with did not deploy, so adding validators would need a new conversion. Topping up the validator's balance still works.
- A public explorer is deliberately absent.

**Next steps:**
- Connect to a GİB e-invoice integrator for the acceptance feed.
- Add a keeper for maturities and scheduled netting.
- Risk scoring from on-network payment history.
- A senior/junior pool, with a licensed financier as first-loss.
- More validators run by consortium members.

## 14. Team

| Name | Role in this project | GitHub | Contact (X / LinkedIn) |
|---|---|---|---|
| Yasir Kılınç | Developer | [exTypen](https://github.com/exTypen) | [X](https://x.com/exTypenn) · [LinkedIn](https://www.linkedin.com/in/yasir-k%C4%B1l%C4%B1n%C3%A7-94316115b/) |
| Berat Karaca | Product | TODO | [X](https://x.com/caesar0sum) · [LinkedIn](https://www.linkedin.com/in/mustafaberatkaraca/) |

**After the hackathon:** TODO

## 15. Anything else

**Privacy model in one table**

| Information | The firm | Its counterparty | Other firms | Financier | Public |
|---|---|---|---|---|---|
| Invoice amount and due date | Yes | Yes | No | Only what it financed (no names) | No |
| Who owes whom | Own relations | Shared relation | No | No | No |
| Firm name and tax ID | Yes | Yes | No | Only the risk tier | No |
| Pool size and deals | Yes | Yes | Yes | Yes | Yes |

The operator sees the whole graph.

## 16. License

MIT, see [LICENSE](LICENSE).

---

<sub>Built at the DeFi Hackathon by 4Vision × Team1 Türkiye. Started from the DeFi Hackathon template, based on the <a href="https://github.com/Team1-Turkiye/hackathon-template">Team1 Türkiye hackathon template</a>.</sub>
