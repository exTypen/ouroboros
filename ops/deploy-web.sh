#!/usr/bin/env bash
# Arayüz + API'yi EC2'ye atomik dağıtır: yeni release dizini -> current symlink -> yeniden başlat -> sağlık kontrolü.
# Sağlık kontrolü geçmezse önceki release'e döner. Son 5 release tutulur.
#   ops/deploy-web.sh              # ssh hedefi: ouroboros-l1 (~/.ssh/config, SSM üzerinden)
#   HOST=ouroboros-l1 ops/deploy-web.sh
#   ops/deploy-web.sh --rollback   # bir önceki release'e dön
set -euo pipefail
HOST=${HOST:-ouroboros-l1}
ROOT=/opt/ouroboros/web
cd "$(dirname "$0")/.."

remote_switch() { # remote_switch <release-dizini>
  ssh "$HOST" "set -e
    prev=\$(readlink -f $ROOT/current || true)
    sudo ln -sfn $1 $ROOT/current.new && sudo mv -T $ROOT/current.new $ROOT/current
    sudo systemctl restart ouroboros-web
    for i in \$(seq 1 20); do
      sleep 1
      curl -fsS --max-time 5 http://127.0.0.1:8787/api/health | grep -q l1ChainId && { echo \"healthy: \$(basename $1)\"; exit 0; }
    done
    echo 'health check failed, rolling back' >&2
    if [ -n \"\$prev\" ] && [ \"\$prev\" != \"$1\" ]; then
      sudo ln -sfn \"\$prev\" $ROOT/current.new && sudo mv -T $ROOT/current.new $ROOT/current
      sudo systemctl restart ouroboros-web
    fi
    exit 1"
}

if [ "${1:-}" = "--rollback" ]; then
  prev=$(ssh "$HOST" "ls -1d $ROOT/releases/* | sort | tail -2 | head -1")
  remote_switch "$prev"; exit
fi

ID=$(date -u +%Y%m%dT%H%M%SZ)-$(git rev-parse --short HEAD)$(git diff --quiet && git diff --cached --quiet || echo -dirty)
( cd web && npm ci --silent && npm run -s build && npm run -s build:api )
STAGE=$(mktemp -d)
mkdir -p "$STAGE/$ID/data"
cp -R web/dist web/dist-api "$STAGE/$ID/"
[ -f web/data/firms.json ] && cp web/data/firms.json "$STAGE/$ID/data/"
rsync -az --rsync-path="sudo rsync" "$STAGE/$ID/" "$HOST:$ROOT/releases/$ID/"
rm -rf "$STAGE"
ssh "$HOST" "sudo chown -R root:root $ROOT/releases/$ID && sudo chmod -R a+rX $ROOT/releases/$ID"
remote_switch "$ROOT/releases/$ID"
ssh "$HOST" "ls -1d $ROOT/releases/* | sort | head -n -5 | xargs -r sudo rm -rf"
echo "deployed $ID"
