# contracts/

Ouroboros kontratları (Foundry). Kurulum: `./setup-deps.sh && forge build && forge test` (48 test).

| Kontrat | Zincir | Görev |
|---|---|---|
| `src/l1/OuroborosRegistry.sol` | Ouroboros L1 | Firma kaydı (KYB), TxAllowList + NativeMinter bağlantısı, mahsup politikası, risk sınıfı, bayraklar |
| `src/l1/OuroborosLedger.sol` | Ouroboros L1 | Fatura borçları, çok taraflı mahsup (`settleCycle`), vadede ödeme, uyuşmazlık, temerrüt |
| `src/l1/OuroborosGateway.sol` | Ouroboros L1 | Finansman talebi (ICM), avans alımı (ICTT), holdback, geri ödeme |
| `src/cchain/OuroborosPool.sol` | C-Chain | ERC-4626 finansör havuzu, otomatik kredi kararı |
| `src/cchain/MockTRY.sol` | C-Chain | Test TL'si (mock) |
| `src/shared/OuroborosMessages.sol` | ikisi | ICM/ICTT mesaj formatı |

ICTT için resmi `ERC20TokenHome` / `ERC20TokenRemote` (ava-labs/icm-contracts) kullanılır. Dağıtım:
`script/Deploy.s.sol` (`--skip-simulation` zorunlu; ayrıntı kök dizindeki `README-DEV.md`).
