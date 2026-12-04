#!/usr/bin/env bash
# rpc-gate smoke: yerel Ouroboros L1'e karşı rol/metot/tx-allowlist kontrolleri.
set -euo pipefail
cd "$(dirname "$0")"
L1RPC=${L1RPC:-http://127.0.0.1:9650/ext/bc/23Zx6p8sooLBKAiBgyh8jnUR4LuZviE1jzZGY11qVcaKesPaf9/rpc}
DEMO_TX=$1; OTHER_TX=$2; LEDGER=$3
V=$(node server.mjs --new-token); VT=$(echo "$V" | jq -r .token); VH=$(echo "$V" | jq -r .sha256)
O=$(node server.mjs --new-token); OT=$(echo "$O" | jq -r .token); OH=$(echo "$O" | jq -r .sha256)
W=$(node server.mjs --new-token); WT=$(echo "$W" | jq -r .token); WH=$(echo "$W" | jq -r .sha256)
cat > /tmp/rpc-gate-test.json <<J
{ "upstream": "$L1RPC", "port": 18545,
  "tokens": [ { "sha256": "$VH", "role": "verifier", "label": "jury", "txAllowlist": ["$DEMO_TX"] },
              { "sha256": "$OH", "role": "operator", "label": "keeper" },
              { "sha256": "$WH", "role": "wallet", "label": "web" } ] }
J
RPC_GATE_CONFIG=/tmp/rpc-gate-test.json node server.mjs > /tmp/rpc-gate.log 2>&1 & P=$!
trap "kill $P" EXIT; sleep 1
q() { curl -s -X POST -H 'content-type: application/json' "$1" --data "$2"; }
ok=0; bad=0
chk() { if [[ "$2" == *"$3"* ]]; then echo "PASS  $1"; ok=$((ok+1)); else echo "FAIL  $1 -> $2"; bad=$((bad+1)); fi; }
U=http://127.0.0.1:18545/v/$VT
chk "token yok -> 401" "$(q http://127.0.0.1:18545/ '{"jsonrpc":"2.0","id":1,"method":"eth_chainId","params":[]}')" "invalid token"
chk "yanlış token -> 401" "$(q http://127.0.0.1:18545/v/AAAAAAAAAAAAAAAAAAAAAAAA '{"jsonrpc":"2.0","id":1,"method":"eth_chainId","params":[]}')" "invalid token"
chk "jüri: eth_chainId = 0x77133 (487731)" "$(q $U '{"jsonrpc":"2.0","id":1,"method":"eth_chainId","params":[]}')" '"result":"0x77133"'
chk "jüri: eth_getCode (ledger kodu var)" "$(q $U '{"jsonrpc":"2.0","id":1,"method":"eth_getCode","params":["'$LEDGER'","latest"]}')" '"result":"0x6080'
chk "jüri: demo tx makbuzu (status 0x1)" "$(q $U '{"jsonrpc":"2.0","id":1,"method":"eth_getTransactionReceipt","params":["'$DEMO_TX'"]}')" '"status":"0x1"'
chk "jüri: listede olmayan tx reddedilir" "$(q $U '{"jsonrpc":"2.0","id":1,"method":"eth_getTransactionReceipt","params":["'$OTHER_TX'"]}')" "not in this token"
chk "jüri: eth_call (ticari veri) reddedilir" "$(q $U '{"jsonrpc":"2.0","id":1,"method":"eth_call","params":[{"to":"'$LEDGER'","data":"0x"},"latest"]}')" "not allowed for role verifier"
chk "jüri: eth_getLogs reddedilir" "$(q $U '{"jsonrpc":"2.0","id":1,"method":"eth_getLogs","params":[{}]}')" "not allowed"
chk "jüri: eth_getStorageAt reddedilir" "$(q $U '{"jsonrpc":"2.0","id":1,"method":"eth_getStorageAt","params":["'$LEDGER'","0x0","latest"]}')" "not allowed"
chk "jüri: eth_sendRawTransaction reddedilir" "$(q $U '{"jsonrpc":"2.0","id":1,"method":"eth_sendRawTransaction","params":["0x00"]}')" "not allowed"
B=$(q $U '{"jsonrpc":"2.0","id":1,"method":"eth_getBlockByNumber","params":["latest",true]}')
chk "jüri: blok başlığı var, tx gövdeleri yok (fullTx zorla false)" "$(echo "$B" | jq -r '.result.transactions[0] // "none" | type')" "string"
chk "jüri: batch içinde karışık (1 izinli + 1 red)" "$(q $U '[{"jsonrpc":"2.0","id":1,"method":"eth_chainId","params":[]},{"jsonrpc":"2.0","id":2,"method":"eth_call","params":[]}]' | jq -c '[.[] | has("result")] | sort')" "[false,true]"
chk "operatör: eth_call izinli" "$(q http://127.0.0.1:18545/v/$OT '{"jsonrpc":"2.0","id":1,"method":"eth_call","params":[{"to":"'$LEDGER'","data":"0x2c24c1c0"},"latest"]}')" '"jsonrpc"'
chk "operatör: debug_ reddedilir" "$(q http://127.0.0.1:18545/v/$OT '{"jsonrpc":"2.0","id":1,"method":"debug_traceTransaction","params":["'$DEMO_TX'"]}')" "not allowed"
WU=http://127.0.0.1:18545/v/$WT
chk "cüzdan: eth_getTransactionCount izinli" "$(q $WU '{"jsonrpc":"2.0","id":1,"method":"eth_getTransactionCount","params":["'$LEDGER'","latest"]}')" '"result":"0x'
chk "cüzdan: eth_call reddedilir" "$(q $WU '{"jsonrpc":"2.0","id":1,"method":"eth_call","params":[{"to":"'$LEDGER'","data":"0x"},"latest"]}')" "not allowed for role wallet"
chk "cüzdan: eth_getLogs reddedilir" "$(q $WU '{"jsonrpc":"2.0","id":1,"method":"eth_getLogs","params":[{}]}')" "not allowed"
chk "cüzdan: makbuz var ama olaylar silinmiş" "$(q $WU '{"jsonrpc":"2.0","id":7,"method":"eth_getTransactionReceipt","params":["'$DEMO_TX'"]}' | jq -c '[.result.status, (.result.logs|length)]')" '["0x1",0]'
chk "cüzdan: blokta tx listesi yok" "$(q $WU '{"jsonrpc":"2.0","id":1,"method":"eth_getBlockByNumber","params":["latest",false]}' | jq -c '.result.transactions')" "[]"
chk "cüzdan: getTransactionByHash (calldata) reddedilir" "$(q $WU '{"jsonrpc":"2.0","id":1,"method":"eth_getTransactionByHash","params":["'$DEMO_TX'"]}')" "not allowed"
echo "== rpc-gate: $ok geçti, $bad kaldı"
[[ $bad == 0 ]]
