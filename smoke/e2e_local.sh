#!/usr/bin/env bash
# Ouroboros uçtan uca smoke testi — YEREL Avalanche ağı (C-Chain 1337 + Ouroboros L1 7777 + ICM relayer).
# Gerçek Teleporter (ICM) ve gerçek ICTT ERC20TokenHome/Remote kontratlarıyla:
#   1) dağıtım  2) precompile rolleri  3) ICTT kaydı  4) firma onboarding (allowlist + gaz)
#   5) TL köprüleme  6) finansman: talep -> ICM -> havuz kararı -> ICTT avans -> erken ödeme -> ICTT geri ödeme
#   7) 3 firmalı gerçek döngü mahsubu  8) KYB iptali: deaktive firma tx gönderemez
# UYARI: ewoq anahtarı yalnızca yerel ağda geçerlidir. Fuji/mainnet'te ASLA kullanmayın.
set -euo pipefail

CAST=~/.foundry/bin/cast
FORGE=~/.foundry/bin/forge
ROOT=$(cd "$(dirname "$0")/../contracts" && pwd)
ICTT_ROOT=$ROOT  # ICTT, contracts/ içinde sürümlü remapping ile derlenir
OUT=$(cd "$(dirname "$0")" && pwd)/result_e2e_local.txt
: >"$OUT"

# ewoq: Avalanche yerel ağının herkese açık test anahtarı. Repoya yazılmaz; ortamdan okunur.
PK=${LOCAL_EWOQ_PK:?LOCAL_EWOQ_PK ayarlayın (yalnızca yerel ağ)}
ADMIN=0x8db97C7cEcE249c2b98bDC0226Cc4C2A57BF52FC
C_RPC=http://127.0.0.1:9650/ext/bc/C/rpc
L_RPC=http://127.0.0.1:9654/ext/bc/2iQWSwbovSxPxsUHwizyuLMDPj2RMK5xjPHB1zVkHjGGSamVHq/rpc
C_ID=0x0a19dff4513d7c6dae8a199295fa48ec5c07b6b8cd4ca169cec4c930bb024060
L_ID=0xe1b63f7f60e5e952fdae34780417d62aa4362a36c08af999d813cc3123718d1c
TP=0x253b2784c75e510dD0fF1da844684a1aC0aa5fcf
REG_C=0x17aB05351fC94a1a67Bf3f56DdbB941aE6c63E25
REG_L=0x768AF58E63775354938e9F3FEdB764F601c038b4
TX_ALLOW=0x0200000000000000000000000000000000000002
MINTER=0x0200000000000000000000000000000000000001
E18=000000000000000000

log() { echo "$*" | tee -a "$OUT"; }
pass() { log "PASS  $*"; }
fail() { log "FAIL  $*"; exit 1; }

# forge create -> adres (tx hash'i de kaydeder)
deploy() { # rpc root contract [args...]
  local rpc=$1 root=$2 c=$3
  shift 3
  local j
  j=$($FORGE create --root "$root" --rpc-url "$rpc" --private-key "$PK" --broadcast "$c" ${1:+--constructor-args "$@"} 2>&1)
  echo "$j" | awk '/Transaction hash:/ {print $3}' >>/tmp/e2e_txs
  local a
  a=$(echo "$j" | awk '/Deployed to:/ {print $3}')
  [[ -n "$a" ]] || { echo "$j" >&2; exit 1; }
  echo "$a"
}
send() { # rpc pk to sig [args...]
  local rpc=$1 k=$2
  shift 2
  $CAST send --rpc-url "$rpc" --private-key "$k" "$@" --json | jq -r '.transactionHash + " " + .status'
}
call() { $CAST call --rpc-url "$@"; }
waitfor() { # açıklama, komut, beklenen
  local d=$1 cmd=$2 want=$3 got
  for _ in $(seq 1 60); do
    got=$(eval "$cmd" 2>/dev/null || true)
    if [[ "$got" == "$want"* ]]; then pass "$d (relayer teslim etti)"; return 0; fi
    sleep 1
  done
  fail "$d — beklenen '$want', gelen '$got'"
}
: >/tmp/e2e_txs

log "== Ouroboros e2e (yerel) $(date -u +%FT%TZ)"
log "C-Chain id $($CAST chain-id --rpc-url $C_RPC), L1 id $($CAST chain-id --rpc-url $L_RPC)"

