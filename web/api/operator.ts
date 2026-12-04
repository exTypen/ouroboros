// GET /api/operator — operatör konsolu: firmalar, bayraklar, açık uyuşmazlıklar. Yalnızca ATTESTER/ADMIN.
import { route } from "../lib/http.js";
import { allObligations, authenticate, firmPolicies, HttpError, isOperator, labels, l1, cfg } from "../lib/server.js";
import registryAbi from "../src/abi/OuroborosRegistry.json" with { type: "json" };
import type { Address } from "viem";

export default route(async (req) => {
  const me = await authenticate(req.headers);
  if (!(await isOperator(me))) throw new HttpError(403, "operatör değil");
  const obls = await allObligations();
  const L = labels();
  const addrs = [...new Set([...Object.keys(L), ...obls.flatMap((o) => [o.debtor, o.creditor])].map((a) => a.toLowerCase()))] as Address[];
  const pol = await firmPolicies(addrs);
  const firms = await Promise.all(
    pol.map(async (p) => ({
      ...p,
      firm: await l1().readContract({ address: cfg().l1.OuroborosRegistry, abi: registryAbi, functionName: "firmOf", args: [p.address] }),
    })),
  );
  return {
    firms: JSON.parse(JSON.stringify(firms, (_, v) => (typeof v === "bigint" ? v.toString() : v))),
    disputes: obls.filter((o) => o.status === 3),
    overdue: obls.filter((o) => o.status === 2 && o.dueDate + 7 * 86400 < Date.now() / 1000),
    counts: { obligations: obls.length, active: obls.filter((o) => o.status === 2).length },
  };
});
