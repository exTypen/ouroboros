import { useEffect, useState, type ReactNode } from "react";
import { MoreHorizontal } from "lucide-react";
import type { TxResult } from "./chain";
import { D } from "./chain";
import { num } from "./fmt";

export const PageHead = ({ title, sub, actions }: { title: string; sub?: ReactNode; actions?: ReactNode }) => (
  <div className="page-head">
    <div>
      <h1>{title}</h1>
      {sub && <div className="page-sub">{sub}</div>}
    </div>
    {actions && <div className="page-actions">{actions}</div>}
  </div>
);

export const Card = ({ title, sub, aside, children, foot, tone, flush }: { title?: ReactNode; sub?: ReactNode; aside?: ReactNode; children?: ReactNode; foot?: ReactNode; tone?: "tint" | "alert"; flush?: boolean }) => (
  <section className={`card ${tone ?? ""}`}>
    {(title || aside) && (
      <div className="card-head">
        <div>
          {title && <div className="card-title">{title}</div>}
          {sub && <div className="card-sub">{sub}</div>}
        </div>
        {aside}
      </div>
    )}
    {children !== undefined && <div className={flush ? "card-body flush" : "card-body"}>{children}</div>}
    {foot && <div className="card-foot">{foot}</div>}
  </section>
);

/** Tutar: rakam büyük, para birimi küçük ve soluk. */
export const Amount = ({ v, digits = 2, sign, cur = D.c.stableSymbol }: { v: string | bigint; digits?: number; sign?: "+" | "−"; cur?: string }) => (
  <span className="num">{sign}{num(v, digits)}<span className="amt-cur">{cur}</span></span>
);

export const Metric = ({ label, children, sub, tone, hero, icon }: { label: ReactNode; children: ReactNode; sub?: ReactNode; tone?: "good" | "warn" | "bad"; hero?: boolean; icon?: ReactNode }) => (
  <div className={`metric ${tone ?? ""}`}>
    <div className="metric-label">{icon && <span className="icon-chip">{icon}</span>}{label}</div>
    <div className={hero ? "metric-value hero" : "metric-value"}>{children}</div>
    {sub && <div className="metric-sub">{sub}</div>}
  </div>
);

export const Meter = ({ value, max, cap, tone }: { value: bigint | number; max: bigint | number; cap?: number; tone?: "warn" | "bad" }) => {
  const r = Number(max) > 0 ? Math.min(1, Number(value) / Number(max)) : 0;
  return (
    <div className={`meter ${tone ?? ""}`}>
      <span style={{ width: `${r * 100}%` }} />
      {cap !== undefined && <i className="cap" style={{ left: `${cap * 100}%` }} />}
    </div>
  );
};

export const Badge = ({ children, tone }: { children: ReactNode; tone?: string }) => <span className={`badge ${tone ?? ""}`}>{children}</span>;

export const Mock = ({ children }: { children: ReactNode }) => <span className="mock" title="Hackathon demosunda simüle edilen parça (README 13)">{children}</span>;

export const Empty = ({ title, children }: { title: string; children?: ReactNode }) => (
  <div className="empty">
    <div className="empty-title">{title}</div>
    {children}
  </div>
);

/** Satır sonundaki ikincil işlemler: yerel <details> menüsü (bağımlılık yok). */
export const Menu = ({ children }: { children: ReactNode }) => (
  <details className="menu">
    <summary aria-label="Diğer işlemler"><MoreHorizontal size={16} /></summary>
    <div className="menu-body">{children}</div>
  </details>
);

/** Zincir işlemi düğmesi: bekleme durumu, hata ve explorer bağlantısı. */
export function TxButton({ label, run, onDone, kind, size, disabled, title }: { label: string; run: () => Promise<TxResult | TxResult[]>; onDone?: () => void; kind?: "primary" | "ghost" | "danger" | "pill" | "ghost-dark"; size?: "sm"; disabled?: boolean; title?: string }) {
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  return (
    <span className="txbtn">
      <button
        className={`${kind ?? "primary"} ${size ?? ""}`}
        disabled={busy || disabled}
        title={title}
        onClick={async () => {
          setBusy(true);
          setErr(null);
          try {
            const r = await run();
            const list = Array.isArray(r) ? r : [r];
            // Ekran yenilenince düğme kaybolabilir (ör. mahsup edilen döngü); onay uygulama düzeyinde kalır.
            window.dispatchEvent(new CustomEvent("ouroboros-tx", { detail: { label, txs: list } }));
            onDone?.();
          } catch (e) {
            const m = (e as { shortMessage?: string }).shortMessage ?? (e as Error).message;
            setErr(m.length > 90 ? `${m.slice(0, 90)}…` : m);
            window.dispatchEvent(new CustomEvent("ouroboros-tx", { detail: { label, txs: [], error: m } }));
          } finally {
            setBusy(false);
          }
        }}
      >
        {busy ? "Cüzdanda onay bekleniyor…" : label}
      </button>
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
    <div className="toasts" role="status">
      {items.map((it) => (
        <div key={it.at} className={it.error ? "toast bad" : "toast"}>
          <b>{it.error ? "İşlem başarısız" : "İşlem onaylandı"} · {it.label}</b>
          {it.error && <span className="err">{it.error.slice(0, 160)}</span>}
          {it.txs.map((r) =>
            r.url ? <a key={r.hash} href={r.url} target="_blank" rel="noreferrer">{r.chain === "l1" ? "Ouroboros L1" : "C-Chain"} işlem kaydı ↗</a> : <span key={r.hash} className="mono">{r.chain === "l1" ? "Ouroboros L1" : "C-Chain"} · {r.hash.slice(0, 14)}…</span>,
          )}
          <button aria-label="Kapat" onClick={() => setItems((x) => x.filter((y) => y !== it))}>×</button>
        </div>
      ))}
    </div>
  );
}

export const Mark = () => (
  <span className="brand-mark" aria-hidden>
    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round"><path d="M20 12a8 8 0 1 1-2.34-5.66" /><path d="M20 4v4h-4" /></svg>
  </span>
);
