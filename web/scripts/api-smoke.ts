// API smoke: demo firma anahtarıyla imzalı oturum açar, uç noktaları çağırır.
//   npx tsx scripts/api-smoke.ts "Kardelen Dokuma" /api/me /api/plan   (operatör için: OPERATOR_PK=.. ve ad "operator")
import { privateKeyToAccount } from "viem/accounts";
import { readFileSync } from "node:fs";
const keys = JSON.parse(readFileSync(new URL("../data/demo-keys.json", import.meta.url), "utf8"));
const who = process.argv[2] ?? "Kardelen Dokuma";
const acct = privateKeyToAccount((who === "operator" ? process.env.OPERATOR_PK : keys[who]) as `0x${string}`);
const ts = Math.floor(Date.now() / 1000);
const sig = await acct.signMessage({ message: `Ouroboros oturumu\nAdres: ${acct.address.toLowerCase()}\nZaman: ${ts}` });
const h = { "x-ouroboros-address": acct.address, "x-ouroboros-ts": String(ts), "x-ouroboros-sig": sig };
for (const p of process.argv.slice(3)) {
  const r = await fetch(`http://127.0.0.1:8787${p}`, { headers: h });
  const j = await r.json();
  console.log(p, r.status, JSON.stringify(j).slice(0, 900));
}
