# Ouroboros L1 genesis

`genesis.json` is the genesis of the running L1 (EVM chain ID `487731`, gas token `ORB`).

| Precompile | Admin | What it does |
|---|---|---|
| TxAllowList | deployer `0x1061…197A` (Registry is made manager) | Only allowlisted addresses send transactions; the Registry enables each firm at onboarding |
| ContractDeployerAllowList | deployer | Only the operator deploys contracts |
| NativeMinter | deployer (Registry enabled) | Mints `ORB` gas to each firm at onboarding |
| FeeManager, RewardManager | deployer | Fee and reward settings |
| Warp | — | Needed by ICM |

The relayer `0xC4A7…F553` and the Teleporter deployer `0x618F…DfaC` are allowlisted and funded in genesis. Without that, TeleporterMessenger (deployed from `0x618F…` with Nick's method) cannot be deployed while TxAllowList is on.

All precompile activation timestamps are set to the genesis time: on Fuji, Warp cannot activate before Durango.

Privacy is set in the chain config on the node (the node restarts to apply it):

```json
{ "validatorOnly": true, "allowedNodes": ["NodeID-<relayer NodeID>"] }
```
