#!/usr/bin/env bash
# EC2 üzerindeki Ouroboros servislerini bu repodaki tanımlara getirir (idempotent; tekrar çalıştırmak güvenli).
# Repo kopyası EC2'de ~/ouroboros, sırlar ~/secrets altında olmalı. Çalıştır:  sudo -E bash ~/ouroboros/ops/ec2/provision.sh
#   OUROBOROS_HOST="ouroboros.extypen.me, 63-181-98-224.sslip.io" (Caddy site adresleri, virgülle)
set -euo pipefail
REPO=${REPO:-/home/ubuntu/ouroboros}
SECRETS=${SECRETS:-/home/ubuntu/secrets}
: "${OUROBOROS_HOST:?}"

# --- sırlar: /etc/ouroboros (root:root 0600; servisler LoadCredential/EnvironmentFile ile alır)
install -d -m 0700 /etc/ouroboros /etc/ouroboros/relayer-identity
install -m 0600 /home/ubuntu/ops/l1.env /etc/ouroboros/l1.env
. /etc/ouroboros/l1.env
install -m 0600 "$SECRETS/relayer-identity/relayer.crt" "$SECRETS/relayer-identity/relayer.key" /etc/ouroboros/relayer-identity/
install -m 0600 "$SECRETS/rpc-gate.json" /etc/ouroboros/rpc-gate.json
# relayer config: yollar systemd credential dizinine ve StateDirectory'ye çevrilir
jq --arg c /run/credentials/icm-relayer.service \
  '."tls-cert-path"=($c+"/relayer.crt") | ."tls-key-path"=($c+"/relayer.key") | ."storage-location"="/var/lib/icm-relayer"' \
  "$SECRETS/relayer.json" > /etc/ouroboros/relayer.json && chmod 0600 /etc/ouroboros/relayer.json
OP=$(jq -r 'select(.role=="operator").token' "$SECRETS/rpc-gate.tokens")
umask 077; printf 'L1_RPC_URL=http://127.0.0.1:8545/v/%s\n' "$OP" > /etc/ouroboros/web.env; umask 022

# --- kod
install -d /opt/ouroboros/bin /opt/ouroboros/rpc-gate /opt/ouroboros/web/releases
install -m 0644 "$REPO/rpc-gate/server.mjs" /opt/ouroboros/rpc-gate/server.mjs
install -m 0755 "$REPO/ops/ec2/bin/ouroboros-healthcheck" /opt/ouroboros/bin/

# --- systemd
install -m 0644 "$REPO"/ops/ec2/systemd/*.service "$REPO"/ops/ec2/systemd/*.timer /etc/systemd/system/
systemctl daemon-reload

# --- Caddy
install -m 0644 "$REPO/ops/ec2/Caddyfile" /etc/caddy/Caddyfile
printf 'OUROBOROS_HOST="%s"\n' "$OUROBOROS_HOST" > /etc/default/caddy
install -d -o caddy -g caddy /var/log/caddy
mkdir -p /etc/systemd/system/caddy.service.d
printf '[Service]\nEnvironmentFile=/etc/default/caddy\n' > /etc/systemd/system/caddy.service.d/env.conf
systemctl daemon-reload
caddy validate --config /etc/caddy/Caddyfile --adapter caddyfile --envfile /etc/default/caddy
chown -R caddy:caddy /var/log/caddy   # validate root olarak log dosyasını açar; sahipliği Caddy'ye geri ver

# --- host: journald sınırı, swap, güvenlik duvarı (SG'ye ek savunma katmanı)
mkdir -p /etc/systemd/journald.conf.d
printf '[Journal]\nSystemMaxUse=2G\n' > /etc/systemd/journald.conf.d/size.conf
systemctl restart systemd-journald
if ! swapon --show | grep -q /swapfile; then
  fallocate -l 2G /swapfile && chmod 600 /swapfile && mkswap /swapfile >/dev/null && swapon /swapfile
  grep -q /swapfile /etc/fstab || echo '/swapfile none swap sw 0 0' >> /etc/fstab
fi
ufw --force reset >/dev/null
ufw default deny incoming >/dev/null; ufw default allow outgoing >/dev/null
ufw allow 80/tcp >/dev/null; ufw allow 443/tcp >/dev/null; ufw allow 9651/tcp >/dev/null
ufw --force enable >/dev/null

systemctl enable avalanchego icm-relayer rpc-gate ouroboros-web caddy ouroboros-healthcheck.timer >/dev/null 2>&1
echo "provisioned"
