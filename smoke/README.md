# smoke/

Yerel Avalanche ağında (avalanchego 1.15.3: C-Chain + kendi L1 + ICM relayer) koşturulan testler ve **gerçek çıktıları**.

| Betik | Sonuç dosyası | Ne gösteriyor |
|---|---|---|
| `l1_precompiles.sh` | `result_l1_precompiles.txt` | TxAllowList, DeployerAllowList, NativeMinter, FeeManager, RewardManager |
| `e2e_local.sh` | `result_e2e_local.txt` (gizlilik açık), `result_e2e_local_default.txt` (varsayılan) | Gerçek ICM + ICTT ile onboarding → köprü → finansman → geri ödeme → mahsup → KYB iptali (21/21) |
| — | `result_privacy_validatorOnly.txt` | Varsayılan L1'de veri sızıyor; `validatorOnly` relayer'ı kırıyor; `allowedNodes` ile ikisi birden çözülüyor |
| `../rpc-gate/smoke.sh` | `result_rpc_gate.txt` | Jüri / cüzdan / operatör rolleri (20/20) |

Not: Bu çıktılar proje adı henüz "Döngü" iken alındı. Kontratlar o zaman `DonguRegistry`, `DonguLedger`… adını
taşıyordu, yerel L1'in adı `dongu`, gaz token'ı `DNG` idi. Yeniden adlandırma yalnızca isim değişikliğidir; mantık ve
testler aynı (48 Foundry testi yeni adlarla yeniden geçti). Çıktı dosyaları değiştirilmeden bırakıldı.