# ---------------------------------------------------------------- 1) dağıtım
MTRY=$(deploy $C_RPC $ROOT src/cchain/MockTRY.sol:MockTRY $ADMIN)
HOME_=$(deploy $C_RPC $ICTT_ROOT lib/icm-contracts/contracts/ictt/TokenHome/ERC20TokenHome.sol:ERC20TokenHome $REG_C $ADMIN 1 $MTRY 18)
POOL=$(deploy $C_RPC $ROOT src/cchain/OuroborosPool.sol:OuroborosPool $ADMIN $MTRY $TP $HOME_)
REMOTE=$(deploy $L_RPC $ICTT_ROOT lib/icm-contracts/contracts/ictt/TokenRemote/ERC20TokenRemote.sol:ERC20TokenRemote "($REG_L,$ADMIN,1,$C_ID,$HOME_,18)" "Ouroboros TL (L1)" "TRY.d" 18)
REGISTRY=$(deploy $L_RPC $ROOT src/l1/OuroborosRegistry.sol:OuroborosRegistry $ADMIN $TX_ALLOW $MINTER)
LEDGER=$(deploy $L_RPC $ROOT src/l1/OuroborosLedger.sol:OuroborosLedger $ADMIN $REMOTE $REGISTRY)
GATEWAY=$(deploy $L_RPC $ROOT src/l1/OuroborosGateway.sol:OuroborosGateway $ADMIN $TP $LEDGER $REGISTRY $REMOTE)
log "C-Chain: MockTRY $MTRY | ERC20TokenHome $HOME_ | OuroborosPool $POOL"
log "L1     : ERC20TokenRemote $REMOTE | Registry $REGISTRY | Ledger $LEDGER | Gateway $GATEWAY"
for a in $MTRY $HOME_ $POOL; do [[ $($CAST code $a --rpc-url $C_RPC) != 0x ]] || fail "kod yok $a"; done
for a in $REMOTE $REGISTRY $LEDGER $GATEWAY; do [[ $($CAST code $a --rpc-url $L_RPC) != 0x ]] || fail "kod yok $a"; done
pass "7 kontrat dağıtıldı (L1'de deployer allowlist: yalnızca admin)"

# ---------------------------------------------------------------- 2) roller ve precompile yetkileri
send $L_RPC $PK $TX_ALLOW "setManager(address)" $REGISTRY >/dev/null
send $L_RPC $PK $MINTER "setEnabled(address)" $REGISTRY >/dev/null
[[ $(call $L_RPC $TX_ALLOW "readAllowList(address)(uint256)" $REGISTRY) == 3 ]] && pass "Registry = TxAllowList Manager (rol 3)" || fail "txAllowList rol"
[[ $(call $L_RPC $MINTER "readAllowList(address)(uint256)" $REGISTRY) == 1 ]] && pass "Registry = NativeMinter Enabled (rol 1)" || fail "minter rol"
send $L_RPC $PK $LEDGER "setGateway(address)" $GATEWAY >/dev/null
send $L_RPC $PK $REGISTRY "grantRole(bytes32,address)" $($CAST keccak FLAGGER_ROLE) $LEDGER >/dev/null
send $L_RPC $PK $LEDGER "grantRole(bytes32,address)" $($CAST keccak ATTESTER_ROLE) $ADMIN >/dev/null
FB=0x000000000000000000000000000000000000dEaD
send $L_RPC $PK $GATEWAY "configure((bytes32,address,address,address))" "($C_ID,$POOL,$HOME_,$FB)" >/dev/null
send $C_RPC $PK $POOL "configure((bytes32,address,address,address))" "($L_ID,$GATEWAY,$REMOTE,$FB)" >/dev/null
pass "ledger<->gateway, gateway<->pool bağlandı"

# ---------------------------------------------------------------- 3) ICTT kaydı (ICM ile)
send $L_RPC $PK $REMOTE "registerWithHome((address,uint256))" "($REMOTE,0)" >/dev/null
waitfor "ICTT remote home'a kayıtlı" "$CAST call --rpc-url $C_RPC $HOME_ 'getRemoteTokenTransferrerSettings(bytes32,address)((bool,uint256,uint256,bool))' $L_ID $REMOTE | cut -c2-5" "true"

