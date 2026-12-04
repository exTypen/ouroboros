#!/usr/bin/env bash
# Relayer için sabit P2P kimliği üretir ve NodeID'sini yazar.
# validatorOnly L1'de relayer'ın imza toplayabilmesi için bu NodeID, validatörlerin allowedNodes listesine girer.
# Çıktılar: relayer.crt, relayer.key (GİZLİ — commit etmeyin; .gitignore *.key/*.pem kapsar), nodeid
set -euo pipefail
OUT=${1:-.}
mkdir -p "$OUT"
openssl ecparam -name prime256v1 -genkey -noout -out "$OUT/k.pem"
openssl pkcs8 -topk8 -nocrypt -in "$OUT/k.pem" -out "$OUT/relayer.key"
rm "$OUT/k.pem"
openssl req -x509 -new -key "$OUT/relayer.key" -out "$OUT/relayer.crt" -days 36500 -subj "/"
python3 - "$OUT/relayer.crt" <<'PY' | tee "$OUT/nodeid"
import hashlib, subprocess, sys
der = subprocess.check_output(["openssl", "x509", "-in", sys.argv[1], "-outform", "DER"])
r = hashlib.new("ripemd160", hashlib.sha256(der).digest()).digest()  # NodeID = ripemd160(sha256(cert))
p = r + hashlib.sha256(r).digest()[-4:]
A = "123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz"
n, s = int.from_bytes(p, "big"), ""
while n:
    n, d = divmod(n, 58); s = A[d] + s
print("NodeID-" + "1" * (len(p) - len(p.lstrip(b"\0"))) + s)
PY
echo "relayer config'ine ekleyin: \"tls-cert-path\": \"$OUT/relayer.crt\", \"tls-key-path\": \"$OUT/relayer.key\""
