// Sign-in screen (weftrun AuthShell pattern): sign-in on the left, an ink panel on the right that explains
// what the product does with rotating scenes. Scene numbers are examples; the mechanism is real (same flows running on Fuji).
import { useEffect, useState, type ReactNode } from "react";
import { Check, Lock } from "lucide-react";
import { D } from "./chain";
import { Mark, Mock } from "./ui";

const SCENE_MS = 5200;

type Scene = { label: string; title: string; detail: string; body: () => ReactNode };
const SCENES: Scene[] = [
  { label: "Netting · cycle · 5 companies", title: "240 USDC of debt settled without cash", detail: "each company's payable and receivable fell by the same amount, no money moved", body: () => <Ring /> },
  { label: "Network-wide · 10 companies · 24 invoices", title: "18.8% of open debt settles without cash", detail: "21,880 USDC gross debt drops to 17,760 USDC, net positions unchanged", body: () => <Columns /> },
  { label: "Early payment · ICM + ICTT · Fuji", title: "4,320 USDC advance in 5 seconds", detail: "90% of the invoice; the pool only saw a commitment hash", body: () => <Flow /> },
  { label: "Privacy · validatorOnly L1", title: "Invoice data stays with validators", detail: "sent to C-Chain: commitment, amount, due date and risk tier", body: () => <Privacy /> },
];

export default function Login({ onLogin }: { onLogin: () => Promise<void> }) {
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  return (
    <div className="auth">
      <div className="auth-frame">
        <div className="auth-left">
          <div className="spread"><a href="#/" className="brand plain"><Mark />ouroboros</a><a href="#/" className="link-quiet">← Home</a></div>
          <div className="auth-main">
            <h1>Your invoice debts, in a single balance.</h1>
            <p>Debts between companies are netted without spending cash, the rest is paid automatically at maturity, and receivables that can't wait turn into cash early.</p>
            <button
              className="primary big"
              disabled={busy}
              onClick={async () => {
                setBusy(true);
                setErr(null);
                try {
                  await onLogin();
                } catch (e) {
                  setErr((e as Error).message);
                } finally {
                  setBusy(false);
                }
              }}
            >
              {busy ? "Waiting for wallet signature…" : "Sign in with wallet"}
            </button>
            {err && <div className="err">{err}</div>}
            <div className="hint">You sign a session message; no transaction is sent and there is no fee. No account yet? Send your address to the operator; it opens after KYB approval.</div>
          </div>
          <div className="auth-foot">
            <span>Avalanche Fuji · Ouroboros L1 <span className="mono">#{D.l1.chainId}</span></span>
            <span className="row" style={{ gap: 6 }}><Mock>testnet</Mock><Mock>Fuji {D.c.stableSymbol}</Mock></span>
          </div>
        </div>

        <div className="auth-show insight">
          <div>
            <h2>Closed debt chains settle themselves.</h2>
            <p>Invoices live on a permissioned Avalanche L1, financing on the public C-Chain. Every message between them travels over ICM, every dollar over ICTT.</p>
          </div>
          <Scenes />
        </div>
      </div>
    </div>
  );
}

function Scenes() {
  const [i, setI] = useState(0);
  // On every scene change (automatic or by click) the timer restarts.
  useEffect(() => {
    const t = setTimeout(() => setI((n) => (n + 1) % SCENES.length), SCENE_MS);
    return () => clearTimeout(t);
  }, [i]);
  const s = SCENES[i]!;
  return (
    <div className="scenes" aria-hidden>
      <div key={i} className="scene">
        <div className="scene-label">{s.label}</div>
        <div className="scene-title">{s.title}</div>
        <div className="scene-detail">{s.detail}</div>
        <div className="scene-body">{s.body()}</div>
      </div>
      <div className="scene-progress">
        {SCENES.map((_, n) => (
          <button key={n} aria-label={`Scene ${n + 1}`} onClick={() => setI(n)}>
            {n === i ? <span key={i} style={{ animationDuration: `${SCENE_MS}ms` }} /> : n < i ? <span className="done" /> : null}
          </button>
        ))}
      </div>
    </div>
  );
}

/** Becomes true right after mount so CSS transitions start from the empty state on every scene change. */
function useEntered(ms = 40) {
  const [on, setOn] = useState(false);
  useEffect(() => {
    const t = setTimeout(() => setOn(true), ms);
    return () => clearTimeout(t);
  }, [ms]);
  return on;
}

// --- 1) Debt chain: arrows draw in sequence, turn green when the cycle closes
const RING = ["Kardelen", "Hızlı", "Usta", "Ege", "Mavi"];
export function Ring() {
  const W = 520, H = 270, cx = W / 2, cy = H / 2 + 2, R = 108, r = 27;
  const pt = (k: number) => [cx + R * 1.55 * Math.cos((2 * Math.PI * k) / RING.length - Math.PI / 2), cy + R * Math.sin((2 * Math.PI * k) / RING.length - Math.PI / 2)] as const;
  const settle = RING.length * 260 + 500;
  return (
    <svg viewBox={`0 0 ${W} ${H}`} className="scene-svg">
      <defs>
        <marker id="sc-arrow" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse">
          <path d="M0 0L10 5L0 10z" fill="rgb(255 255 255 / .55)" />
        </marker>
      </defs>
      {RING.map((_, k) => {
        const [x1, y1] = pt(k), [x2, y2] = pt((k + 1) % RING.length);
        const dx = x2 - x1, dy = y2 - y1, L = Math.hypot(dx, dy), u = (r + 6) / L;
        const ex = x2 - dx * u, ey = y2 - dy * u;
        return (
          <g key={k}>
            <path d={`M${x1 + dx * u} ${y1 + dy * u}L${ex} ${ey}`} pathLength={1} className="sc-edge" style={{ animationDelay: `${k * 260}ms, ${settle}ms` }} />
            {/* arrowhead: appears when the line reaches its end */}
            <path d={`M${ex - dx / L} ${ey - dy / L}L${ex} ${ey}`} className="sc-head" markerEnd="url(#sc-arrow)" style={{ animationDelay: `${k * 260 + 480}ms` }} />
          </g>
        );
      })}
      {RING.map((f, k) => {
        const [x, y] = pt(k);
        return (
          <g key={f} className="sc-node" style={{ animationDelay: `${k * 90}ms` }}>
            <circle cx={x} cy={y} r={r} />
            <text x={x} y={y + 4} textAnchor="middle">{f}</text>
            <text x={x} y={y + r + 17} textAnchor="middle" className="sc-delta" style={{ animationDelay: `${settle + 200}ms` }}>−240</text>
          </g>
        );
      })}
      <text x={cx} y={cy - 4} textAnchor="middle" className="sc-center" style={{ animationDelay: `${settle}ms` }}>240 USDC</text>
      <text x={cx} y={cy + 16} textAnchor="middle" className="sc-center-sub" style={{ animationDelay: `${settle + 150}ms` }}>settled without cash</text>
    </svg>
  );
}

