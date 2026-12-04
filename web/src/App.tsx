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

const PAGES = { overview: "Overview", invoices: "Invoices", netting: "Netting", "early-payment": "Early payment", pool: "Financier pool", network: "Network admin" } as const;
export type Page = keyof typeof PAGES;
const ICON: Record<Page, LucideIcon> = {
  overview: LayoutGrid, invoices: FileText, netting: RefreshCw, "early-payment": Zap, pool: Landmark, network: Network,
};
const fromHash = (): Page => {
  const h = location.hash.replace(/^#\/?/, "") as Page;
  return h in PAGES ? h : "overview";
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
    const t = setInterval(refresh, 8000); // ICM/ICTT states change within seconds
    const u = setInterval(() => tick((x) => x + 1), 1000);
    return () => (clearInterval(t), clearInterval(u));
  }, [refresh]);

  // Operator without a company record: the company menu is meaningless, go straight to the console.
  const opOnly = !!snap && snap.isOperator && !snap.firm.active;
  useEffect(() => {
    if (opOnly && ["overview", "invoices", "netting", "early-payment"].includes(page)) go("network");
  }, [opOnly, page, go]);

  // No session: root shows the landing page, #/login the sign-in screen. After sign-in, go to overview.
  if (!session) {
    if (location.hash !== "#/login") return <Marketing />;
    return <Login onLogin={async () => { setSession(await login(await connect())); go("overview"); }} />;
  }

  const d = snap ? derive(snap, plan) : null;
  const ago = at ? Math.round((Date.now() - at) / 1000) : null;
  const name = snap?.label ?? (snap?.isOperator ? "Network operator" : snap?.firm.active ? "Registered company" : "Unregistered address");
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
              <div className="nav-label">Company</div>
              {item("overview")}
              {item("invoices", d?.invoiceActions, true)}
              {item("netting", d?.cycles)}
              {item("early-payment", d?.financeable.length)}
            </nav>
          )}
          <nav className="nav-group">
            <div className="nav-label">Market</div>
            {item("pool")}
          </nav>
          {snap?.isOperator && (
            <nav className="nav-group">
              <div className="nav-label">Admin</div>
              {item("network")}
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
                <button title="Copy address" aria-label="Copy address" onClick={() => navigator.clipboard.writeText(session.address)}><Copy size={12} /></button>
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
              <div className="t">{name}{snap?.isOperator && snap.firm.active ? <span className="muted"> · operator</span> : null}</div>
              <div className="s">{snap?.firm.active ? `KYB approved · risk tier ${snap.firm.riskTier || "—"}` : short(session.address)}</div>
            </div>
          </div>
          <span className="net" title="Ouroboros L1 and Avalanche Fuji C-Chain">
            <i className={ago !== null && ago < 30 ? "dot" : "dot stale"} />
            L1 {D.l1.chainId} · Fuji · {ago === null ? "connecting" : `${ago}s ago`}
          </span>
        </div>
        {err && <div className="page" style={{ paddingBottom: 0 }}><div className="banner">{err}</div></div>}
        {!snap || !d ? (
          <div className="loading">Reading data from Ouroboros L1…</div>
        ) : (
          <>
            {page === "overview" && <Panel s={snap} d={d} plan={plan} refresh={refresh} go={go} />}
            {page === "invoices" && <Invoices s={snap} d={d} refresh={refresh} go={go} />}
            {page === "netting" && <Cycles s={snap} d={d} plan={plan} refresh={refresh} />}
            {page === "early-payment" && <Financing s={snap} d={d} refresh={refresh} />}
            {page === "pool" && <Lp me={session.address} />}
            {page === "network" && (snap.isOperator ? <Operator session={session} /> : <div className="loading">This section is for network operators only.</div>)}
          </>
        )}
        <footer className="footer">
          Demo: <Mock>Fuji test {D.c.stableSymbol}</Mock> <Mock>e-invoice: GİB simulated</Mock> <Mock>KYB: operator approval</Mock>
          <span>· contracts, ICM, ICTT and L1 precompiles are real</span>
        </footer>
      </div>
      <TxToasts />
    </div>
  );
}

