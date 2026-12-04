// Landing page (weftrun.dev landing pattern): misty hero + real product shot, measured numbers, 3 steps,
// 2×2 product grid (real screen crops), dark architecture section (live ICM/ICTT scene), who it's for, FAQ.
import { useEffect, useRef, useState, type ReactNode } from "react";
import { ArrowDown, ArrowRight, ArrowRightLeft, Building2, Check, Coins, FileCheck2, Landmark, Layers, Network, RefreshCw, Send, Users, Wallet, Zap } from "lucide-react";
import { D } from "./chain";
import { Flow, Privacy, Ring } from "./Login";
import { Mark, Mock } from "./ui";

const toLogin = () => (location.hash = "/login");
const scrollTo = (id: string) => document.getElementById(id)?.scrollIntoView({ behavior: "smooth", block: "start" });

/** Becomes true once visible, so animated scenes start when they enter the viewport. */
function useInView<T extends Element>() {
  const ref = useRef<T>(null);
  const [seen, setSeen] = useState(false);
  useEffect(() => {
    const el = ref.current;
    if (!el || seen) return;
    const io = new IntersectionObserver(([e]) => e?.isIntersecting && (setSeen(true), io.disconnect()), { threshold: 0.25 });
    io.observe(el);
    return () => io.disconnect();
  }, [seen]);
  return [ref, seen] as const;
}

function Reveal({ children, delay = 0, className = "" }: { children: ReactNode; delay?: number; className?: string }) {
  const [ref, seen] = useInView<HTMLDivElement>();
  return <div ref={ref} className={`mk-reveal ${seen ? "in" : ""} ${className}`} style={{ transitionDelay: `${delay}ms` }}>{children}</div>;
}

