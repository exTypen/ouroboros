// Yerel geliştirme: api/*.ts fonksiyonlarını Vercel'deki gibi /api/<ad> altında sunar (port 8787).
//   L1_RPC_URL=<operatör erişimli L1 RPC> npx tsx scripts/dev-api.ts
import http from "node:http";
import { readdirSync } from "node:fs";

const routes = new Map<string, (req: http.IncomingMessage, res: http.ServerResponse) => Promise<void>>();
for (const f of readdirSync(new URL("../api/", import.meta.url))) {
  if (!f.endsWith(".ts")) continue;
  const mod = await import(new URL(`../api/${f}`, import.meta.url).href);
  routes.set(`/api/${f.replace(/\.ts$/, "")}`, mod.default);
}
http
  .createServer((req, res) => {
    const h = routes.get(new URL(req.url ?? "/", "http://x").pathname);
    if (!h) return void res.writeHead(404).end();
    void h(req, res);
  })
  .listen(8787, () => console.log(`dev api :8787 -> ${[...routes.keys()].join(", ")}`));
