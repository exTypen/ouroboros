# Ouroboros — geliştirici notları

Bu paket hackathon şablonunun fork'una eklenecek kodu içerir. Şablonun `README.md` ve `hackathon.json`'u
yerinde kalır; bölüm numaraları değişmez. Taslaklar: `hackathon.draft.json` ve plan dokümanı (Bölüm 5–11).

## Dizinler

| Dizin | İçerik |
|---|---|
| `contracts/` | Foundry projesi. `src/l1` (Registry, Ledger, Gateway), `src/cchain` (Pool; MockTRY yalnızca testlerde, Fuji'de stabil coin Circle test USDC `0x5425890298aed601595a70AB815c96711a31Bc65`, 6 ondalık), `src/shared` (mesaj formatı, precompile arayüzleri), `script/Deploy.s.sol`, `test/` |
| `engine/` | Mahsup motoru (TypeScript): döngü bulur, kontrat kurallarını birebir uygular, `settleCycle` calldata üretir |
| `rpc-gate/` | Jüri/operatör için token'lı, metot-kısıtlı JSON-RPC vekili (bağımlılıksız Node) |
| `relayer/` | Relayer sabit kimliği (`make-identity.sh`) ve Fuji yapılandırma örneği |
| `l1/` | L1 genesis şablonu (precompile'lar + ICM için gerekli allowlist) |
| `smoke/` | Yerel Avalanche ağında koşturulan smoke testleri ve sonuç çıktıları |
| `web/` | Arayüz (Vite + React + viem) + Vercel API (`web/api`), demo seed betiği, Playwright arayüz testi, ekran görüntüleri |

## Komutlar

```bash
# kontratlar
cd contracts && ./setup-deps.sh && forge build && forge test          # 48 test
# motor
cd engine && npm ci && npm test && npm run demo                        # 10 test + demo planı
npx tsx src/export-fixture.ts                                          # motor planını Foundry fikstürüne yazar
# jüri kapısı
node rpc-gate/server.mjs --new-token
node rpc-gate/from-manifest.mjs hackathon.json <sha256> > rpc-gate/config.json
RPC_GATE_CONFIG=rpc-gate/config.json node rpc-gate/server.mjs
```

## Dağıtım (Fuji + Ouroboros L1)

```bash
set -a; source .env; set +a; cd contracts
forge script script/Deploy.s.sol:DeployCChain --rpc-url fuji --broadcast --skip-simulation --slow --verify
forge script script/Deploy.s.sol:DeployL1    --rpc-url ouroboros_l1 --broadcast --skip-simulation --slow
forge script script/Deploy.s.sol:WireCChain  --rpc-url fuji --broadcast --skip-simulation
```

`--skip-simulation` zorunlu: Foundry'nin yerel EVM'inde Avalanche precompile'ları yoktur (ICTT kurucusu Warp
precompile'ını çağırır). Betik simülasyonda bunları taklit eder; gerçek tx'ler zincirde gerçek precompile'larla çalışır.
Çıktılar `deployments/cchain-<chainId>.json` ve `deployments/l1-<chainId>.json`. Her adresi README 3.1 ve
`hackathon.json` → `deployments`'a, deploy tx'ini `broadcast/` klasöründen alarak yazın.

## Yerel ağda yeniden üretmek

Avalanche CLI ile yerel ağ + `ouroboros` L1 (genesis: `l1/genesis.template.json`, admin = ewoq) + ICM + relayer kurulduktan sonra:

```bash
export LOCAL_EWOQ_PK=<Avalanche yerel test anahtarı>
smoke/l1_precompiles.sh
smoke/e2e_local.sh
rpc-gate/smoke.sh <demoTx> <başkaTx> <ledger>
```

Sonuç dosyaları (`smoke/result_*.txt`) gece yerel ağda alınan gerçek çıktılardır.

## Bilinen tuzaklar

- TxAllowList açıkken Teleporter deployer `0x618FEdD9A45a8C456812ecAAE70C671c6249DfaC` ve relayer adresi genesis'te izinli olmalı.
- `validatorOnly` relayer'ı keser; relayer NodeID'si `allowedNodes`'a eklenmeli (`relayer/make-identity.sh`).
- L1 USDC.d arzı yalnızca köprüden gelir: firmaların tek bakiyesi C-Chain'den ICTT `send` ile yüklenir.
- `check-submission.mjs` L1 deploy tx makbuzlarını da ister; jüri token allowlist'i manifestten üretilir.

## Arayüz (web/)

```bash
cd web && npm ci
# 1) adresler: kontrat dağıtım çıktılarından (elle yazmayın)
C_DEPLOYMENTS=../contracts/deployments/cchain-43113.json L1_DEPLOYMENTS=../contracts/deployments/l1-<id>.json \
  L1_WALLET_RPC=https://<alan>/v/<wallet-token> npm run deployments
# 2) demo verisi: 10 firma, 24 fatura (0,18–7,40 USDC), LP havuzu (operatör anahtarıyla; firma anahtarları data/demo-keys.json — gitignore'da)
#    USDC basılamaz: deployer'ın faucet.circle.com'dan aldığı bakiyeden SEED_BUDGET_USDC (vars. 40) harcanır,
#    yarısı havuza LP, kalanı firmalara eşit köprülenir; bakiye bütçeden azsa betik başta durur.
SEED_OPERATOR_PK=$DEPLOYER_PK L1_RPC_URL=<operatör L1 RPC> [SEED_BUDGET_USDC=40] npm run seed
# 3) yerelde: API + arayüz
L1_RPC_URL=https://<alan>/v/<operator-token> npm run dev:api & npm run dev
# 4) Vercel: kök dizin = web/, ortam değişkenleri L1_RPC_URL (operatör token'lı rpc-gate URL'i) ve
#    FIRM_LABELS_JSON (data/firms.json içeriği; firma adları zincirde değil API'de durur)
```

rpc-gate'te üç token gerekir: `verifier` (jüri, hackathon.json), `wallet` (arayüzdeki cüzdan; herkese açık,
yanıtlardan log ve tx listesi temizlenir), `operator` (yalnızca Vercel API'de, sunucu tarafı; `ratePerMinute` yüksek).

Gizlilik modeli: tarayıcı L1'i okuyamaz. Firma, imzalı oturumla `/api/me` ve `/api/plan`'dan yalnızca kendi
faturalarını ve içinde olduğu döngüleri görür; doğrudan karşı tarafı olmayan firmalar "Firma 1" diye anonimleşir.
Operatör (`ATTESTER`/`ADMIN`) tüm grafiği görür.

Arayüz testi (yerel ağ + seed sonrası): `scripts/e2e/test-wallet.ts` (yalnızca test: anahtarla imzalayan
EIP-1193 köprüsü) + `python3 scripts/e2e/ui_flow.py <çıktı-dizini> "<firma adı>"` → 8 adım: giriş, panel, faturalar,
mahsup tx, erken ödeme (ICM → havuz → ICTT avans arayüzde), finansör, operatör erişim reddi, operatör grafiği.
Ekran görüntüleri: `web/screenshots/`.

Bilinen: `web/lib/engine/` motorun kopyasıdır (`npm run sync-engine`); Vercel'de `api/` fonksiyonları Node
çalışma zamanında `.js` uzantılı göreli import kullanır — ilk dağıtımda `/api/health` ile kontrol edin.
