// rpc-gate — Ouroboros L1 için token'lı, metot-kısıtlı JSON-RPC vekili (bağımlılıksız, Node >= 18).
//
// Neden: L1 düğümleri validatorOnly + kapalı RPC ile çalışır (ticari sır). Jüri ve denetçiler zinciri
// yine de doğrulayabilmeli. Bu vekil, URL içindeki token'a göre rol belirler ve yalnızca izinli metotları iletir.
//
//   POST /v/<token>     -> rol (URL'de token: check-submission.mjs başlık gönderemediği için)
//   POST /  + Authorization: Bearer <token>
//   GET  /health
//
// Roller:
//   verifier : zincir kimliği, blok başlığı, kontrat kodu, makbuz. eth_call / getLogs / getStorageAt YOK.
//              txAllowlist verilirse yalnızca o tx'lerin makbuz/tx'i döner (ör. hackathon.json demoTransactions).
//   wallet   : firma cüzdanı (MetaMask) için: nonce, gaz, tx gönderme, makbuz. Yanıtlar temizlenir: makbuzlardan
//              log'lar, bloklardan tx listesi silinir (başkasının fatura olaylarını okuyamasın). Yazma yetkisini
//              zaten TxAllowList belirler; bu token herkese açık arayüzde durabilir.
//   operator : admin_/debug_/personal_ hariç her şey (konsorsiyum içi araçlar, keeper, mahsup motoru).
//
// Yapılandırma: RPC_GATE_CONFIG=config.json  { "upstream": "...", "port": 8545, "tokens": [ { "sha256": "...", "role": "verifier", "label": "jury", "txAllowlist": ["0x.."] } ] }
// Token'lar düz metin saklanmaz; yalnızca sha256 özeti. Yeni token: node server.mjs --new-token
import http from "node:http";
import { createHash, randomBytes, timingSafeEqual } from "node:crypto";
import { readFileSync } from "node:fs";

if (process.argv.includes("--new-token")) {
  const t = randomBytes(24).toString("base64url");
  console.log(JSON.stringify({ token: t, sha256: sha(t) }, null, 2));
  process.exit(0);
}

const cfg = JSON.parse(readFileSync(process.env.RPC_GATE_CONFIG ?? new URL("./config.json", import.meta.url), "utf8"));
const UPSTREAM = process.env.RPC_GATE_UPSTREAM ?? cfg.upstream;
const PORT = Number(process.env.PORT ?? cfg.port ?? 8545);
const MAX_BATCH = 20;
const RATE = { windowMs: 60_000, max: cfg.ratePerMinute ?? 300 };

const VERIFIER = new Set([
  "eth_chainId",
  "net_version",
  "web3_clientVersion",
  "eth_blockNumber",
  "eth_getBlockByNumber",
  "eth_getBlockByHash",
  "eth_getCode",
  "eth_getTransactionReceipt",
  "eth_getTransactionByHash",
]);
const TX_SCOPED = new Set(["eth_getTransactionReceipt", "eth_getTransactionByHash"]);
const WALLET = new Set([
  "eth_chainId",
  "net_version",
  "web3_clientVersion",
  "eth_blockNumber",
  "eth_getBlockByNumber",
  "eth_getBlockByHash",
  "eth_gasPrice",
  "eth_maxPriorityFeePerGas",
  "eth_feeHistory",
  "eth_estimateGas",
  "eth_getTransactionCount",
  "eth_getBalance",
  "eth_getCode",
  "eth_sendRawTransaction",
  "eth_getTransactionReceipt",
]);
const OPERATOR_DENY = /^(admin_|debug_|personal_|miner_|txpool_)/;

const tokens = cfg.tokens.map((t) => ({ ...t, digest: Buffer.from(t.sha256, "hex"), tx: t.txAllowlist ? new Set(t.txAllowlist.map((h) => h.toLowerCase())) : null }));
const hits = new Map();

function sha(s) {
  return createHash("sha256").update(s).digest("hex");
}
function lookup(token) {
  if (!token) return null;
  const d = Buffer.from(sha(token), "hex");
  return tokens.find((t) => t.digest.length === d.length && timingSafeEqual(t.digest, d)) ?? null;
}
/** Token başına dakikalık sınır (HTTP isteği başına; bir batch tek istek sayılır). Token'da ratePerMinute verilebilir. */
function rateOk(t) {
  const now = Date.now();
  const h = (hits.get(t.label) ?? []).filter((x) => now - x < RATE.windowMs);
  h.push(now);
  hits.set(t.label, h);
  return h.length <= (t.ratePerMinute ?? RATE.max);
}
const err = (id, code, message) => ({ jsonrpc: "2.0", id: id ?? null, error: { code, message } });

