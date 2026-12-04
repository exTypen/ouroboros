import type { IncomingMessage, ServerResponse } from "node:http";
import { HttpError } from "./server.js";

/** API uç noktaları için ortak JSON sarmalayıcı (server/index.ts kullanır). */
export const route =
  (fn: (req: IncomingMessage) => Promise<unknown>) => async (req: IncomingMessage, res: ServerResponse) => {
    res.setHeader("content-type", "application/json");
    res.setHeader("cache-control", "no-store");
    try {
      const body = await fn(req);
      res.statusCode = 200;
      res.end(JSON.stringify(body));
    } catch (e) {
      const status = e instanceof HttpError ? e.status : 500;
      if (status === 500) console.error(e);
      res.statusCode = status;
      res.end(JSON.stringify({ error: e instanceof Error ? e.message : String(e) }));
    }
  };