export default function Marketing() {
  const [scrolled, setScrolled] = useState(false);
  useEffect(() => {
    const on = () => setScrolled(window.scrollY > 8);
    on();
    window.addEventListener("scroll", on, { passive: true });
    return () => window.removeEventListener("scroll", on);
  }, []);

  return (
    <div className="mk">
      <header className={scrolled ? "mk-nav scrolled" : "mk-nav"}>
        <div className="mk-wrap mk-nav-in">
          <a href="#/" className="brand plain" onClick={(e) => (e.preventDefault(), window.scrollTo({ top: 0, behavior: "smooth" }))}><Mark />ouroboros</a>
          <nav className="mk-links">
            <button onClick={() => scrollTo("how")}>How it works</button>
            <button onClick={() => scrollTo("product")}>Product</button>
            <button onClick={() => scrollTo("architecture")}>Architecture</button>
            <button onClick={() => scrollTo("faq")}>FAQ</button>
          </nav>
          <div className="row">
            <button className="ghost mk-pill" onClick={toLogin}>Sign in</button>
            <button className="primary mk-pill" onClick={toLogin}>Open app</button>
          </div>
        </div>
      </header>

      {/* ---------------- hero */}
      <section className="mk-hero">
        <div className="mk-sky" aria-hidden />
        <div className="mk-wrap mk-hero-in">
          <span className="mk-badge"><i className="dot" />Live on Avalanche Fuji · Ouroboros L1 <span className="mono">#{D.l1.chainId}</span></span>
          <h1>The layer that settles debts between companies without cash.</h1>
          <p className="mk-lede">Companies that invoice each other get their payables and receivables in a single balance. Closed debt chains settle without moving money, the rest is paid automatically at maturity, and receivables that can't wait turn into cash in seconds.</p>
          <div className="mk-cta">
            <button className="primary mk-pill lg" onClick={toLogin}>Open app <ArrowRight size={16} /></button>
            <button className="ghost mk-pill lg" onClick={() => scrollTo("how")}>How it works <ArrowDown size={16} /></button>
          </div>
          <ul className="mk-works">
            <li className="k">Runs on</li>
            <li><span className="chip-ic"><Layers size={14} /></span>Avalanche L1</li>
            <li><span className="chip-ic"><Send size={14} /></span>ICM</li>
            <li><span className="chip-ic"><ArrowRightLeft size={14} /></span>ICTT</li>
            <li><span className="chip-ic"><Network size={14} /></span>C-Chain</li>
            <li><span className="chip-ic"><Coins size={14} /></span>USDC</li>
            <li><span className="chip-ic"><Landmark size={14} /></span>ERC-4626</li>
          </ul>
          <figure className="mk-shot">
            <img src="/shots/overview.webp" width={2880} height={1800} alt="Ouroboros overview screen: balance, 30-day payments, debt that netting can settle, and cash flow" />
          </figure>
        </div>
      </section>

      {/* ---------------- numbers */}
      <section className="mk-wrap mk-stats">
        <Reveal><div className="mk-stat"><b>18.8%</b><span>of gross debt settles without moving money in the demo data</span></div></Reveal>
        <Reveal delay={80}><div className="mk-stat"><b>~5 s</b><span>early payment: from L1 request to advance in your balance, measured on Fuji</span></div></Reveal>
        <Reveal delay={160}><div className="mk-stat"><b>90%</b><span>of the invoice amount as advance; discount fee set by the buyer's risk tier</span></div></Reveal>
        <Reveal delay={240}><div className="mk-stat"><b>0</b><span>company names or invoice numbers reach the public chain</span></div></Reveal>
      </section>

      {/* ---------------- how it works */}
      <section className="mk-section" id="how">
        <div className="mk-wrap">
          <Reveal className="mk-head center">
            <span className="mk-eyebrow">How it works</span>
            <h2>Three steps, on the same ledger.</h2>
            <p>Invoices are recorded on a permissioned L1; the netting engine computes off-chain and the contract re-verifies on-chain.</p>
          </Reveal>
          <ol className="mk-steps">
            <Reveal><li className="mk-step">
              <div className="mk-vis">
                <div className="mk-mini">
                  <div className="mk-mini-row"><span className="mono muted">ETTN 3f2a…e81d</span><span className="badge good">ACCEPTED</span></div>
                  <div className="mk-mini-row"><span>Mavi Boya → Kimtek</span><b className="mono">4,800 USDC</b></div>
                  <div className="mk-mini-row"><span className="muted">due</span><span className="mono">Jan 13, 2027</span></div>
                  <div className="mk-mini-foot"><FileCheck2 size={13} />Written to Ouroboros L1</div>
                </div>
              </div>
              <div className="mk-step-t"><span className="mk-n">1</span><div><b>Invoice on the ledger</b><p>An e-invoice the buyer ACCEPTED at GİB is written to the L1 as a debt edge. Only a hash of the ETTN goes on-chain.</p></div></div>
            </li></Reveal>
            <Reveal delay={100}><li className="mk-step">
              <div className="mk-vis">
                <svg viewBox="0 0 220 170" className="mk-ring" aria-hidden>
                  {[0, 1, 2, 3].map((k) => {
                    const p = (i: number) => [110 + 70 * Math.cos((Math.PI / 2) * i - Math.PI / 2), 82 + 58 * Math.sin((Math.PI / 2) * i - Math.PI / 2)] as const;
                    const [x1, y1] = p(k), [x2, y2] = p((k + 1) % 4);
                    const dx = x2 - x1, dy = y2 - y1, L = Math.hypot(dx, dy), u = 22 / L;
                    return <line key={k} x1={x1 + dx * u} y1={y1 + dy * u} x2={x2 - dx * u} y2={y2 - dy * u} className="mk-ring-e" style={{ animationDelay: `${k * 0.25}s` }} />;
                  })}
                  {["A", "B", "C", "D"].map((f, k) => {
                    const x = 110 + 70 * Math.cos((Math.PI / 2) * k - Math.PI / 2), y = 82 + 58 * Math.sin((Math.PI / 2) * k - Math.PI / 2);
                    return <g key={f}><circle cx={x} cy={y} r="17" className="mk-ring-n" /><text x={x} y={y + 4} textAnchor="middle" className="mk-ring-t">{f}</text></g>;
                  })}
                  <text x="110" y="87" textAnchor="middle" className="mk-ring-c">−240</text>
                </svg>
              </div>
              <div className="mk-step-t"><span className="mk-n">2</span><div><b>The cycle settles without cash</b><p>The engine finds closed chains like A→B→C→A. The same amount comes off each invoice; nobody's net position changes.</p></div></div>
            </li></Reveal>
            <Reveal delay={200}><li className="mk-step">
              <div className="mk-vis">
                <div className="mk-mini">
                  <div className="mk-mini-row"><span>Auto-pay at maturity</span><span className="badge good">on</span></div>
                  <div className="mk-runs"><i /><i /><i /><i /></div>
                  <div className="mk-mini-row"><span className="muted">or early payment</span><b className="mono pos">+4,320 USDC</b></div>
                  <div className="mk-mini-foot"><Zap size={13} />from the pool in ~5 seconds</div>
                </div>
              </div>
              <div className="mk-step-t"><span className="mk-n">3</span><div><b>Pay the rest or cash it out</b><p>Debt left after netting is paid from the single balance at maturity. A creditor who can't wait assigns the invoice to the financier pool.</p></div></div>
            </li></Reveal>
          </ol>
        </div>
      </section>

      {/* ---------------- product grid */}
      <section className="mk-section tight" id="product">
        <div className="mk-wrap">
          <Reveal className="mk-head">
            <span className="mk-eyebrow">Product</span>
            <h2>Separate screens for companies, financiers and network admins, one ledger.</h2>
          </Reveal>
          <div className="mk-grid">
            <Feature icon={<Wallet size={16} />} title="Single balance" text="Balance, 30-day payment load and the projected balance after each due date. The one thing to do sits on top." img="/shots/balance.webp" />
            <Feature icon={<RefreshCw size={16} />} title="Netting" text="Cycles that include you, with your payable and receivable before and after each one. Runs with one signature." img="/shots/cycle.webp" delay={80} />
            <Feature icon={<Zap size={16} />} title="Early payment" text="For each receivable: what you get now, the cost as a share of the invoice and what remains at maturity. If ineligible, it says why." img="/shots/offers.webp" delay={160} />
            <Feature icon={<Network size={16} />} title="Network admin" text="The full debt graph of the network, KYB, invoice registration, dispute and default queue. Network operators only." img="/shots/graph.webp" pos="left 62%" delay={240} />
          </div>
        </div>
      </section>

      {/* ---------------- architecture (dark) */}
      <section className="mk-section" id="architecture">
        <div className="mk-wrap">
          <div className="mk-dark insight">
            <div className="mk-dark-l">
              <span className="insight-tag"><Layers size={14} />Architecture</span>
              <h2>Invoices on a permissioned L1, financing on the public C-Chain.</h2>
              <p>Ouroboros L1 is open only to the validators that run the network (<span className="mono">validatorOnly</span>); no other node can join and read invoice data. The financier pool is a public ERC-4626 vault on C-Chain. Every request between the two chains travels as an ICM message, every dollar over the ICTT bridge.</p>
              <ul className="mk-dark-list">
                <li><Check size={14} />Netting is value-neutral: Σ receivable = Σ payable, re-verified on-chain by the contract</li>
                <li><Check size={14} />USDC.d supply on the L1 always equals USDC locked on C-Chain</li>
                <li><Check size={14} />The pool sees an invoice only as a salted commitment, amount, due date and risk tier</li>
              </ul>
            </div>
            <DarkScenes />
          </div>
        </div>
      </section>

      {/* ---------------- who it is for */}
      <section className="mk-section tight">
        <div className="mk-wrap">
          <Reveal className="mk-head center">
            <span className="mk-eyebrow">Who it's for</span>
            <h2>Three parties on the same debt graph.</h2>
            <p>Any network of companies that regularly invoice each other: supply chains, dealer and distributor networks, group companies, industrial clusters.</p>
          </Reveal>
          <div className="mk-who">
            <Reveal><div className="mk-card"><span className="icon-chip"><Building2 size={16} /></span><b>Companies that invoice each other</b><p>Mutual trade debts settle without tying up cash; the rest is paid from a single balance at maturity. Invoice data is never exposed to competitors.</p></div></Reveal>
            <Reveal delay={80}><div className="mk-card"><span className="icon-chip"><Users size={16} /></span><b>The network operator</b><p>Supply chain leader, dealer network, holding or industry association: sees the network's debt graph and liquidity needs, and runs one of the validators.</p></div></Reveal>
            <Reveal delay={160}><div className="mk-card"><span className="icon-chip"><Landmark size={16} /></span><b>Licensed financiers</b><p>Finance confirmed receivables of KYB-verified companies in a short-term pool priced by risk tier.</p></div></Reveal>
          </div>
        </div>
      </section>

      {/* ---------------- FAQ */}
      <section className="mk-section tight" id="faq">
        <div className="mk-wrap mk-faq">
          <Reveal className="mk-head"><span className="mk-eyebrow">FAQ</span><h2>Frequently asked</h2></Reveal>
          <div className="mk-faq-list">
            <Faq q="Does netting change my net position?">No. The same amount comes off every invoice in a cycle: your payable drops by exactly as much as your receivable in that cycle. The contract re-checks this on-chain.</Faq>
            <Faq q="Does Ouroboros lend money?">No. For early payment the advance comes from the financier pool on C-Chain; Ouroboros is only the ledger that confirms the invoice exists and its status.</Faq>
            <Faq q="Who sees my invoice data?">Ouroboros L1 is permissioned and open only to validators. A company sees its own invoices and the cycles it is part of; companies that aren't its direct counterparties appear anonymous. Only commitment, amount, due date and risk tier go to C-Chain.</Faq>
            <Faq q="Which parts are demo?">Contracts, ICM, ICTT and L1 precompiles are real on Fuji. e-invoice registration is simulated with an operator key instead of GİB integration, KYB with operator approval; the stablecoin is Circle's Fuji test USDC.</Faq>
            <Faq q="Why Avalanche?">A separate, permissioned L1 for invoice data (validatorOnly, TxAllowList), the public C-Chain for financing and native ICM/ICTT between them: the setup that combines privacy and open liquidity in one product.</Faq>
          </div>
        </div>
      </section>

      {/* ---------------- final call */}
      <section className="mk-final">
        <div className="mk-sky" aria-hidden />
        <div className="mk-wrap mk-final-in">
          <h2>Try a debt chain that settles itself.</h2>
          <p>11 companies, 30 invoices and a funded financier pool are waiting on the demo network.</p>
          <div className="mk-cta"><button className="primary mk-pill lg" onClick={toLogin}>Open app <ArrowRight size={16} /></button></div>
        </div>
      </section>

      <footer className="mk-wrap mk-foot">
        <span className="brand plain small"><Mark />ouroboros</span>
        <span className="row" style={{ gap: 6 }}><Mock>Fuji testnet</Mock><Mock>e-invoice: GİB simulated</Mock><Mock>KYB: operator approval</Mock></span>
        <span className="muted">4Vision × Team1 Türkiye DeFi Hackathon · 2026</span>
      </footer>
    </div>
  );
}

