// Production API server: serves the api/*.ts functions under /api/<name> in a single Node process.
// `npm run build:api` bundles this into a single file, dist-api/server.mjs (dependencies included).
//   PORT=8787 L1_RPC_URL=<operator-access rpc-gate URL> node dist-api/server.mjs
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
  console.error("L1_RPC_URL is not set");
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
server.requestTimeout = 30_000; // slow clients cannot hold the socket
server.headersTimeout = 10_000;
server.keepAliveTimeout = 65_000; // longer than Caddy's connection pool

const port = Number(process.env.PORT ?? 8787);
server.listen(port, "127.0.0.1", () => console.log(`ouroboros api :${port}`));

// systemd stop/restart: stop accepting requests, finish open ones, force exit after 10 s.
for (const sig of ["SIGTERM", "SIGINT"] as const)
  process.on(sig, () => {
    server.close(() => process.exit(0));
    setTimeout(() => process.exit(1), 10_000).unref();
  });