// --- 2) Dot columns: open debt per company; dots settled by netting turn green and fade
const DEBT = [11, 8, 13, 6, 9, 5, 10, 4, 7, 8];
const NET = [3, 2, 3, 1, 2, 1, 2, 1, 1, 2];
const FIRMS = ["Kar", "Hız", "Ege", "Doğ", "Mav", "Kim", "Yıl", "Ust", "Ana", "Çın"];
export function Columns() {
  const on = useEntered();
  const DOT = 11, slot = 50, rows = 15, h = rows * DOT;
  return (
    <svg viewBox={`-6 -6 ${DEBT.length * slot + 6} ${h + 34}`} className="scene-svg">
      {DEBT.map((n, b) =>
        Array.from({ length: n }, (_, rr) => {
          const netted = rr >= n - NET[b]!;
          return [0, 1, 2].map((c) => (
            <circle key={`${b}-${rr}-${c}`} className={netted ? "sc-dot netted" : "sc-dot"}
              cx={b * slot + c * DOT + DOT / 2} cy={h - rr * DOT - DOT / 2} r={2.9}
              opacity={on ? 1 : 0}
              style={{ transitionDelay: `${b * 30 + rr * 14}ms`, animationDelay: `${1500 + b * 60}ms` }} />
          ));
        }),
      )}
      {FIRMS.map((f, b) => <text key={f} x={b * slot + 16} y={h + 22} textAnchor="middle" className="sc-axis">{f}</text>)}
      <g className="sc-legend" transform={`translate(${DEBT.length * slot - 250} -2)`}>
        <circle cx={4} cy={0} r={3.2} fill="rgb(255 255 255 / .5)" /><text x={13} y={4}>debt left open</text>
        <circle cx={128} cy={0} r={3.2} fill="#4ade80" /><text x={137} y={4}>settled without cash</text>
      </g>
    </svg>
  );
}

// --- 3) Early payment flow: cross-chain steps with timestamps
const FLOW: { t: string; sub: string; ms: string; chain: string }[] = [
  { chain: "L1", t: "Kimtek submits the invoice for financing", sub: "requestFinancing · invoice assigned to the pool", ms: "0.0 s" },
  { chain: "ICM", t: "Request is relayed to C-Chain", sub: "commitment 0x80a1…5b1c · amount · due date · tier 3", ms: "1.2 s" },
  { chain: "C", t: "Pool decides by its rules", sub: "maturity ≤ 120 days · liquidity · utilization 11.5%", ms: "1.6 s" },
  { chain: "ICTT", t: "Advance bridges to the L1", sub: "4,320 USDC · 90% · discount fee 290 USDC", ms: "4.1 s" },
  { chain: "L1", t: "Lands in Kimtek's balance", sub: "+4,320 USDC.d · single balance", ms: "4.9 s" },
];
export function Flow() {
  return (
    <ol className="sc-flow">
      {FLOW.map((s, n) => (
        <li key={n} className="rise" style={{ animationDelay: `${n * 420}ms` }}>
          <span className="sc-check" style={{ animationDelay: `${n * 420 + 250}ms` }}><Check size={12} strokeWidth={3} /></span>
          <span className="sc-chain">{s.chain}</span>
          <div className="sc-step"><div>{s.t}</div><div className="sc-sub">{s.sub}</div></div>
          <span className="sc-ms">{s.ms}</span>
        </li>
      ))}
    </ol>
  );
}

// --- 4) Privacy: the same invoice on two chains
const FIELDS: [string, string, string | null][] = [
  ["Seller", "Kimtek Kimya", null],
  ["Buyer", "Mavi Boya Apre", null],
  ["ETTN", "3f2a9c…e81d", null],
  ["Amount", "4,800 USDC", "4,800 USDC"],
  ["Due date", "Jan 13, 2027", "Jan 13, 2027"],
  ["Risk tier", "3", "3"],
  ["Commitment", "—", "0x80a1eb…5b1c"],
];
export function Privacy() {
  return (
    <div className="sc-priv">
      <div className="sc-priv-h"><span /><span>Ouroboros L1 · validators</span><span>C-Chain · everyone</span></div>
      {FIELDS.map(([k, l1, c], n) => (
        <div key={k} className="sc-priv-row rise" style={{ animationDelay: `${n * 170}ms` }}>
          <span className="sc-k">{k}</span>
          <span>{l1}</span>
          {c ? <span className="sc-pub">{c}</span> : <span className="sc-hidden"><Lock size={11} />hidden</span>}
        </div>
      ))}
    </div>
  );
}