# ---------------------------------------------------------------- 4) firma onboarding
read -r PK_A A < <($CAST wallet new --json | jq -r '.[0] | .private_key + " " + .address')
read -r PK_B B < <($CAST wallet new --json | jq -r '.[0] | .private_key + " " + .address')
read -r PK_C C < <($CAST wallet new --json | jq -r '.[0] | .private_key + " " + .address')
log "firmalar: A(alıcı) $A  B(satıcı) $B  C $C"
if $CAST send --rpc-url $L_RPC --private-key $PK_A $ADMIN --value 0 >/dev/null 2>&1; then fail "onboard öncesi A tx gönderebildi"; else pass "onboard öncesi A L1'e tx gönderemez (TxAllowList)"; fi
for f in "$A vknA 2" "$B vknB 2" "$C vknC 3"; do
  set -- $f
  send $L_RPC $PK $REGISTRY "onboard(address,bytes32,uint8)" $1 $($CAST keccak $2) $3 >/dev/null
done
[[ $(call $L_RPC $TX_ALLOW "readAllowList(address)(uint256)" $A) == 1 ]] && pass "onboard: A allowlist'te (rol 1), Registry precompile'ı çağırdı" || fail "allowlist"
[[ $($CAST balance $A --rpc-url $L_RPC) == 1$E18 ]] && pass "onboard: A'ya 1 ORB gaz basıldı (NativeMinter)" || fail "gaz basımı"
for k in $PK_A $PK_B $PK_C; do send $L_RPC $k $REGISTRY "setNettingPolicy(bool,uint32)" true 30 >/dev/null; done
pass "firmalar kendi mahsup politikalarını açtı (kendi imzalarıyla, kendi ORB gazlarıyla)"

# ---------------------------------------------------------------- 5) LP ve tek bakiye yükleme (ICTT send)
send $C_RPC $PK $MTRY "mint(address,uint256)" $ADMIN 2000000$E18 >/dev/null
send $C_RPC $PK $MTRY "approve(address,uint256)" $POOL 1000000$E18 >/dev/null
send $C_RPC $PK $POOL "deposit(uint256,address)" 1000000$E18 $ADMIN >/dev/null
[[ $(call $C_RPC $POOL "totalAssets()(uint256)" | cut -d' ' -f1) == 1000000$E18 ]] && pass "LP havuza 1.000.000 mTRY yatırdı (ERC-4626)" || fail "deposit"
send $C_RPC $PK $MTRY "approve(address,uint256)" $HOME_ 200000$E18 >/dev/null
send $C_RPC $PK $HOME_ "send((bytes32,address,address,address,uint256,uint256,uint256,address),uint256)" "($L_ID,$REMOTE,$A,$MTRY,0,0,250000,0x0000000000000000000000000000000000000000)" 200000$E18 >/dev/null
waitfor "A'nın tek bakiyesi L1'de 200.000 TRY.d" "$CAST call --rpc-url $L_RPC $REMOTE 'balanceOf(address)(uint256)' $A | cut -d' ' -f1" "200000$E18"

