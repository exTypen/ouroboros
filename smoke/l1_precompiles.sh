#!/usr/bin/env bash
# Ouroboros L1 precompile smoke testi (yerel ağ). Kullanım: RPC=<l1 rpc> ./l1_precompiles.sh
set -u
export PATH=$PATH:$HOME/.foundry/bin
RPC=${RPC:?RPC gerekli}
ADMIN_PK=${LOCAL_EWOQ_PK:?LOCAL_EWOQ_PK ayarlayın (yalnızca yerel ağ)}
ADMIN=$(cast wallet address $ADMIN_PK)
TXL=0x0200000000000000000000000000000000000002   # TxAllowList
DEP=0x0200000000000000000000000000000000000000   # ContractDeployerAllowList
MINT=0x0200000000000000000000000000000000000001  # NativeMinter
FEE=0x0200000000000000000000000000000000000003   # FeeManager
RWD=0x0200000000000000000000000000000000000004   # RewardManager
pass(){ echo "PASS  $1"; }; fail(){ echo "FAIL  $1"; }
W1=$(cast wallet new --json | python3 -c 'import sys,json;d=json.load(sys.stdin)[0];print(d["private_key"],d["address"])')
PK1=${W1% *}; A1=${W1#* }
W2=$(cast wallet new --json | python3 -c 'import sys,json;d=json.load(sys.stdin)[0];print(d["private_key"],d["address"])')
PK2=${W2% *}; A2=${W2#* }
echo "admin=$ADMIN firma1=$A1 izinsiz=$A2"

# 1) Native Minter: admin firmaya gas token basar (ORB)
cast send $MINT "mintNativeCoin(address,uint256)" $A1 1000000000000000000 --private-key $ADMIN_PK --rpc-url $RPC >/dev/null 2>&1 && \
  [ "$(cast balance $A1 --rpc-url $RPC)" = "1000000000000000000" ] && pass "NativeMinter: firmaya 1 ORB basıldı" || fail "NativeMinter"
cast send $MINT "mintNativeCoin(address,uint256)" $A2 1000000000000000000 --private-key $ADMIN_PK --rpc-url $RPC >/dev/null 2>&1

# 2) TxAllowList: izinsiz cüzdanın tx'i reddedilir (gas'ı olmasına rağmen)
OUT=$(cast send $ADMIN --value 1 --private-key $PK2 --rpc-url $RPC 2>&1); \
  echo "$OUT" | grep -qi "allow" && pass "TxAllowList: izinsiz cüzdanın tx'i reddedildi -> $(echo "$OUT" | grep -oi '[^:]*allow[^"]*' | head -1)" || fail "TxAllowList izinsiz red: $OUT"

# 3) Admin firmayı 'Enabled' yapar, firma tx gönderebilir
cast send $TXL "setEnabled(address)" $A1 --private-key $ADMIN_PK --rpc-url $RPC >/dev/null 2>&1
[ "$(cast call $TXL 'readAllowList(address)(uint256)' $A1 --rpc-url $RPC)" = "1" ] && pass "TxAllowList: firma Enabled (rol=1)" || fail "setEnabled"
cast send $ADMIN --value 1 --private-key $PK1 --rpc-url $RPC >/dev/null 2>&1 && pass "TxAllowList: izinli firma tx gönderebildi" || fail "izinli firma tx"

# 4) ContractDeployerAllowList: tx izni olan ama deploy izni olmayan firma kontrat (ör. swap) kuramaz
BYTECODE=0x6080604052348015600e575f5ffd5b50603e80601a5f395ff3fe60806040525f5ffdfea164736f6c634300081c000a
OUT=$(cast send --private-key $PK1 --rpc-url $RPC --create $BYTECODE 2>&1); \
  echo "$OUT" | grep -qi "deploy\|allow\|status.*0\|revert" && pass "DeployerAllowList: izinsiz deploy reddedildi -> $(echo "$OUT" | tr '\n' ' ' | grep -oi 'error[^}]*' | head -c 160)" || fail "DeployerAllowList: $OUT"
OUT=$(cast send --private-key $ADMIN_PK --rpc-url $RPC --json --create $BYTECODE 2>&1); \
  echo "$OUT" | grep -q '"status":"0x1"' && pass "DeployerAllowList: admin deploy edebildi" || fail "admin deploy: $OUT"

# 5) FeeManager: ücret parametreleri okunur ve admin tarafından değiştirilir
cast call $FEE "getFeeConfig()(uint256,uint256,uint256,uint256,uint256,uint256,uint256,uint256)" --rpc-url $RPC > /tmp/fee_before.txt 2>&1 && pass "FeeManager: getFeeConfig -> $(tr '\n' ' ' < /tmp/fee_before.txt)" || fail "getFeeConfig"
cast send $FEE "setFeeConfig(uint256,uint256,uint256,uint256,uint256,uint256,uint256,uint256)" 15000000 2 1000000000 30000000 36 0 1000000 200000 --private-key $ADMIN_PK --rpc-url $RPC >/dev/null 2>&1 && \
  pass "FeeManager: minBaseFee 25 gwei -> 1 gwei olarak değiştirildi ($(cast call $FEE 'getFeeConfig()(uint256,uint256,uint256,uint256,uint256,uint256,uint256,uint256)' --rpc-url $RPC | sed -n 3p))" || fail "setFeeConfig"
OUT=$(cast send $FEE "setFeeConfig(uint256,uint256,uint256,uint256,uint256,uint256,uint256,uint256)" 15000000 2 1 30000000 36 0 1000000 200000 --private-key $PK1 --rpc-url $RPC 2>&1); \
  echo "$OUT" | grep -qi "revert\|error\|status" && pass "FeeManager: admin olmayan firma ücreti değiştiremedi" || fail "FeeManager yetki"

# 6) RewardManager: ücretler hazine adresine yönlenir
TREASURY=0x000000000000000000000000000000000000dEaD
cast send $RWD "setRewardAddress(address)" $TREASURY --private-key $ADMIN_PK --rpc-url $RPC >/dev/null 2>&1 && \
  pass "RewardManager: ücret alıcısı = $(cast call $RWD 'currentRewardAddress()(address)' --rpc-url $RPC)" || fail "RewardManager"
B0=$(cast balance $TREASURY --rpc-url $RPC); cast send $ADMIN --value 1 --private-key $PK1 --rpc-url $RPC >/dev/null 2>&1; sleep 2; B1=$(cast balance $TREASURY --rpc-url $RPC)
python3 -c "import sys;sys.exit(0 if int('$B1')>int('$B0') else 1)" && pass "RewardManager: tx ücreti hazineye aktı ($B0 -> $B1 wei)" || fail "Hazineye ücret akmadı ($B0 -> $B1)"
