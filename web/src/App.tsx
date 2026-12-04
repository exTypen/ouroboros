import { useCallback, useEffect, useState } from "react";
import { api, login, type Plan, type Session, type Snapshot } from "./api";
import { connect, D } from "./chain";
import { short } from "./fmt";
import { Mock, TxToasts } from "./ui";
import Panel from "./screens/Panel";
import Invoices from "./screens/Invoices";
import Cycles from "./screens/Cycles";
import Financing from "./screens/Financing";
import Lp from "./screens/Lp";
import Operator from "./screens/Operator";

const TABS = ["Tek bakiye", "Faturalar", "Döngüler", "Erken ödeme", "Finansör", "Operatör"] as const;
type Tab = (typeof TABS)[number];

export default function App() {
  const [session, setSession] = useState<Session | null>(null);
  const [tab, setTab] = useState<Tab>("Tek bakiye");
  const [snap, setSnap] = useState<Snapshot | null>(null);
  const [plan, setPlan] = useState<Plan | null>(null);
  const [err, setErr] = useState<string | null>(null);

  const refresh = useCallback(async () => {
    if (!session) return;
    try {
      const [s, p] = await Promise.all([api<Snapshot>("/api/me", session), api<Plan>("/api/plan", session)]);
      setSnap(s);
      setPlan(p);
      setErr(null);
    } catch (e) {
      setErr((e as Error).message);
    }
  }, [session]);

  useEffect(() => {
    void refresh();
    const t = setInterval(refresh, 8000); // ICM/ICTT durumları birkaç saniyede değişir
    return () => clearInterval(t);
  }, [refresh]);

  if (!session)
    return (
      <div className="landing">
        <div className="brand big">Ouroboros</div>
        <h1>OSB'nizin fatura borçları, tek bakiyede.</h1>
        <p>Kapalı borç zincirleri nakit harcamadan silinir; kalan borç vadede otomatik ödenir; bekleyemeyen faturanız havuzdan erken ödenir.</p>
        <ul className="landing-points">
          <li>Faturalarınız yalnızca konsorsiyum validatörlerinin gördüğü izinli Ouroboros L1'inde.</li>
          <li>Mahsup net pozisyonunuzu değiştirmez; yalnızca karşılıklı borçları kapatır.</li>
          <li>Erken ödemede C-Chain'deki finansör havuzu faturanızı değil, yalnızca bir taahhüt hash'ini görür.</li>
        </ul>
        <button
          className="primary big"
          onClick={async () => {
            try {
              setSession(await login(await connect()));
            } catch (e) {
              setErr((e as Error).message);
            }
          }}
        >
          Hesabımla giriş yap
        </button>
        <div className="hint">Giriş bir imza ister; işlem göndermez, ücret yoktur. Test ağı: Avalanche Fuji + Ouroboros L1 (chainId {D.l1.chainId}).</div>
        {err && <div className="err">{err}</div>}
        <div className="footer">
          Demo: TL <Mock>test token (mTRY)</Mock> · e-Fatura kaydı <Mock>GİB entegrasyonu simüle</Mock> · KYB <Mock>operatör onayı</Mock>
        </div>
      </div>
    );

  return (
    <div className="app">
      <header>
        <div className="brand">Ouroboros</div>
        <nav>
          {TABS.map((t) => (
            <button key={t} className={t === tab ? "tab active" : "tab"} onClick={() => setTab(t)}>
              {t}
            </button>
          ))}
        </nav>
        <div className="who">
          <div className="who-name">{snap?.label ?? (snap?.firm.active ? "Kayıtlı firma" : "Firma kaydı yok")}</div>
          <div className="who-addr">{short(session.address)}</div>
        </div>
      </header>
      {err && <div className="err banner">{err}</div>}
      <main>
        {!snap ? (
          <div className="loading">Ouroboros L1'den veriler okunuyor…</div>
        ) : (
          <>
            {tab === "Tek bakiye" && <Panel s={snap} plan={plan} refresh={refresh} />}
            {tab === "Faturalar" && <Invoices s={snap} refresh={refresh} />}
            {tab === "Döngüler" && <Cycles s={snap} plan={plan} refresh={refresh} session={session} />}
            {tab === "Erken ödeme" && <Financing s={snap} refresh={refresh} />}
            {tab === "Finansör" && <Lp me={session.address} />}
            {tab === "Operatör" && <Operator session={session} />}
          </>
        )}
      </main>
      <TxToasts />
      <footer className="footer">
        Demo parçaları: TL <Mock>test token (mTRY)</Mock> · e-Fatura kaydı <Mock>GİB entegrasyonu simüle</Mock> · KYB <Mock>operatör onayı</Mock>. Kontratlar, ICM, ICTT ve L1 precompile'ları gerçek.
      </footer>
    </div>
  );
}