function Feature({ icon, title, text, img, pos, delay = 0 }: { icon: ReactNode; title: string; text: string; img: string; pos?: string; delay?: number }) {
  return (
    <Reveal delay={delay}>
      <article className="mk-feature">
        <div className="mk-feature-t"><span className="icon-chip">{icon}</span><div><b>{title}</b><p>{text}</p></div></div>
        <div className="mk-feature-vis"><img src={img} alt={`${title} screen crop`} loading="lazy" style={pos ? { objectPosition: pos } : undefined} /></div>
      </article>
    </Reveal>
  );
}

function Faq({ q, children }: { q: string; children: ReactNode }) {
  return (
    <details className="mk-faq-item">
      <summary>{q}<span className="mk-plus" aria-hidden /></summary>
      <p>{children}</p>
    </details>
  );
}

/** Scenes in the dark section: start when in view, rotate netting → early payment → privacy. */
function DarkScenes() {
  const [ref, seen] = useInView<HTMLDivElement>();
  const [i, setI] = useState(0);
  useEffect(() => {
    if (!seen) return;
    const t = setTimeout(() => setI((n) => (n + 1) % 3), 6000);
    return () => clearTimeout(t);
  }, [seen, i]);
  const scenes = [
    { label: "Netting · cycle · 5 companies", el: <Ring /> },
    { label: "Early payment · ICM + ICTT · Fuji", el: <Flow /> },
    { label: "Privacy · same invoice, two chains", el: <Privacy /> },
  ];
  return (
    <div ref={ref} className="mk-dark-r" aria-hidden>
      {seen && (
        <div key={i} className="scene">
          <div className="scene-label">{scenes[i]!.label}</div>
          <div className="scene-body" style={{ marginTop: 14 }}>{scenes[i]!.el}</div>
        </div>
      )}
      <div className="scene-progress">
        {scenes.map((_, n) => (
          <button key={n} aria-label={`Scene ${n + 1}`} onClick={() => setI(n)}>
            {seen && n === i ? <span key={i} style={{ animationDuration: "6000ms" }} /> : n < i ? <span className="done" /> : null}
          </button>
        ))}
      </div>
    </div>
  );
}

