// Genel bakış (weftrun Overview kalıbı). Sol: o an en değerli tek bilgi ve aksiyon ("Önemli"). Sağ: dikkat
// gerektirenler. Altta likidite metrikleri, sonra nakit akışı; ayarlar en altta.
import { useState, type ReactNode } from "react";
import { erc20Abi, maxUint256 } from "viem";
import { AlertTriangle, ArrowRight, CalendarClock, CheckCircle2, FileText, RefreshCw, Scale, Sparkles, Wallet, Zap } from "lucide-react";
import type { Page } from "../App";
import type { Plan, Snapshot } from "../api";
import { D, write } from "../chain";
import type { Derived } from "../derive";
import { day, FLAG, parseUsdc, rel, usdc } from "../fmt";
import { Amount, Badge, Card, Empty, Meter, Metric, Mock, PageHead, TxButton } from "../ui";
import remoteAbi from "../abi/ERC20TokenRemote.json";
import registryAbi from "../abi/OuroborosRegistry.json";
import homeAbi from "../abi/ERC20TokenHome.json";

const ZERO = "0x0000000000000000000000000000000000000000";
const joinNetting = () => write("l1", D.l1.OuroborosRegistry, registryAbi, "setNettingPolicy", [true, 30]);
const enableAutoPay = () => write("l1", D.l1.ERC20TokenRemote, remoteAbi, "approve", [D.l1.OuroborosLedger, maxUint256]);

