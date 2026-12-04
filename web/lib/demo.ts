// engine/src/demo-data.ts ile aynı kurgusal OSB kümesi (firma adları uydurmadır).
export const DEMO_FIRMS = [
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

/** [borçlu, alacaklı, bin TL, vade gün] — engine/src/demo-data.ts INVOICES ile birebir. */
const INVOICES: [number, number, number, number][] = [
  [1, 0, 1_850, 45], [2, 1, 1_200, 40], [3, 2, 1_400, 30], [0, 4, 210, 30], [4, 3, 160, 35], [3, 4, 320, 30],
  [2, 6, 640, 30], [6, 5, 120, 25], [5, 2, 95, 35], [1, 5, 180, 30], [5, 7, 140, 20], [7, 1, 75, 30],
  [3, 8, 260, 30], [8, 0, 90, 30], [0, 7, 230, 25], [7, 3, 60, 30], [3, 9, 520, 20], [9, 1, 310, 30],
  [9, 5, 70, 25], [6, 0, 55, 40], [2, 7, 190, 25], [8, 4, 45, 30], [4, 5, 85, 30], [3, 5, 240, 35],
];

export const demoInvoices = () =>
  INVOICES.map(([debtor, creditor, k, dueDays], i) => ({
    ettn: `DEMO-ETTN-${String(i + 1).padStart(4, "0")}`,
    debtor,
    creditor,
    amountTL: k * 1000,
    dueDays,
  }));
