// GET /api/me — imzalı firmanın tek bakiye paneli, faturaları ve finansman durumları (yalnızca kendisi).
import { route } from "../lib/http.js";
import { authenticate, firmSnapshot } from "../lib/server.js";

export default route(async (req) => firmSnapshot(await authenticate(req.headers)));
