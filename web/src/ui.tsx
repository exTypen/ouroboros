import { useEffect, useState, type ReactNode } from "react";
import type { TxResult } from "./chain";

export const Card = ({ title, children, hint }: { title: string; children: ReactNode; hint?: string }) => (
  <section className="card">
    <div className="card-title">{title}</div>
    {children}
    {hint && <div className="hint">{hint}</div>}
  </section>
);

export const Stat = ({ label, value, sub, tone }: { label: string; value: string; sub?: string; tone?: "good" | "warn" | "bad" }) => (
  <div className={`stat ${tone ?? ""}`}>
    <div className="stat-label">{label}</div>
    <div className="stat-value">{value}</div>
    {sub && <div className="stat-sub">{sub}</div>}
  </div>
);

export const Badge = ({ children, tone }: { children: ReactNode; tone?: string }) => <span className={`badge ${tone ?? ""}`}>{children}</span>;

export const Mock = ({ children }: { children: ReactNode }) => <span className="mock" title="Hackathon demosunda simüle edilen parça (README 13)">{children}</span>;

/** Zincir işlemi düğmesi: bekleme durumu, hata ve explorer bağlantısı. */
export function TxButton({ label, run, onDone, kind }: { label: string; run: () => Promise<TxResult | TxResult[]>; onDone?: () => void; kind?: "primary" | "ghost" | "danger" }) {
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [res, setRes] = useState<TxResult[] | null>(null);
  return (
    <span className="txbtn">
      <button
        className={kind ?? "primary"}
        disabled={busy}
        onClick={async () => {
          setBusy(true);
          setErr(null);
          try {
            const r = await run();
            const list = Array.isArray(r) ? r : [r];
            setRes(list);
            // Ekran yenilenince düğme kaybolabilir (ör. mahsup edilen döngü); onay uygulama düzeyinde kalır.
            window.dispatchEvent(new CustomEvent("ouroboros-tx", { detail: { label, txs: list } }));
            onDone?.();
          } catch (e) {
            const m = (e as { shortMessage?: string }).shortMessage ?? (e as Error).message;
            setErr(m);
            window.dispatchEvent(new CustomEvent("ouroboros-tx", { detail: { label, txs: [], error: m } }));
          } finally {
            setBusy(false);
          }
        }}
      >
        {busy ? "İmza / onay bekleniyor…" : label}
      </button>
      {res?.map((r) => (r.url ? <a key={r.hash} className="txlink" href={r.url} target="_blank" rel="noreferrer">işlem kaydı ↗</a> : <span key={r.hash} className="txlink">işlem {r.hash.slice(0, 10)}… ({r.chain === "l1" ? "Ouroboros L1" : "C-Chain"})</span>))}
      {err && <span className="err">{err}</span>}
    </span>
  );
}

/** Son zincir işlemleri: ekran değişse de görünür kalır. */
export function TxToasts() {
  const [items, setItems] = useState<{ label: string; txs: TxResult[]; at: number; error?: string }[]>([]);
  useEffect(() => {
    const on = (e: Event) => setItems((x) => [{ ...(e as CustomEvent).detail, at: Date.now() }, ...x].slice(0, 4));
    window.addEventListener("ouroboros-tx", on);
    return () => window.removeEventListener("ouroboros-tx", on);
  }, []);
  if (!items.length) return null;
  return (
    <div className="toasts">
      {items.map((it) => (
        <div key={it.at} className={it.error ? "toast bad" : "toast"}>
          <b>{it.error ? "✗" : "✓"} {it.label}</b>
          {it.error && <span className="err">{it.error.slice(0, 160)}</span>}
          {it.txs.map((r) =>
            r.url ? <a key={r.hash} href={r.url} target="_blank" rel="noreferrer">{r.chain === "l1" ? "Ouroboros L1" : "C-Chain"} işlem kaydı ↗</a> : <span key={r.hash}>{r.chain === "l1" ? "Ouroboros L1" : "C-Chain"} · {r.hash.slice(0, 12)}…</span>,
          )}
          <button className="ghost" onClick={() => setItems((x) => x.filter((y) => y !== it))}>×</button>
        </div>
      ))}
    </div>
  );
}