export default function Panel({ s, d, refresh, go }: { s: Snapshot; d: Derived; plan: Plan | null; refresh: () => void; go: (p: Page) => void }) {
  const [topUp, setTopUp] = useState(false);
  const [amt, setAmt] = useState("1");
  const [gap, setGap] = useState(String(s.firm.maxMaturityGapDays || 30));

  if (!s.firm.active)
    return (
      <div className="page">
        <PageHead title="Hesabınız henüz açılmadı" sub="Bu adres Ouroboros'ta kayıtlı bir firmaya ait değil." />
        <Card title="Hesap açma adımları">
          <div className="tasks">
            <Task n="1" title="Adresinizi operatöre iletin" sub={<code>{s.me}</code>} action={<button className="ghost sm" onClick={() => navigator.clipboard.writeText(s.me)}>Kopyala</button>} />
            <Task n="2" title="KYB onayı" sub="Operatör firmanızı doğrular; hesabınız açılır ve 1 ORB işlem kredisi yüklenir." />
            <Task n="3" title="Bakiye yükleyin ve mahsuba katılın" sub="Hesap açılınca bu ekranda gösterilir." />
          </div>
        </Card>
      </div>
    );

  const balance = BigInt(s.balance);
  const short = d.due30Sum > balance ? d.due30Sum - balance : 0n;
  const net = d.recvSum - d.paySum;

  // --- "Önemli": öncelik sırasıyla tek mesaj
  let insight: { title: string; body: string; cta: ReactNode };
  if (short > 0n)
    insight = { title: `30 gün içinde ${usdc(short)} açığınız var`, body: `Vadesi gelen ${d.due30.length} borcunuz ${usdc(d.due30Sum)}, bakiyeniz ${usdc(balance)}. Bakiye yükleyin ya da mahsupla borcu azaltın.`, cta: <button className="pill" onClick={() => setTopUp(true)}>Bakiye yükle <ArrowRight size={15} /></button> };
  else if (!s.firm.nettingOptIn && d.potential && d.potential.cycles > 0)
    insight = { title: `${usdc(d.potential.amount)} borcunuz nakitsiz kapanabilir`, body: `${d.potential.cycles} kapalı borç zinciri mahsuba katılmanızı bekliyor. Net pozisyonunuz değişmez; aynı tutarda alacağınız da kapanır.`, cta: <TxButton kind="pill" label="Mahsuba katıl" run={joinNetting} onDone={refresh} /> };
  else if (d.cycles > 0)
    insight = { title: `${usdc(d.nettable)} borç nakitsiz kapanmaya hazır`, body: `${d.cycles} döngüde borcunuz ve alacağınız aynı tutarda azalır; para hareket etmez.`, cta: <button className="pill" onClick={() => go("mahsup")}>Döngüleri gör <ArrowRight size={15} /></button> };
  else if (d.financeable.length > 0)
    insight = { title: `${usdc(d.financeableSum)} alacağınızı bugün nakde çevirebilirsiniz`, body: `${d.financeable.length} faturanız vadesini beklemeden finansör havuzundan avanslanabilir; tutarın ~%90'ı birkaç saniyede bakiyenizde.`, cta: <button className="pill" onClick={() => go("erken-odeme")}>Teklifleri gör <ArrowRight size={15} /></button> };
  else
    insight = { title: net >= 0n ? `Net ${usdc(net)} alacaklısınız` : `Net ${usdc(-net)} borçlusunuz`, body: "Bekleyen mahsup ya da erken ödeme fırsatı yok. Yeni faturalar geldikçe burada görünür.", cta: <button className="pill" onClick={() => go("faturalar")}>Faturalar <ArrowRight size={15} /></button> };

  // --- Dikkat gerektirenler
  const attn: { icon: ReactNode; tone?: "bad" | "warn"; title: string; sub: string; action?: ReactNode }[] = [];
  if (s.firm.flag) attn.push({ icon: <AlertTriangle size={16} />, tone: "bad", title: `${FLAG[s.firm.flag]} bayrağı`, sub: "Mahsup ve finansman kapalı" });
  if (short > 0n) attn.push({ icon: <Wallet size={16} />, tone: "bad", title: "Bakiye 30 günlük ödemelere yetmiyor", sub: `${usdc(short)} eksik` });
  if (!s.firm.nettingOptIn) attn.push({ icon: <RefreshCw size={16} />, tone: "warn", title: "Mahsuba katılmadınız", sub: "Faturalarınız döngülere girmiyor", action: <TxButton size="sm" kind="ghost" label="Katıl" run={joinNetting} onDone={refresh} /> });
  if (!d.autoPay) attn.push({ icon: <CalendarClock size={16} />, tone: "warn", title: "Otomatik ödeme kapalı", sub: "Vadesi gelen borcu elle ödemeniz gerekir", action: <TxButton size="sm" kind="ghost" label="Aç" run={enableAutoPay} onDone={refresh} /> });
  if (d.toAccept.length) attn.push({ icon: <FileText size={16} />, tone: "warn", title: `${d.toAccept.length} fatura onayınızı bekliyor`, sub: "Borç olarak kabul ya da red", action: <button className="ghost sm" onClick={() => go("faturalar")}>Aç</button> });
  if (d.stale.length) attn.push({ icon: <FileText size={16} />, title: `${d.stale.length} alacak teyit bekliyor`, sub: "Teyitsiz alacak mahsuba girmez", action: <button className="ghost sm" onClick={() => go("faturalar")}>Aç</button> });
  if (d.disputed.length) attn.push({ icon: <AlertTriangle size={16} />, tone: "bad", title: `${d.disputed.length} faturada itiraz`, sub: "Operatör kararı bekleniyor" });
  if (balance === 0n) attn.push({ icon: <Wallet size={16} />, title: "Bakiyeniz boş", sub: `C-Chain'den ${D.c.stableSymbol} köprüleyin`, action: <button className="ghost sm" onClick={() => setTopUp(true)}>Yükle</button> });

  // --- Nakit akışı: vadeye göre açık kalemler ve tahmini bakiye (finanse edilmiş alacak zaten tahsil edildi sayılır)
  let running = balance;
  const flow = d.open.slice(0, 10).map((o) => {
    const out = d.isDebt(o);
    const counts = o.status === 2 && !(!out && o.financed);
    if (counts) running += out ? -BigInt(o.remaining) : BigInt(o.remaining);
    return { o, out, after: running, counts };
  });

  return (
    <div className="page">
      <PageHead title="Genel bakış" sub="Bakiyeniz, vadesi gelen borçlarınız ve nakitsiz kapanabilecek olanlar."
        actions={<button className="primary" onClick={() => setTopUp((x) => !x)}><Wallet size={15} />Bakiye yükle</button>} />

      {topUp && (
        <Card title={`Bakiyeye ${D.c.stableSymbol} yükle`} sub={`C-Chain'deki ${D.c.stableSymbol}, ICTT köprüsüyle birkaç saniyede Ouroboros L1'deki bakiyenize geçer. İki imza: onay ve gönderim.`} tone="tint"
          aside={<button className="ghost sm" onClick={() => setTopUp(false)}>Kapat</button>}>
          <div className="row">
            <div className="input-group" style={{ width: 220 }}>
              <input value={amt} onChange={(e) => setAmt(e.target.value)} inputMode="decimal" aria-label="Tutar" />
              <span className="suffix">{D.c.stableSymbol}</span>
            </div>
            <TxButton
              label="Köprüle ve yükle"
              run={async () => {
                const a = parseUsdc(amt);
                const r1 = await write("c", D.c.Stable, erc20Abi, "approve", [D.c.ERC20TokenHome, a]);
                const r2 = await write("c", D.c.ERC20TokenHome, homeAbi, "send", [
                  { destinationBlockchainID: D.l1.blockchainID, destinationTokenTransferrerAddress: D.l1.ERC20TokenRemote, recipient: s.me, primaryFeeTokenAddress: D.c.Stable, primaryFee: 0n, secondaryFee: 0n, requiredGasLimit: 250_000n, multiHopFallback: ZERO },
                  a,
                ]);
                return [r1, r2];
              }}
              onDone={refresh}
            />
            <span className="hint">Cüzdanınızda <Mock>Fuji test {D.c.stableSymbol}</Mock> ve az miktar test AVAX olmalı.</span>
          </div>
        </Card>
      )}

      <div className="cols-main">
        <section className="insight">
          <span className="insight-tag"><Sparkles size={14} />Önemli</span>
          <h2>{insight.title}</h2>
          <p>{insight.body}</p>
          <div className="cta">{insight.cta}</div>
        </section>
        <section className="card attn">
          <div className="card-title" style={{ marginBottom: 8 }}>Dikkat gerektirenler</div>
          {attn.length === 0 ? (
            <div className="attn-item"><span className="icon-chip good"><CheckCircle2 size={16} /></span><div><div className="attn-title">Bekleyen iş yok</div><div className="attn-sub">Hesap kurulumu tamam, onay bekleyen fatura yok</div></div></div>
          ) : attn.slice(0, 5).map((a, i) => (
            <div key={i} className="attn-item">
              <span className={`icon-chip ${a.tone ?? ""}`}>{a.icon}</span>
              <div style={{ minWidth: 0 }}><div className="attn-title">{a.title}</div><div className="attn-sub">{a.sub}</div></div>
              <div>{a.action}</div>
            </div>
          ))}
        </section>
      </div>

      <div className="cols-4">
        <div className="card"><Metric icon={<Wallet size={16} />} label="Bakiye" sub={`${D.c.stableSymbol}.d · Ouroboros L1`}><Amount v={balance} /></Metric></div>
        <div className="card">
          <Metric icon={<CalendarClock size={16} />} label="30 gün içinde ödenecek" tone={short > 0n ? "bad" : undefined} sub={d.due30.length === 0 ? "yaklaşan borç yok" : `${d.due30.length} fatura · ${short > 0n ? `${usdc(short)} eksik` : "bakiye yeterli"}`}>
            <Amount v={d.due30Sum} />
          </Metric>
          <div style={{ padding: "0 22px 20px" }}><Meter value={d.due30Sum} max={balance > d.due30Sum ? balance : d.due30Sum || 1n} tone={short > 0n ? "bad" : undefined} /></div>
        </div>
        <div className="card">
          <Metric icon={<Scale size={16} />} label="Net pozisyon" sub={`alacak ${usdc(d.recvSum)} · borç ${usdc(d.paySum)}`}>
            <span className={net >= 0n ? "pos" : "neg"}><Amount v={net >= 0n ? net : -net} sign={net >= 0n ? "+" : "−"} /></span>
          </Metric>
          <div style={{ padding: "0 22px 20px" }}>
            <div className="split"><span style={{ flex: Number(d.recvSum) || 0.0001 }} /><span style={{ flex: Number(d.paySum) || 0.0001 }} /></div>
          </div>
        </div>
        <div className="card">
          <Metric icon={<Zap size={16} />} label="Nakde çevrilebilir" sub={d.financeable.length ? `${d.financeable.length} alacak · erken ödemeye uygun` : "uygun alacak yok"}><Amount v={d.financeableSum} /></Metric>
        </div>
      </div>

      <Card title="Nakit akışı" sub="Vadeye göre açık kalemler ve her kalemden sonraki tahmini bakiye." flush
        aside={<button className="ghost sm" onClick={() => go("faturalar")}>Tüm faturalar <ArrowRight size={14} /></button>}>
        {flow.length === 0 ? <Empty title="Açık fatura yok" /> : (
          <table>
            <thead><tr><th>Vade</th><th>Karşı taraf</th><th className="r">Giriş</th><th className="r">Çıkış</th><th className="r">Tahmini bakiye</th></tr></thead>
            <tbody>
              {flow.map(({ o, out, after, counts }) => (
                <tr key={o.id} className={counts ? "" : "dim"}>
                  <td><div className="cell-main">{day(o.dueDate)}</div><div className="cell-sub">{rel(o.dueDate, s.now)}</div></td>
                  <td>
                    <div className="cell-main">{o.counterpartyLabel ?? o.counterparty.slice(0, 10)}</div>
                    <div className="cell-sub">{out ? "borç" : "alacak"}{o.financed && !out && " · erken ödendi"}{o.status === 3 && " · itirazlı"}</div>
                  </td>
                  <td className="r pos">{!out && <Amount v={o.remaining} sign="+" />}</td>
                  <td className="r neg">{out && <Amount v={o.remaining} sign="−" />}</td>
                  <td className={`r ${after < 0n ? "neg" : ""}`}><Amount v={after < 0n ? -after : after} sign={after < 0n ? "−" : undefined} /></td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </Card>

      <div className="cols">
        <Card title="Vadede otomatik ödeme" sub="Yetki yalnızca vadesi gelmiş kendi borcunuzu, doğru alacaklıya, tam kalan tutar kadar ödemeye yarar."
          aside={d.autoPay ? <Badge tone="good">açık</Badge> : <Badge>kapalı</Badge>}>
          <TxButton size="sm" label={d.autoPay ? "Kapat" : "Aç"} kind={d.autoPay ? "ghost" : "primary"}
            run={() => write("l1", D.l1.ERC20TokenRemote, remoteAbi, "approve", [D.l1.OuroborosLedger, d.autoPay ? 0n : maxUint256])} onDone={refresh} />
        </Card>
        <Card title="Mahsup politikası" sub="Aynı döngüdeki faturaların vadeleri arasında kabul ettiğiniz en büyük fark. Döngüde en katı firmanın toleransı uygulanır."
          aside={s.firm.nettingOptIn ? <Badge tone="good">katılıyor · ≤ {s.firm.maxMaturityGapDays} gün</Badge> : <Badge>katılmıyor</Badge>}>
          <div className="row">
            <div className="input-group" style={{ width: 140 }}>
              <input value={gap} onChange={(e) => setGap(e.target.value)} inputMode="numeric" aria-label="Vade farkı" />
              <span className="suffix">gün</span>
            </div>
            <TxButton size="sm" label={s.firm.nettingOptIn ? "Güncelle" : "Mahsuba katıl"} run={() => write("l1", D.l1.OuroborosRegistry, registryAbi, "setNettingPolicy", [true, Number(gap)])} onDone={refresh} />
            {s.firm.nettingOptIn && <TxButton size="sm" label="Mahsuptan çık" kind="ghost" run={() => write("l1", D.l1.OuroborosRegistry, registryAbi, "setNettingPolicy", [false, Number(gap)])} onDone={refresh} />}
          </div>
        </Card>
      </div>
      <div className="hint">İşlem kredisi {(Number(BigInt(s.gas) / 10n ** 14n) / 10_000).toLocaleString("tr-TR")} ORB · Ouroboros L1 gaz tokeni, KYB'de operatör yükler.</div>
    </div>
  );
}

function Task({ title, sub, action, done, n }: { title: string; sub?: ReactNode; action?: ReactNode; done?: boolean; n?: string }) {
  return (
    <div className={done ? "task done" : "task"}>
      <span className="task-check">{done ? "✓" : n ?? ""}</span>
      <div><div className="task-title">{title}</div>{sub && <div className="task-sub">{sub}</div>}</div>
      <div>{action}</div>
    </div>
  );
}
