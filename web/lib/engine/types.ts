/** Zincirdeki OuroborosLedger.Status ile aynı sıra. */
export enum Status {
  None = 0,
  Proposed = 1,
  Active = 2,
  Frozen = 3,
  Closed = 4,
  Defaulted = 5,
  Cancelled = 6,
}

export type Address = `0x${string}`;
export type Hex32 = `0x${string}`;

/** Ledger'daki bir borç kenarı (debtor -> creditor). Tutarlar stabil coin'in en küçük birimi (USDC: 6 ondalık). */
export interface Edge {
  id: Hex32; // keccak256(ETTN)
  debtor: Address;
  creditor: Address;
  remaining: bigint;
  dueDate: number; // unix saniye
  confirmedAt: number; // unix saniye
  status: Status;
  financed: boolean;
}

/** Registry'den firma politikası. */
export interface FirmPolicy {
  address: Address;
  eligible: boolean; // aktif + nettingOptIn + bayraksız
  maxGapDays: number; // vade farkı toleransı
  label?: string;
}

export interface Cycle {
  ids: Hex32[];
  amount: bigint;
  firms: Address[]; // ids[i].debtor sırası
  dueSpreadDays: number;
}

/** Zincir sabitleri: OuroborosLedger ile birebir aynı olmalı (test bunu doğrular). */
export const CHAIN_RULES = {
  FRESHNESS_WINDOW: 7 * 24 * 3600,
  MAX_CYCLE_LENGTH: 8,
  MIN_CYCLE_LENGTH: 2,
} as const;

export interface PlanOptions {
  now: number;
  maxCycleLength?: number; // varsayılan 8
  /** Bir döngüde en az bu kadar tutar silinmiyorsa gaz harcamaya değmez (token birimi). */
  minAmount?: bigint;
  /** Arama bütçesi (DFS düğüm ziyareti). Büyük grafiklerde süreyi sınırlar. */
  searchBudget?: number;
}

export interface Plan {
  cycles: Cycle[];
  /** Taze değil: alacaklının uygulamada yeniden teyit etmesi gereken kenarlar. */
  needsReconfirm: Hex32[];
  stats: PlanStats;
}

export interface PlanStats {
  edgesConsidered: number;
  grossBefore: bigint; // uygun kenarların toplam kalanı
  grossAfter: bigint;
  netted: bigint; // Σ (döngü tutarı × uzunluk)
  /** Teorik alt sınır: Σ max(net pozisyon, 0). Hiçbir mahsup brüt borcu bunun altına indiremez. */
  lowerBound: bigint;
  /** netted / (grossBefore - lowerBound): teorik olarak silinebilecek borcun yüzde kaçı silindi. */
  efficiencyBps: number;
}
