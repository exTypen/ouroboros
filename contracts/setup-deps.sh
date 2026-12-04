#!/usr/bin/env bash
# Kontrat bağımlılıklarını sabit sürümlerle lib/ altına kurar (gece testlerinde kullanılan sürümlerin aynısı).
# Fork'ta bunun yerine `forge install` / git submodule de kullanılabilir; sürümler aynı olmalı.
set -euo pipefail
cd "$(dirname "$0")"
mkdir -p lib
clone() { # url dir ref
  [[ -d "lib/$2/.git" ]] && { echo "var: $2"; return; }
  git clone -q "$1" "lib/$2" && git -C "lib/$2" checkout -q "$3" && echo "kuruldu: $2 @ $3"
}
clone https://github.com/foundry-rs/forge-std forge-std 15b2df92a05d4d2f76a06653872fefb287e0e01c
clone https://github.com/OpenZeppelin/openzeppelin-contracts openzeppelin-contracts v5.1.0
clone https://github.com/ava-labs/icm-contracts icm-contracts 0b68b03c906d17850712b49aa20f2dc18ed55568
# ICTT (ERC20TokenHome/Remote) OZ 5.0.2 + upgradeable 5.0.2 ister; sürümlü remapping ile ayrı tutulur.
clone https://github.com/OpenZeppelin/openzeppelin-contracts-upgradeable oz-upgradeable-5.0.2 v5.0.2
if [[ ! -d lib/oz-upgradeable-5.0.2/lib/openzeppelin-contracts/contracts ]]; then
  rm -rf lib/oz-upgradeable-5.0.2/lib/openzeppelin-contracts
  git clone -q --depth 1 --branch v5.0.2 https://github.com/OpenZeppelin/openzeppelin-contracts lib/oz-upgradeable-5.0.2/lib/openzeppelin-contracts
  echo "kuruldu: oz 5.0.2 (upgradeable içinde)"
fi
echo "tamam -> forge build && forge test"
