import { useCallback, useEffect, useState } from "react";
import { type LucideIcon, Copy, FileText, Landmark, LayoutGrid, Network, RefreshCw, Zap } from "lucide-react";
import { api, login, type Plan, type Session, type Snapshot } from "./api";
import { connect, D } from "./chain";
import { derive } from "./derive";
import { short } from "./fmt";
import { Mark, Mock, TxToasts } from "./ui";
import Login from "./Login";
import Marketing from "./Marketing";
import Panel from "./screens/Panel";
import Invoices from "./screens/Invoices";
import Cycles from "./screens/Cycles";
import Financing from "./screens/Financing";
import Lp from "./screens/Lp";
import Operator from "./screens/Operator";

const PAGES = { genel: "Genel bakış", faturalar: "Faturalar", mahsup: "Mahsup", "erken-odeme": "Erken ödeme", finansor: "Finansör havuzu", operator: "Ağ yönetimi" } as const;
export type Page = keyof typeof PAGES;
const ICON: Record<Page, LucideIcon> = {
  genel: LayoutGrid, faturalar: FileText, mahsup: RefreshCw, "erken-odeme": Zap, finansor: Landmark, operator: Network,
};
const fromHash = (): Page => {
  const h = location.hash.replace(/^#\/?/, "") as Page;
  return h in PAGES ? h : "genel";
};

export default function App() {
  const [session, setSession] = useState<Session | null>(null);
  const [page, setPage] = useState<Page>(fromHash());
  const [snap, setSnap] = useState<Snapshot | null>(null);
  const [plan, setPlan] = useState<Plan | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [at, setAt] = useState<number>(0);
  const [, tick] = useState(0);

  const go = useCallback((p: Page) => {
    location.hash = `/${p}`;
    setPage(p);
    window.scrollTo(0, 0);
  }, []);
  useEffect(() => {
    const on = () => setPage(fromHash());
    window.addEventListener("hashchange", on);
    return () => window.removeEventListener("hashchange", on);
  }, []);

  const refresh = useCallback(async () => {
    if (!session) return;
    try {
      const [s, p] = await Promise.all([api<Snapshot>("/api/me", session), api<Plan>("/api/plan", session)]);
      setSnap(s);
      setPlan(p);
      setErr(null);
      setAt(Date.now());
    } catch (e) {
      setErr((e as Error).message);
    }
  }, [session]);

  useEffect(() => {
    void refresh();
    const t = setInterval(refresh, 8000); // ICM/ICTT durumları birkaç saniyede değişir
    const u = setInterval(() => tick((x) => x + 1), 1000);
    return () => (clearInterval(t), clearInterval(u));
  }, [refresh]);

  // Firma kaydı olmayan operatör: firma menüsü anlamsız, doğrudan konsola.
  const opOnly = !!snap && snap.isOperator && !snap.firm.active;
  useEffect(() => {
    if (opOnly && ["genel", "faturalar", "mahsup", "erken-odeme"].includes(page)) go("operator");
  }, [opOnly, page, go]);

  // Oturum yokken: kök adres tanıtım sayfası, #/giris giriş ekranı. Girişten sonra genel bakışa.
  if (!session) {
    if (location.hash !== "#/giris") return <Marketing />;
    return <Login onLogin={async () => { setSession(await login(await connect())); go("genel"); }} />;
  }

  const d = snap ? derive(snap, plan) : null;
  const ago = at ? Math.round((Date.now() - at) / 1000) : null;
  const name = snap?.label ?? (snap?.isOperator ? "Ağ operatörü" : snap?.firm.active ? "Kayıtlı firma" : "Kayıtsız adres");
  const item = (p: Page, n?: number | null, warn?: boolean) => {
    const I = ICON[p];
    return (
      <button key={p} className={p === page ? "nav-item active" : "nav-item"} onClick={() => go(p)}>
        <I size={17} strokeWidth={1.75} />
        {PAGES[p]}
        {n ? <span className={warn ? "nav-count warn" : "nav-count"}>{n}</span> : null}
      </button>
    );
  };

  return (
    <div className="shell">
      <aside className="side">
        <div className="side-top"><div className="brand"><Mark /><span className="brand-text">ouroboros</span></div></div>
        <div className="side-nav">
          {!opOnly && (
            <nav className="nav-group">
              <div className="nav-label">Firma</div>
              {item("genel")}
              {item("faturalar", d?.invoiceActions, true)}
              {item("mahsup", d?.cycles)}
              {item("erken-odeme", d?.financeable.length)}
            </nav>
          )}
          <nav className="nav-group">
            <div className="nav-label">Piyasa</div>
            {item("finansor")}
          </nav>
          {snap?.isOperator && (
            <nav className="nav-group">
              <div className="nav-label">Yönetim</div>
              {item("operator")}
            </nav>
          )}
        </div>
        <div className="side-foot">
          <div className="who">
            <span className="avatar">{name.slice(0, 1)}</span>
            <div style={{ minWidth: 0 }}>
              <div className="who-name">{name}</div>
              <div className="who-addr">
                {short(session.address)}
                <button title="Adresi kopyala" aria-label="Adresi kopyala" onClick={() => navigator.clipboard.writeText(session.address)}><Copy size={12} /></button>
              </div>
            </div>
          </div>
        </div>
      </aside>

      <div className="content">
        <div className="topbar">
          <div className="firm-switch">
            <span className="avatar sq">{name.slice(0, 1)}</span>
            <div>
              <div className="t">{name}{snap?.isOperator && snap.firm.active ? <span className="muted"> · operatör</span> : null}</div>
              <div className="s">{snap?.firm.active ? `KYB onaylı · risk sınıfı ${snap.firm.riskTier || "—"}` : short(session.address)}</div>
            </div>
          </div>
          <span className="net" title="Ouroboros L1 ve Avalanche Fuji C-Chain">
            <i className={ago !== null && ago < 30 ? "dot" : "dot stale"} />
            L1 {D.l1.chainId} · Fuji · {ago === null ? "bağlanıyor" : `${ago} sn önce`}
          </span>
        </div>
        {err && <div className="page" style={{ paddingBottom: 0 }}><div className="banner">{err}</div></div>}
        {!snap || !d ? (
          <div className="loading">Ouroboros L1'den veriler okunuyor…</div>
        ) : (
          <>
            {page === "genel" && <Panel s={snap} d={d} plan={plan} refresh={refresh} go={go} />}
            {page === "faturalar" && <Invoices s={snap} d={d} refresh={refresh} go={go} />}
            {page === "mahsup" && <Cycles s={snap} d={d} plan={plan} refresh={refresh} />}
            {page === "erken-odeme" && <Financing s={snap} d={d} refresh={refresh} />}
            {page === "finansor" && <Lp me={session.address} />}
            {page === "operator" && (snap.isOperator ? <Operator session={session} /> : <div className="loading">Bu bölüm yalnızca ağ operatörleri içindir.</div>)}
          </>
        )}
        <footer className="footer">
          Demo: <Mock>Fuji test {D.c.stableSymbol}</Mock> <Mock>e-Fatura: GİB simüle</Mock> <Mock>KYB: operatör onayı</Mock>
          <span>· kontratlar, ICM, ICTT ve L1 precompile'ları gerçek</span>
        </footer>
      </div>
      <TxToasts />
    </div>
  );
}

