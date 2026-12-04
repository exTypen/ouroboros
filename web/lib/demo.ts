// engine/src/demo-data.ts ile aynı kurgusal ticari ağ (firma adları uydurmadır).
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

/** [borçlu, alacaklı, USDC sent, vade gün] — engine/src/demo-data.ts INVOICES ile birebir. */
const INVOICES: [number, number, number, number][] = [
  [1, 0, 740, 45], [2, 1, 480, 40], [3, 2, 560, 30], [0, 4, 84, 30], [4, 3, 64, 35], [3, 4, 128, 30],
  [2, 6, 256, 30], [6, 5, 48, 25], [5, 2, 38, 35], [1, 5, 72, 30], [5, 7, 56, 20], [7, 1, 30, 30],
  [3, 8, 104, 30], [8, 0, 36, 30], [0, 7, 92, 25], [7, 3, 24, 30], [3, 9, 208, 20], [9, 1, 124, 30],
  [9, 5, 28, 25], [6, 0, 22, 40], [2, 7, 76, 25], [8, 4, 18, 30], [4, 5, 34, 30], [3, 5, 96, 35],
];

export const demoInvoices = () =>
  INVOICES.map(([debtor, creditor, k, dueDays], i) => ({
    ettn: `DEMO-ETTN-${String(i + 1).padStart(4, "0")}`,
    debtor,
    creditor,
    amountUsdc: (k / 100).toFixed(2),
    dueDays,
  }));