# ---------------------------------------------------------------- 6) finansman uçtan uca
NOW=$($CAST block latest --rpc-url $L_RPC -f timestamp)
DUE=$((NOW + 60 * 86400))
INV=$($CAST keccak "GIB-ETTN-E2E-0001")
send $L_RPC $PK $LEDGER "attestInvoice(bytes32,address,address,uint128,uint64)" $INV $A $B 100000$E18 $DUE >/dev/null
pass "e-Fatura KABUL kaydı: A, B'ye 100.000 TL borçlu (60 gün)"
R=$(send $L_RPC $PK_B $GATEWAY "requestFinancing(bytes32,bytes32)" $INV $($CAST keccak "salt-$RANDOM"))
log "      requestFinancing tx: $R"
COMMIT=$(call $L_RPC $GATEWAY "commitmentOf(bytes32)(bytes32)" $INV)
waitfor "havuz C-Chain'de anlaşmayı finanse etti (ICM talep)" "$CAST call --rpc-url $C_RPC $POOL 'deals(bytes32)(uint128,uint128,uint64,uint8,uint8)' $COMMIT | sed -n 5p" "1"
waitfor "satıcı B avansı L1'de aldı (ICTT sendAndCall)" "$CAST call --rpc-url $L_RPC $REMOTE 'balanceOf(address)(uint256)' $B | cut -d' ' -f1" "90000$E18"
FEE=$(call $C_RPC $POOL "deals(bytes32)(uint128,uint128,uint64,uint8,uint8)" $COMMIT | sed -n 2p | cut -d' ' -f1)
log "      avans 90.000, iskonto (havuz ücreti) $FEE wei"
send $L_RPC $PK_A $REMOTE "approve(address,uint256)" $LEDGER 100000$E18 >/dev/null
send $L_RPC $PK_A $LEDGER "payEarly(bytes32,uint128)" $INV 100000$E18 >/dev/null
EXPECT_B=$(python3 -c "print(100000*10**18 - $FEE)")
[[ $(call $L_RPC $REMOTE "balanceOf(address)(uint256)" $B | cut -d' ' -f1) == "$EXPECT_B" ]] && pass "A ödedi -> B holdback aldı (B toplam = yüz - ücret)" || fail "holdback"
waitfor "havuz geri ödemeyi aldı (ICTT sendAndCall REPAY)" "$CAST call --rpc-url $C_RPC $POOL 'deals(bytes32)(uint128,uint128,uint64,uint8,uint8)' $COMMIT | sed -n 5p" "2"
TA=$(call $C_RPC $POOL "totalAssets()(uint256)" | cut -d' ' -f1)
[[ "$TA" == "$(python3 -c "print(1000000*10**18 + $FEE)")" ]] && pass "LP kazancı = iskonto ücreti (totalAssets $TA)" || fail "totalAssets $TA"
LOCKED=$(call $C_RPC $MTRY "balanceOf(address)(uint256)" $HOME_ | cut -d' ' -f1)
SUPPLY=$(call $L_RPC $REMOTE "totalSupply()(uint256)" | cut -d' ' -f1)
[[ "$LOCKED" == "$SUPPLY" ]] && pass "köprü değişmezi: C'de kilitli mTRY == L1 TRY.d arzı ($SUPPLY)" || fail "kilit $LOCKED arz $SUPPLY"

# ---------------------------------------------------------------- 7) gerçek döngü mahsubu
DUE2=$((NOW + 30 * 86400))
E1=$($CAST keccak "E2E-AB"); E2=$($CAST keccak "E2E-BC"); E3=$($CAST keccak "E2E-CA")
send $L_RPC $PK $LEDGER "attestInvoice(bytes32,address,address,uint128,uint64)" $E1 $A $B 100$E18 $DUE2 >/dev/null
send $L_RPC $PK $LEDGER "attestInvoice(bytes32,address,address,uint128,uint64)" $E2 $B $C 80$E18 $DUE2 >/dev/null
send $L_RPC $PK $LEDGER "attestInvoice(bytes32,address,address,uint128,uint64)" $E3 $C $A 120$E18 $DUE2 >/dev/null
NA=$(call $L_RPC $LEDGER "netPosition(address)(int256)" $A)
S=$(send $L_RPC $PK $LEDGER "settleCycle(bytes32[],uint128)" "[$E1,$E2,$E3]" 80$E18)
log "      settleCycle tx: $S"
R1=$(call $L_RPC $LEDGER "getObligation(bytes32)((address,address,uint128,uint128,uint64,uint64,uint8,bool,address))" $E1)
[[ "$R1" == *"20000000000000000000 [2e19]"* ]] && pass "döngü mahsubu: A->B 100 -> 20, nakit hareketi yok" || fail "mahsup $R1"
[[ $(call $L_RPC $LEDGER "netPosition(address)(int256)" $A) == "$NA" ]] && pass "A'nın net pozisyonu değişmedi" || fail "net"

# ---------------------------------------------------------------- 8) KYB iptali
send $L_RPC $PK $REGISTRY "deactivate(address)" $C >/dev/null
if $CAST send --rpc-url $L_RPC --private-key $PK_C $ADMIN --value 0 >/dev/null 2>&1; then fail "deaktive C tx gönderebildi"; else pass "deaktive edilen C artık L1'e tx gönderemez"; fi

log "-- demo tx'leri (L1/C): $(wc -l </tmp/e2e_txs) dağıtım + akış tx'leri; adresler yukarıda"
log "== SONUÇ: TÜM ADIMLAR GEÇTİ"
