// YALNIZCA TEST: tarayıcıdaki window.ethereum isteklerini bir test anahtarıyla karşılayan yerel imzacı (EIP-1193 benzeri).
// Uygulamanın parçası değildir; Playwright arayüz testinde sayfaya enjekte edilen ince bir köprüyle kullanılır.
//   TEST_WALLET_PK=0x.. npx tsx scripts/e2e/test-wallet.ts   (port 8899)
import http from "node:http";
import { createWalletClient, defineChain, http as vhttp, type Hex } from "viem";
import { privateKeyToAccount } from "viem/accounts";
import dep from "../../deployments.json" with { type: "json" };

const acct = privateKeyToAccount(process.env.TEST_WALLET_PK as Hex);
const rpcs: Record<number, string> = { [dep.l1.chainId]: dep.l1.walletRpc, [dep.c.chainId]: dep.c.rpc };
let chainId = dep.l1.chainId;
const chain = () => defineChain({ id: chainId, name: String(chainId), nativeCurrency: { name: "x", symbol: "x", decimals: 18 }, rpcUrls: { default: { http: [rpcs[chainId]!] } } });

async function handle(method: string, params: unknown[] = []): Promise<unknown> {
  switch (method) {
    case "eth_requestAccounts":
    case "eth_accounts":
      return [acct.address];
    case "eth_chainId":
      return `0x${chainId.toString(16)}`;
    case "wallet_switchEthereumChain":
      chainId = parseInt((params[0] as { chainId: string }).chainId, 16);
      return null;
    case "wallet_addEthereumChain":
      return null;
    case "personal_sign":
      return acct.signMessage({ message: params[0] as string });
    case "eth_sendTransaction": {
      const t = params[0] as { to: Hex; data?: Hex; value?: Hex; gas?: Hex };
      const w = createWalletClient({ account: acct, chain: chain(), transport: vhttp() });
      return w.sendTransaction({ to: t.to, data: t.data, value: t.value ? BigInt(t.value) : 0n, gas: t.gas ? BigInt(t.gas) : undefined });
    }
    default: {
      const r = await fetch(rpcs[chainId]!, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }) });
      const j = await r.json();
      if (j.error) throw Object.assign(new Error(j.error.message), { code: j.error.code });
      return j.result;
    }
  }
}

http
  .createServer(async (req, res) => {
    res.setHeader("access-control-allow-origin", "*");
    res.setHeader("access-control-allow-headers", "content-type");
    if (req.method === "OPTIONS") return void res.end();
    let body = "";
    for await (const c of req) body += c;
    const { method, params } = JSON.parse(body);
    try {
      res.end(JSON.stringify({ result: await handle(method, params) }));
    } catch (e) {
      res.end(JSON.stringify({ error: { message: (e as Error).message, code: (e as { code?: number }).code ?? -32000 } }));
    }
  })
  .listen(Number(process.env.PORT ?? 8899), () => console.log(`test wallet ${acct.address}`));
