import { route } from "../lib/http.js";
import { l1 } from "../lib/server.js";

export default route(async () => ({ ok: true, l1ChainId: await l1().getChainId() }));
