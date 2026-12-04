import { encodeFunctionData, keccak256, toHex, parseAbi } from "viem";
import type { Cycle, Hex32 } from "./types.js";

export const ledgerAbi = parseAbi([
  "function settleCycle(bytes32[] ids, uint128 amount) returns (uint256)",
  "function reconfirm(bytes32 id)",
  "function payDue(bytes32 id)",
  "event CycleSettled(uint256 indexed cycleId, bytes32[] ids, uint256 amount)",
]);

/** Kontrattaki settleCycle çağrısının calldata'sı (keeper/relayer imzalayıp gönderir). */
export function settleCalldata(c: Cycle): `0x${string}` {
  return encodeFunctionData({ abi: ledgerAbi, functionName: "settleCycle", args: [c.ids, c.amount] });
}

/** ETTN (e-Fatura evrensel no.) -> kenar kimliği. Zincirde yalnızca hash durur. */
export function ettnToId(ettn: string): Hex32 {
  return keccak256(toHex(ettn.trim().toUpperCase()));
}