/** null = izinli; aksi halde hata nesnesi. Parametreler gerekirse daraltılır (tam blok gövdesi verilmez). */
function authorize(t, req) {
  const m = req?.method;
  if (typeof m !== "string") return err(req?.id, -32600, "invalid request");
  if (t.role === "operator") return OPERATOR_DENY.test(m) ? err(req.id, -32001, `method ${m} not allowed`) : null;
  if (t.role === "wallet") {
    if (!WALLET.has(m)) return err(req.id, -32001, `method ${m} not allowed for role wallet`);
    if ((m === "eth_getBlockByNumber" || m === "eth_getBlockByHash") && Array.isArray(req.params)) req.params[1] = false;
    return null;
  }
  if (!VERIFIER.has(m)) return err(req.id, -32001, `method ${m} not allowed for role verifier`);
  if ((m === "eth_getBlockByNumber" || m === "eth_getBlockByHash") && Array.isArray(req.params)) req.params[1] = false; // tx gövdeleri yok
  if (TX_SCOPED.has(m) && t.tx) {
    const h = String(req.params?.[0] ?? "").toLowerCase();
    if (!t.tx.has(h)) return err(req.id, -32001, "transaction not in this token's allowlist");
  }
  return null;
}

/** Cüzdan rolü: başkalarının işlem içeriği ve olayları dışarı sızmasın. */
function sanitizeForWallet(method, r) {
  if (!r || !r.result || typeof r.result !== "object") return;
  if (method === "eth_getTransactionReceipt") {
    r.result.logs = [];
    r.result.logsBloom = "0x" + "0".repeat(512);
  }
  if (method === "eth_getBlockByNumber" || method === "eth_getBlockByHash") r.result.transactions = [];
}

async function forward(body) {
  const r = await fetch(UPSTREAM, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body), signal: AbortSignal.timeout(15_000) });
  return r.json();
}

const server = http.createServer(async (req, res) => {
  const send = (status, obj) => {
    res.writeHead(status, { "content-type": "application/json", "access-control-allow-origin": "*", "access-control-allow-headers": "content-type, authorization" });
    res.end(JSON.stringify(obj));
  };
  if (req.method === "OPTIONS") return send(204, {});
  if (req.method === "GET" && req.url === "/health") return send(200, { ok: true });
  if (req.method !== "POST") return send(405, err(null, -32600, "POST only"));

  const m = req.url?.match(/^\/v\/([A-Za-z0-9_-]{16,})\/?$/);
  const bearer = req.headers.authorization?.match(/^Bearer\s+(.+)$/)?.[1];
  const t = lookup(m?.[1] ?? bearer);
  if (!t) return send(401, err(null, -32001, "missing or invalid token"));
  if (!rateOk(t)) return send(429, err(null, -32005, "rate limited"));

  let body = "";
  for await (const c of req) {
    body += c;
    if (body.length > 256_000) return send(413, err(null, -32600, "body too large"));
  }
  let parsed;
  try {
    parsed = JSON.parse(body);
  } catch {
    return send(400, err(null, -32700, "parse error"));
  }
  const batch = Array.isArray(parsed);
  const reqs = batch ? parsed : [parsed];
  if (reqs.length === 0 || reqs.length > MAX_BATCH) return send(400, err(null, -32600, "bad batch size"));

  const out = [];
  const allowed = [];
  for (const r of reqs) {
    const denied = authorize(t, r);
    if (denied) out.push(denied);
    else allowed.push(r);
  }
  try {
    if (allowed.length) {
      const up = await forward(allowed);
      const list = Array.isArray(up) ? up : [up];
      if (t.role === "wallet") {
        const methodOf = new Map(allowed.map((r) => [JSON.stringify(r.id), r.method]));
        for (const r of list) sanitizeForWallet(methodOf.get(JSON.stringify(r.id)), r);
      }
      out.push(...list);
    }
  } catch (e) {
    return send(502, err(null, -32603, "upstream unavailable"));
  }
  console.log(JSON.stringify({ t: new Date().toISOString(), who: t.label, role: t.role, methods: reqs.map((r) => r?.method), denied: reqs.length - allowed.length }));
  send(200, batch ? out : out[0]);
});

const HOST = process.env.HOST ?? "127.0.0.1"; // dışarıya yalnızca TLS ters vekil (Caddy) üzerinden
server.listen(PORT, HOST, () => console.log(`rpc-gate ${HOST}:${PORT} -> ${UPSTREAM} (${tokens.length} token)`));
