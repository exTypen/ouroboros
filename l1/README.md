# Ouroboros L1 genesis şablonu

`genesis.template.json` yerel ağda test edilen genesis'in Fuji için şablonudur. Yer tutucuları doldurun:

| Yer tutucu | Ne |
|---|---|
| `<FUJI_ADMIN_ADDRESS>` | Yeni, yalnızca Fuji'ye özel deployer adresi. Tüm precompile'ların admin'i olur. |
| `<RELAYER_EVM_ADDRESS>` | Relayer'ın L1'de tx gönderen EVM adresi (allowlist + bakiye ister). |
| `<CLI_ICM_DEPLOYER_ADDRESS>` | Avalanche CLI'ın ICM (TeleporterRegistry) dağıtırken kullandığı anahtar. `avalanche key list` ile görün. |
| `<L1_CHAIN_ID>` | Benzersiz EVM chainId (sayı, tırnaksız). chainlist'te çakışma olmasın. |

**Neden 0x618F… allowlist'te?** TeleporterMessenger Nick yöntemiyle bu adresten dağıtılır. TxAllowList ve
DeployerAllowList açıkken bu adres izinli değilse ICM kurulumu başarısız olur (yerelde yaşandı).

Alloc bakiyeleri: admin'e 100M ORB, Teleporter deployer ve relayer'a 10 ORB. NativeMinter ile sonradan basılabilir.

Gizlilik (subnet config, düğüm yeniden başlatılır):

```json
{ "validatorOnly": true, "allowedNodes": ["NodeID-<relayer NodeID>"] }
```

Test sonucu: `../smoke/result_privacy_validatorOnly.txt`.
