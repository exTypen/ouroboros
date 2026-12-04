// Tanıtım sayfası (weftrun.dev landing kalıbı): sisli hero + gerçek ürün görüntüsü, ölçülmüş sayılar, 3 adım,
// 2×2 ürün ızgarası (gerçek ekran kesitleri), koyu mimari bölüm (canlı ICM/ICTT sahnesi), kimler için, SSS.
import { useEffect, useRef, useState, type ReactNode } from "react";
import { ArrowDown, ArrowRight, ArrowRightLeft, Building2, Check, Coins, FileCheck2, Landmark, Layers, Network, RefreshCw, Send, Users, Wallet, Zap } from "lucide-react";
import { D } from "./chain";
import { Flow, Privacy, Ring } from "./Login";
import { Mark, Mock } from "./ui";

const toLogin = () => (location.hash = "/giris");
const scrollTo = (id: string) => document.getElementById(id)?.scrollIntoView({ behavior: "smooth", block: "start" });

/** Görünür olunca bir kez true olur: animasyonlu sahneler ekrana girdiğinde başlasın. */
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
            <button onClick={() => scrollTo("nasil")}>Nasıl çalışır</button>
            <button onClick={() => scrollTo("urun")}>Ürün</button>
            <button onClick={() => scrollTo("mimari")}>Mimari</button>
            <button onClick={() => scrollTo("sss")}>SSS</button>
          </nav>
          <div className="row">
            <button className="ghost mk-pill" onClick={toLogin}>Giriş yap</button>
            <button className="primary mk-pill" onClick={toLogin}>Uygulamayı aç</button>
          </div>
        </div>
      </header>

      {/* ---------------- hero */}
      <section className="mk-hero">
        <div className="mk-sky" aria-hidden />
        <div className="mk-wrap mk-hero-in">
          <span className="mk-badge"><i className="dot" />Avalanche Fuji'de canlı · Ouroboros L1 <span className="mono">#{D.l1.chainId}</span></span>
          <h1>Firmalar arası borçları nakitsiz kapatan katman.</h1>
          <p className="mk-lede">Birbirine fatura kesen şirketlerin borç ve alacakları tek bakiyede toplanır. Kapalı borç zincirleri para hareket etmeden kapanır, kalanı vadede otomatik ödenir, bekleyemeyen alacak saniyeler içinde nakde döner.</p>
          <div className="mk-cta">
            <button className="primary mk-pill lg" onClick={toLogin}>Uygulamayı aç <ArrowRight size={16} /></button>
            <button className="ghost mk-pill lg" onClick={() => scrollTo("nasil")}>Nasıl çalışır <ArrowDown size={16} /></button>
          </div>
          <ul className="mk-works">
            <li className="k">Üzerinde çalışır</li>
            <li><span className="chip-ic"><Layers size={14} /></span>Avalanche L1</li>
            <li><span className="chip-ic"><Send size={14} /></span>ICM</li>
            <li><span className="chip-ic"><ArrowRightLeft size={14} /></span>ICTT</li>
            <li><span className="chip-ic"><Network size={14} /></span>C-Chain</li>
            <li><span className="chip-ic"><Coins size={14} /></span>USDC</li>
            <li><span className="chip-ic"><Landmark size={14} /></span>ERC-4626</li>
          </ul>
          <figure className="mk-shot">
            <img src="/shots/overview.webp" width={2880} height={1800} alt="Ouroboros genel bakış ekranı: bakiye, 30 günlük ödemeler, mahsupla kapanabilecek borç ve nakit akışı" />
          </figure>
        </div>
      </section>

      {/* ---------------- sayılar */}
      <section className="mk-wrap mk-stats">
        <Reveal><div className="mk-stat"><b>%18,8</b><span>brüt borç, demo verisinde para hareket etmeden kapanır</span></div></Reveal>
        <Reveal delay={80}><div className="mk-stat"><b>~5 sn</b><span>erken ödeme: L1 talebinden avansın bakiyeye düşmesine, Fuji'de ölçüldü</span></div></Reveal>
        <Reveal delay={160}><div className="mk-stat"><b>%90</b><span>fatura tutarı kadar avans; iskonto alıcının risk sınıfına göre</span></div></Reveal>
        <Reveal delay={240}><div className="mk-stat"><b>0</b><span>firma adı ya da fatura numarası açık zincire çıkar</span></div></Reveal>
      </section>

      {/* ---------------- nasıl çalışır */}
      <section className="mk-section" id="nasil">
        <div className="mk-wrap">
          <Reveal className="mk-head center">
            <span className="mk-eyebrow">Nasıl çalışır</span>
            <h2>Üç adımda, aynı defter üzerinde.</h2>
            <p>Faturalar izinli bir L1'de kayıtlı; mahsup motoru zincir dışında hesaplar, kontrat zincirde yeniden doğrular.</p>
          </Reveal>
          <ol className="mk-steps">
            <Reveal><li className="mk-step">
              <div className="mk-vis">
                <div className="mk-mini">
                  <div className="mk-mini-row"><span className="mono muted">ETTN 3f2a…e81d</span><span className="badge good">KABUL</span></div>
                  <div className="mk-mini-row"><span>Mavi Boya → Kimtek</span><b className="mono">4.800 USDC</b></div>
                  <div className="mk-mini-row"><span className="muted">vade</span><span className="mono">13 Oca 2027</span></div>
                  <div className="mk-mini-foot"><FileCheck2 size={13} />Ouroboros L1'e yazıldı</div>
                </div>
              </div>
              <div className="mk-step-t"><span className="mk-n">1</span><div><b>Fatura defterde</b><p>Alıcının GİB'de KABUL ettiği e-Fatura, borç kenarı olarak L1'e yazılır. Zincire yalnızca ETTN'nin özeti gider.</p></div></div>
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
              <div className="mk-step-t"><span className="mk-n">2</span><div><b>Döngü nakitsiz kapanır</b><p>Motor A→B→C→A gibi kapalı zincirleri bulur. Her faturadan aynı tutar düşer; kimsenin net pozisyonu değişmez.</p></div></div>
            </li></Reveal>
            <Reveal delay={200}><li className="mk-step">
              <div className="mk-vis">
                <div className="mk-mini">
                  <div className="mk-mini-row"><span>Vadede otomatik ödeme</span><span className="badge good">açık</span></div>
                  <div className="mk-runs"><i /><i /><i /><i /></div>
                  <div className="mk-mini-row"><span className="muted">ya da erken ödeme</span><b className="mono pos">+4.320 USDC</b></div>
                  <div className="mk-mini-foot"><Zap size={13} />havuzdan ~5 saniyede</div>
                </div>
              </div>
              <div className="mk-step-t"><span className="mk-n">3</span><div><b>Kalanı öde ya da nakde çevir</b><p>Mahsuptan kalan borç vadesinde tek bakiyeden ödenir. Bekleyemeyen alacaklı faturasını finansör havuzuna devreder.</p></div></div>
            </li></Reveal>
          </ol>
        </div>
      </section>

      {/* ---------------- ürün ızgarası */}
      <section className="mk-section tight" id="urun">
        <div className="mk-wrap">
          <Reveal className="mk-head">
            <span className="mk-eyebrow">Ürün</span>
            <h2>Firma, finansör ve ağ yöneticisi için ayrı ekranlar, tek defter.</h2>
          </Reveal>
          <div className="mk-grid">
            <Feature icon={<Wallet size={16} />} title="Tek bakiye" text="Bakiye, 30 günlük ödeme yükü ve her vadeden sonraki tahmini bakiye. Yapılacak tek şey en üstte." img="/shots/balance.webp" />
            <Feature icon={<RefreshCw size={16} />} title="Mahsup" text="Sizi içeren döngüler ve her birinde borç ve alacağınızın önce ve sonraki hali. Tek imzayla çalışır." img="/shots/cycle.webp" delay={80} />
            <Feature icon={<Zap size={16} />} title="Erken ödeme" text="Her alacak için şimdi alacağınız tutar, maliyetin faturaya oranı ve vadede kalan. Uygun değilse sebebi yazar." img="/shots/offers.webp" delay={160} />
            <Feature icon={<Network size={16} />} title="Ağ yönetimi" text="Ağın tüm borç grafiği, KYB, fatura kaydı, itiraz ve temerrüt kuyruğu. Yalnızca ağ operatörlerinde." img="/shots/graph.webp" delay={240} />
          </div>
        </div>
      </section>

      {/* ---------------- mimari (koyu) */}
      <section className="mk-section" id="mimari">
        <div className="mk-wrap">
          <div className="mk-dark insight">
            <div className="mk-dark-l">
              <span className="insight-tag"><Layers size={14} />Mimari</span>
              <h2>Faturalar izinli bir L1'de, finansman açık C-Chain'de.</h2>
              <p>Ouroboros L1 yalnızca ağı işleten validatörlere açık (<span className="mono">validatorOnly</span>); başka bir düğüm katılıp fatura verisini okuyamaz. Finansör havuzu C-Chain'de herkese açık bir ERC-4626 kasası. İki zincir arasındaki her talep ICM mesajıyla, her dolar ICTT köprüsüyle taşınır.</p>
              <ul className="mk-dark-list">
                <li><Check size={14} />Mahsup değer-nötr: Σ alacak = Σ borç, kontrat zincirde yeniden doğrular</li>
                <li><Check size={14} />L1'deki USDC.d arzı her an C-Chain'de kilitli USDC'ye eşit</li>
                <li><Check size={14} />Havuz bir faturayı yalnızca tuzlu taahhüt, tutar, vade ve risk sınıfıyla görür</li>
              </ul>
            </div>
            <DarkScenes />
          </div>
        </div>
      </section>

      {/* ---------------- kimler için */}
      <section className="mk-section tight">
        <div className="mk-wrap">
          <Reveal className="mk-head center">
            <span className="mk-eyebrow">Kimler için</span>
            <h2>Aynı borç grafiğinde üç taraf.</h2>
            <p>Birbirine düzenli fatura kesen her ağ: tedarik zinciri, bayi ve distribütör ağı, grup şirketleri, sanayi kümeleri.</p>
          </Reveal>
          <div className="mk-who">
            <Reveal><div className="mk-card"><span className="icon-chip"><Building2 size={16} /></span><b>Birbirine fatura kesen şirketler</b><p>Karşılıklı cari borçlar nakit bağlamadan kapanır; kalan tek bakiyeden, vadesinde ödenir. Fatura verisi rakiplere açılmaz.</p></div></Reveal>
            <Reveal delay={80}><div className="mk-card"><span className="icon-chip"><Users size={16} /></span><b>Ağı yöneten taraf</b><p>Tedarik zinciri lideri, bayi ağı, holding ya da sektör birliği: ağın borç grafiğini ve likidite ihtiyacını görür, validatörlerden birini çalıştırır.</p></div></Reveal>
            <Reveal delay={160}><div className="mk-card"><span className="icon-chip"><Landmark size={16} /></span><b>Lisanslı finansörler</b><p>KYB'den geçmiş firmaların teyitli alacaklarını risk sınıfına göre fiyatlanmış, kısa vadeli bir havuzda finanse eder.</p></div></Reveal>
          </div>
        </div>
      </section>

      {/* ---------------- SSS */}
      <section className="mk-section tight" id="sss">
        <div className="mk-wrap mk-faq">
          <Reveal className="mk-head"><span className="mk-eyebrow">SSS</span><h2>Sık sorulanlar</h2></Reveal>
          <div className="mk-faq-list">
            <Faq q="Mahsup net pozisyonumu değiştirir mi?">Hayır. Bir döngüdeki her faturadan aynı tutar düşer: borcunuz ne kadar azalırsa aynı döngüdeki alacağınız da o kadar azalır. Kontrat bunu zincirde yeniden kontrol eder.</Faq>
            <Faq q="Ouroboros kredi veriyor mu?">Hayır. Erken ödemede avansı C-Chain'deki finansör havuzu verir; Ouroboros yalnızca faturanın varlığını ve durumunu teyit eden defterdir.</Faq>
            <Faq q="Fatura verilerimi kim görür?">Ouroboros L1 izinli ve yalnızca validatörlere açık. Firma, kendi faturalarını ve içinde olduğu döngüleri görür; doğrudan karşı tarafı olmayan firmalar ona anonim gösterilir. C-Chain'e yalnızca taahhüt, tutar, vade ve risk sınıfı gider.</Faq>
            <Faq q="Hangi parçalar demo?">Kontratlar, ICM, ICTT ve L1 precompile'ları Fuji'de gerçek. e-Fatura kaydı GİB entegrasyonu yerine operatör anahtarıyla, KYB operatör onayıyla simüle; stabil coin Circle'ın Fuji test USDC'si.</Faq>
            <Faq q="Neden Avalanche?">Fatura verisi için ayrı ve izinli bir L1 (validatorOnly, TxAllowList), finansman için herkese açık C-Chain ve ikisi arasında yerleşik ICM/ICTT: gizlilik ile açık likiditeyi aynı üründe birleştiren yapı bu.</Faq>
          </div>
        </div>
      </section>

      {/* ---------------- son çağrı */}
      <section className="mk-final">
        <div className="mk-sky" aria-hidden />
        <div className="mk-wrap mk-final-in">
          <h2>Kendi kendini kapatan borç zincirini deneyin.</h2>
          <p>Demo ağda 11 firma, 30 fatura ve dolu bir finansör havuzu sizi bekliyor.</p>
          <div className="mk-cta"><button className="primary mk-pill lg" onClick={toLogin}>Uygulamayı aç <ArrowRight size={16} /></button></div>
        </div>
      </section>

      <footer className="mk-wrap mk-foot">
        <span className="brand plain small"><Mark />ouroboros</span>
        <span className="row" style={{ gap: 6 }}><Mock>Fuji test ağı</Mock><Mock>e-Fatura: GİB simüle</Mock><Mock>KYB: operatör onayı</Mock></span>
        <span className="muted">4Vision × Team1 Türkiye DeFi Hackathon · 2026</span>
      </footer>
    </div>
  );
}

