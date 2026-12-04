// Giriş ekranı (weftrun AuthShell kalıbı): solda giriş, sağda ürünün yaptığı işi dönen sahnelerle anlatan
// mürekkep panel. Sahnelerdeki sayılar örnektir; mekanizma gerçek (Fuji'de çalışan akışların aynısı).
import { useEffect, useState, type ReactNode } from "react";
import { Check, Lock } from "lucide-react";
import { D } from "./chain";
import { Mark, Mock } from "./ui";

const SCENE_MS = 5200;

type Scene = { label: string; title: string; detail: string; body: () => ReactNode };
const SCENES: Scene[] = [
  { label: "Mahsup · döngü · 5 firma", title: "240 USDC borç nakitsiz kapandı", detail: "her firmanın borcu ve alacağı aynı tutarda azaldı, para hareket etmedi", body: () => <Ring /> },
  { label: "Ağ geneli · 10 firma · 24 fatura", title: "Açık borcun %18,8'i nakitsiz kapanır", detail: "21.880 USDC brüt borç 17.760 USDC'ye iner, net pozisyonlar değişmez", body: () => <Columns /> },
  { label: "Erken ödeme · ICM + ICTT · Fuji", title: "4.320 USDC avans, 5 saniyede", detail: "faturanın %90'ı; havuz yalnızca bir taahhüt hash'i gördü", body: () => <Flow /> },
  { label: "Gizlilik · validatorOnly L1", title: "Fatura verisi yalnızca validatörlerde", detail: "C-Chain'e giden: taahhüt, tutar, vade ve risk sınıfı", body: () => <Privacy /> },
];

export default function Login({ onLogin }: { onLogin: () => Promise<void> }) {
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  return (
    <div className="auth">
      <div className="auth-frame">
        <div className="auth-left">
          <div className="spread"><a href="#/" className="brand plain"><Mark />ouroboros</a><a href="#/" className="link-quiet">← Ana sayfa</a></div>
          <div className="auth-main">
            <h1>Fatura borçlarınız, tek bakiyede.</h1>
            <p>Firmalar arası cari borçlar nakit harcamadan mahsup edilir, kalanı vadede otomatik ödenir, bekleyemeyen alacak erken nakde döner.</p>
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
              {busy ? "Cüzdanda imza bekleniyor…" : "Cüzdanla giriş yap"}
            </button>
            {err && <div className="err">{err}</div>}
            <div className="hint">Bir oturum mesajı imzalarsınız; işlem gönderilmez, ücret yoktur. Hesabınız yoksa adresinizi operatöre iletin, KYB onayıyla açılır.</div>
          </div>
          <div className="auth-foot">
            <span>Avalanche Fuji · Ouroboros L1 <span className="mono">#{D.l1.chainId}</span></span>
            <span className="row" style={{ gap: 6 }}><Mock>test ağı</Mock><Mock>Fuji {D.c.stableSymbol}</Mock></span>
          </div>
        </div>

        <div className="auth-show insight">
          <div>
            <h2>Kapalı borç zincirleri kendi kendini kapatır.</h2>
            <p>Faturalar izinli bir Avalanche L1'inde, finansman açık C-Chain'de. Aradaki her mesaj ICM, her dolar ICTT ile taşınır.</p>
          </div>
          <Scenes />
        </div>
      </div>
    </div>
  );
}

function Scenes() {
  const [i, setI] = useState(0);
  // Her sahne değişiminde (otomatik ya da tıklamayla) sayaç baştan başlar.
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
          <button key={n} aria-label={`Sahne ${n + 1}`} onClick={() => setI(n)}>
            {n === i ? <span key={i} style={{ animationDuration: `${SCENE_MS}ms` }} /> : n < i ? <span className="done" /> : null}
          </button>
        ))}
      </div>
    </div>
  );
}

/** Sahne değişiminde CSS geçişleri boş halden başlasın diye, mount'tan hemen sonra true olur. */
function useEntered(ms = 40) {
  const [on, setOn] = useState(false);
  useEffect(() => {
    const t = setTimeout(() => setOn(true), ms);
    return () => clearTimeout(t);
  }, [ms]);
  return on;
}

// --- 1) Borç zinciri: oklar sırayla çizilir, döngü kapanınca yeşile döner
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
            {/* ok ucu: çizgi ucuna vardığında belirir */}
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
      <text x={cx} y={cy + 16} textAnchor="middle" className="sc-center-sub" style={{ animationDelay: `${settle + 150}ms` }}>nakitsiz kapandı</text>
    </svg>
  );
}

// --- 2) Nokta sütunları: firma başına açık borç; mahsupla kapanan noktalar yeşillenip söner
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
        <circle cx={4} cy={0} r={3.2} fill="rgb(255 255 255 / .5)" /><text x={13} y={4}>açık kalan borç</text>
        <circle cx={128} cy={0} r={3.2} fill="#4ade80" /><text x={137} y={4}>nakitsiz kapanan</text>
      </g>
    </svg>
  );
}

// --- 3) Erken ödeme akışı: zincirler arası adımlar, zaman damgalarıyla
const FLOW: { t: string; sub: string; ms: string; chain: string }[] = [
  { chain: "L1", t: "Kimtek faturayı finansmana sunar", sub: "requestFinancing · fatura havuza devredilir", ms: "0,0 sn" },
  { chain: "ICM", t: "Talep C-Chain'e iletilir", sub: "taahhüt 0x80a1…5b1c · tutar · vade · sınıf 3", ms: "1,2 sn" },
  { chain: "C", t: "Havuz kurallarla karar verir", sub: "vade ≤ 120 gün · likidite · kullanım %11,5", ms: "1,6 sn" },
  { chain: "ICTT", t: "Avans köprüden L1'e geçer", sub: "4.320 USDC · %90 · iskonto 290 USDC", ms: "4,1 sn" },
  { chain: "L1", t: "Kimtek'in bakiyesine düşer", sub: "+4.320 USDC.d · tek bakiye", ms: "4,9 sn" },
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

// --- 4) Gizlilik: aynı fatura, iki zincirde
const FIELDS: [string, string, string | null][] = [
  ["Satıcı", "Kimtek Kimya", null],
  ["Alıcı", "Mavi Boya Apre", null],
  ["ETTN", "3f2a9c…e81d", null],
  ["Tutar", "4.800 USDC", "4.800 USDC"],
  ["Vade", "13 Oca 2027", "13 Oca 2027"],
  ["Risk sınıfı", "3", "3"],
  ["Taahhüt", "—", "0x80a1eb…5b1c"],
];
export function Privacy() {
  return (
    <div className="sc-priv">
      <div className="sc-priv-h"><span /><span>Ouroboros L1 · validatörler</span><span>C-Chain · herkes</span></div>
      {FIELDS.map(([k, l1, c], n) => (
        <div key={k} className="sc-priv-row rise" style={{ animationDelay: `${n * 170}ms` }}>
          <span className="sc-k">{k}</span>
          <span>{l1}</span>
          {c ? <span className="sc-pub">{c}</span> : <span className="sc-hidden"><Lock size={11} />gizli</span>}
        </div>
      ))}
    </div>
  );
}

