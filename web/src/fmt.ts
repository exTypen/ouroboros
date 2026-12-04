export const tl = (wei: string | bigint, digits = 0) =>
  `${(Number(BigInt(wei) / 10n ** 14n) / 10_000).toLocaleString("tr-TR", { minimumFractionDigits: digits, maximumFractionDigits: digits })} TL`;
export const day = (ts: number) => new Date(ts * 1000).toLocaleDateString("tr-TR", { day: "numeric", month: "short", year: "numeric" });
export const short = (a: string) => `${a.slice(0, 6)}…${a.slice(-4)}`;
export const STATUS = ["—", "Onay bekliyor", "Aktif", "Donduruldu", "Kapandı", "Temerrüt", "İptal"] as const;
export const FSTATUS = ["—", "Talep gönderildi", "Avans ödendi", "Geri ödendi", "Temerrüt", "Havuz reddetti", "İptal (iade)"] as const;
export const FLAG = ["Yok", "Temerrüt", "Konkordato", "Haciz"] as const;
export const FRESH = 7 * 86400;
