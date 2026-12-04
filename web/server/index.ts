// Üretim API sunucusu: api/*.ts fonksiyonlarını tek Node sürecinde /api/<ad> altında sunar.
// `npm run build:api` bunu dist-api/server.mjs olarak tek dosyaya paketler (bağımlılıklar dahil).
//   PORT=8787 L1_RPC_URL=<operatör erişimli rpc-gate URL'i> node dist-api/server.mjs
import http from "node:http";
import health from "../api/health.js";
import me from "../api/me.js";
import operator from "../api/operator.js";
import plan from "../api/plan.js";

const routes: Record<string, (req: http.IncomingMessage, res: http.ServerResponse) => Promise<void>> = {
  "/api/health": health,
  "/api/me": me,
  "/api/operator": operator,
  "/api/plan": plan,
};

if (!process.env.L1_RPC_URL) {
  console.error("L1_RPC_URL tanımlı değil");
  process.exit(1);
}

const server = http.createServer((req, res) => {
  const h = routes[new URL(req.url ?? "/", "http://x").pathname];
  if (!h || req.method !== "GET") return void res.writeHead(h ? 405 : 404).end();
  h(req, res).catch((e) => {
    console.error(e);
    if (!res.headersSent) res.writeHead(500);
    res.end();
  });
});
server.requestTimeout = 30_000; // yavaş istemci soketi tutamasın
server.headersTimeout = 10_000;
server.keepAliveTimeout = 65_000; // Caddy'nin bağlantı havuzundan uzun

const port = Number(process.env.PORT ?? 8787);
server.listen(port, "127.0.0.1", () => console.log(`ouroboros api :${port}`));

// systemd stop/restart: yeni istek alma, açık istekleri bitir, 10 sn'de zorla çık.
for (const sig of ["SIGTERM", "SIGINT"] as const)
  process.on(sig, () => {
    server.close(() => process.exit(0));
    setTimeout(() => process.exit(1), 10_000).unref();
  });