function Feature({ icon, title, text, img, delay = 0 }: { icon: ReactNode; title: string; text: string; img: string; delay?: number }) {
  return (
    <Reveal delay={delay}>
      <article className="mk-feature">
        <div className="mk-feature-t"><span className="icon-chip">{icon}</span><div><b>{title}</b><p>{text}</p></div></div>
        <div className="mk-feature-vis"><img src={img} alt={`${title} ekranından kesit`} loading="lazy" /></div>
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

/** Koyu bölümdeki sahneler: ekrana girince başlar, mahsup → erken ödeme → gizlilik sırasıyla döner. */
function DarkScenes() {
  const [ref, seen] = useInView<HTMLDivElement>();
  const [i, setI] = useState(0);
  useEffect(() => {
    if (!seen) return;
    const t = setTimeout(() => setI((n) => (n + 1) % 3), 6000);
    return () => clearTimeout(t);
  }, [seen, i]);
  const scenes = [
    { label: "Mahsup · döngü · 5 firma", el: <Ring /> },
    { label: "Erken ödeme · ICM + ICTT · Fuji", el: <Flow /> },
    { label: "Gizlilik · aynı fatura, iki zincir", el: <Privacy /> },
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
          <button key={n} aria-label={`Sahne ${n + 1}`} onClick={() => setI(n)}>
            {seen && n === i ? <span key={i} style={{ animationDuration: "6000ms" }} /> : n < i ? <span className="done" /> : null}
          </button>
        ))}
      </div>
    </div>
  );
}

