// GET /api/plan — mahsup planı. Firma: yalnızca içinde olduğu döngüler (uzak firmalar anonim). Operatör: tüm grafik.
import { route } from "../lib/http.js";
import { authenticate, isOperator, nettingPlan } from "../lib/server.js";

export default route(async (req) => {
  const me = await authenticate(req.headers);
  const wantOperator = new URL(req.url ?? "/", "http://x").searchParams.get("view") === "operator";
  return nettingPlan(wantOperator && (await isOperator(me)) ? "operator" : me);
});
