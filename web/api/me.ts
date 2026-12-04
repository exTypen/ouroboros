// GET /api/me — the signed-in company's single-balance panel, invoices and financing states (own data only).
import { route } from "../lib/http.js";
import { authenticate, firmSnapshot } from "../lib/server.js";

export default route(async (req) => firmSnapshot(await authenticate(req.headers)));
