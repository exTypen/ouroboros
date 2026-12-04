# ops — Ouroboros L1 + web on one EC2

One EC2 instance (`i-05302c7c14d9a4e1c`, m6a.large, Ubuntu 24.04, eu-central-1, EIP `63.181.98.224`) runs everything the demo needs. Access is SSM only (no port 22): `ssh ouroboros-l1` with the `~/.ssh/config` entry that proxies through `aws ssm start-session`.

```
internet ──443──> Caddy ─┬─ /          static SPA       /opt/ouroboros/web/current/dist
                         ├─ /api/*     ouroboros-web    127.0.0.1:8787  (node dist-api/server.mjs)
                         └─ /v/<token> rpc-gate         127.0.0.1:8545 ──> avalanchego 127.0.0.1:9650 (L1 RPC)
internet ──9651─> avalanchego (P2P: Fuji + L1, validatorOnly)
icm-relayer (L1 <-> C-Chain), api 127.0.0.1:8180
```

| Unit | User | Secrets | Restart |
|---|---|---|---|
| `avalanchego` | `avax` | staking keys in `/var/lib/avax/.avalanchego/staking` | always |
| `icm-relayer` | DynamicUser | `LoadCredential` from `/etc/ouroboros/relayer*` | always |
| `rpc-gate` | DynamicUser | `LoadCredential` `/etc/ouroboros/rpc-gate.json` (token sha256 only) | always |
| `ouroboros-web` | DynamicUser | `EnvironmentFile` `/etc/ouroboros/web.env` (operator token URL) | always |
| `ouroboros-healthcheck.timer` | root | — | every minute |

All service units are sandboxed (`ProtectSystem=strict`, no capabilities, private /tmp and devices). `StartLimitIntervalSec=0`: systemd never gives up restarting.

**Health.** `ouroboros-healthcheck` checks each service in depth every minute (L1 bootstrapped and answering, rpc-gate `/health`, `/api/health` reaching the L1, relayer `/health`). A service that fails 3 times in a row is restarted; that covers a process that is alive but hung, which `Restart=always` cannot see. It also warns on disk ≥ 85 % and on a low L1 validator balance. Read it with `journalctl -t ouroboros-health`.

**Deploy the web.** `ops/deploy-web.sh` builds the SPA and the API bundle locally, uploads a new release to `/opt/ouroboros/web/releases/<utc>-<sha>`, swaps the `current` symlink atomically, restarts `ouroboros-web`, and rolls back to the previous release if `/api/health` does not pass within 20 s. `ops/deploy-web.sh --rollback` goes back one release. Five releases are kept.

**Reprovision.** `ops/ec2/provision.sh` (idempotent) installs the units, Caddyfile, health check, journald cap (2 GB), 2 GB swap and ufw (80, 443, 9651 only) from this repo: `sudo OUROBOROS_HOST=<host> bash ~/ouroboros/ops/ec2/provision.sh`.

**Backups and protection.**
- EBS: the root volume (encrypted) is snapshotted every 12 h by DLM policy `policy-0b94d91f39d460e7e`; the last 6 are kept. Baseline snapshot `snap-083ec5e5000812756` was taken after the L1 and contracts were deployed.
- The validator's staking keys live only on that volume. Losing them means losing the L1's only validator, so restore from a snapshot rather than rebuilding.
- Termination and stop protection are on. EC2 simplified auto-recovery is on (default).
- Unattended security upgrades are on, without automatic reboots.

**Top up the L1 validator.** It pays a per-second fee from its P-Chain balance and goes inactive at zero:
`platform l1 increase-validator-balance --network fuji --validation-id <id> --balance <AVAX>`. Get the id from `platform.getCurrentValidators` with the subnet ID.

**Teardown after judging.** Disable termination/stop protection → terminate the instance → release the EIP → delete the DLM policy and the snapshots, security group `ouroboros-l1`, instance profile and role `ouroboros-ssm`.
