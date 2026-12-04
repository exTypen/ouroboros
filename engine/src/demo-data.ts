import { keccak256, toHex } from "viem";
import { Status, type Address, type Edge, type FirmPolicy } from "./types.js";

/**
 * Demo verisi: kurgusal bir OSB tekstil kümesi. Firma adları uydurmadır.
 * Fatura akışı gerçek tedarik zincirine benzer: iplik -> dokuma -> boyahane -> konfeksiyon,
 * yatay hizmetler (nakliye, ambalaj, kimya, bakım) herkese satar ve herkesten alır; döngüler buradan doğar.
 */
export const DEMO_FIRMS: { label: string; tier: number }[] = [
  { label: "Yıldız İplik", tier: 2 },
  { label: "Kardelen Dokuma", tier: 2 },
  { label: "Mavi Boya Apre", tier: 3 },
  { label: "Ege Konfeksiyon", tier: 2 },
  { label: "Doğa Ambalaj", tier: 1 },
  { label: "Hızlı Nakliyat", tier: 3 },
  { label: "Kimtek Kimya", tier: 2 },
  { label: "Usta Makine Bakım", tier: 4 },
  { label: "Anadolu Etiket", tier: 3 },
  { label: "Çınar Fason Dikim", tier: 4 },
];

const addr = (i: number) => `0x${(0xd0a0 + i).toString(16).padStart(40, "0")}` as Address;

/** [borçlu, alacaklı, tutar (bin TL), vade (gün)] — borçlu, alacaklıdan mal/hizmet almıştır. */
const INVOICES: [number, number, number, number][] = [
  [1, 0, 1_850, 45], // dokuma, iplik alır
  [2, 1, 1_200, 40], // boyahane ham kumaş alır (fason)
  [3, 2, 1_400, 30], // konfeksiyon boyalı kumaş alır
  [0, 4, 210, 30], // iplikçi ambalaj alır
  [4, 3, 160, 35], // ambalajcı konfeksiyondan iş kıyafeti alır
  [3, 4, 320, 30], // konfeksiyon koli/poşet alır
  [2, 6, 640, 30], // boyahane boya kimyasalı alır
  [6, 5, 120, 25], // kimya firması nakliye alır
  [5, 2, 95, 35], // nakliyeci branda boyatır
  [1, 5, 180, 30], // dokuma nakliye alır
  [5, 7, 140, 20], // nakliyeci araç bakımı alır
  [7, 1, 75, 30], // bakımcı teknik kumaş alır
  [3, 8, 260, 30], // konfeksiyon etiket alır
  [8, 0, 90, 30], // etiketçi iplik alır
  [0, 7, 230, 25], // iplikçi makine bakımı alır
  [7, 3, 60, 30], // bakımcı iş kıyafeti alır
  [3, 9, 520, 20], // konfeksiyon fason dikim alır
  [9, 1, 310, 30], // fasoncu kumaş alır
  [9, 5, 70, 25], // fasoncu nakliye alır
  [6, 0, 55, 40], // kimya firması numune iplik alır
  [2, 7, 190, 25], // boyahane bakım alır
  [8, 4, 45, 30], // etiketçi ambalaj alır
  [4, 5, 85, 30], // ambalajcı nakliye alır
  [3, 5, 240, 35], // konfeksiyon nakliye alır
];

export function demoDataset(now: number) {
  const firms: FirmPolicy[] = DEMO_FIRMS.map((f, i) => ({
    address: addr(i),
    eligible: true,
    maxGapDays: 30,
    label: f.label,
  }));
  const edges: Edge[] = INVOICES.map(([d, c, k, days], i) => ({
    id: keccak256(toHex(`DEMO-ETTN-${String(i + 1).padStart(4, "0")}`)),
    debtor: addr(d),
    creditor: addr(c),
    remaining: BigInt(k) * 1000n * 10n ** 18n,
    dueDate: now + days * 86400,
    confirmedAt: now - 86400,
    status: Status.Active,
    financed: false,
  }));
  return { firms, edges, invoices: INVOICES };
}
