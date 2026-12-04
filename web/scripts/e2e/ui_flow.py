# Arayüz uçtan uca testi (Playwright): giriş → panel → döngüyü mahsup et → erken ödeme (ICM+ICTT) → finansör → operatör.
# Önkoşul: vite preview :4173, dev-api :8787, test-wallet :8899 (firma) ve :8898 (operatör), yerel Avalanche ağı.
import re, sys, time
from playwright.sync_api import sync_playwright, expect

OUT = sys.argv[1] if len(sys.argv) > 1 else "/tmp/ui"
FIRM = sys.argv[2] if len(sys.argv) > 2 else "Kardelen Dokuma"
SHIM = """port => { window.ethereum = { isMetaMask: true, request: async ({method, params}) => {
  const r = await fetch('http://127.0.0.1:' + port, {method: 'POST', headers: {'content-type': 'application/json'}, body: JSON.stringify({method, params})});
  const j = await r.json(); if (j.error) { const e = new Error(j.error.message); e.code = j.error.code; throw e; } return j.result; } }; }"""

def page_for(p, port):
    b = p.chromium.launch(executable_path="/usr/bin/google-chrome", args=["--no-sandbox"])
    pg = b.new_page(viewport={"width": 1280, "height": 900})
    pg.add_init_script(f"({SHIM})({port})")
    errors = []
    pg.on("console", lambda m: errors.append(m.text) if m.type == "error" else None)
    pg.goto("http://127.0.0.1:4173/")
    return b, pg, errors

log = []
def step(msg): log.append(msg); print("PASS ", msg, flush=True)

with sync_playwright() as p:
    b, pg, errors = page_for(p, 8899)
    pg.screenshot(path=f"{OUT}/0-giris.png")
    pg.get_by_role("button", name="Hesabımla giriş yap").click()
    expect(pg.get_by_text("Bakiyem")).to_be_visible(timeout=30000)
    expect(pg.locator(".who-name")).to_have_text(FIRM, timeout=30000)
    pg.screenshot(path=f"{OUT}/1-tek-bakiye.png", full_page=True); step(f"giriş + tek bakiye paneli ({FIRM})")

    pg.get_by_role("button", name="Faturalar").click()
    expect(pg.get_by_text("Alacaklarım")).to_be_visible()
    pg.screenshot(path=f"{OUT}/2-faturalar.png", full_page=True); step("faturalar")

    pg.get_by_role("button", name="Döngüler").click()
    expect(pg.get_by_text("Döngüleriniz")).to_be_visible(timeout=30000)
    time.sleep(1)
    pg.screenshot(path=f"{OUT}/3-donguler.png", full_page=True)
    n_before = pg.locator(".card-title", has_text=re.compile(r"^Döngü \d")).count()
    if n_before:
        pg.get_by_role("button", name="Mahsubu çalıştır").first.click()
        expect(pg.locator(".toast", has_text="Mahsubu çalıştır")).to_be_visible(timeout=60000)
        expect(pg.locator(".toast.bad")).to_have_count(0)
        step(f"mahsup tx zincirde onaylandı ({n_before} döngüden ilki)")
        time.sleep(9)
        pg.screenshot(path=f"{OUT}/4-mahsup-sonrasi.png", full_page=True)
    else:
        step("bu firmayı içeren döngü kalmamış (önceki koşular mahsup etti)")

    pg.get_by_role("button", name="Erken ödeme").click()
    expect(pg.get_by_role("button", name="Erken öde", exact=True).first).to_be_visible(timeout=30000)
    pg.screenshot(path=f"{OUT}/5-erken-odeme.png", full_page=True)
    pg.get_by_role("button", name="Erken öde", exact=True).first.click()
    expect(pg.locator(".toast", has_text="Erken öde")).to_be_visible(timeout=60000)
    expect(pg.locator(".toast.bad")).to_have_count(0); step("finansman talebi L1'de (ICM gönderildi)")
    expect(pg.get_by_text("Avans ödendi").first).to_be_visible(timeout=90000)
    pg.screenshot(path=f"{OUT}/6-avans-geldi.png", full_page=True); step("havuz onayladı, avans ICTT ile geldi (arayüzde)")

    pg.get_by_role("button", name="Finansör").click()
    expect(pg.get_by_text("Havuz varlığı")).to_be_visible(timeout=30000)
    expect(pg.locator("table code").first).to_be_visible(timeout=30000)
    pg.screenshot(path=f"{OUT}/7-finansor.png", full_page=True); step("finansör paneli: son anlaşma taahhüt hash'iyle görünür")

    pg.get_by_role("button", name="Operatör").click()
    expect(pg.get_by_text("yalnızca konsorsiyum operatörü")).to_be_visible(timeout=30000); step("firma operatör ekranına giremez")
    b.close()

    b, pg, errors2 = page_for(p, 8898)
    pg.get_by_role("button", name="Hesabımla giriş yap").click()
    expect(pg.get_by_text("Hesabınız henüz açılmadı").or_(pg.get_by_text("Bakiyem"))).to_be_visible(timeout=30000)
    pg.get_by_role("button", name="Operatör").click()
    expect(pg.locator("svg.graph")).to_be_visible(timeout=60000)
    pg.screenshot(path=f"{OUT}/8-operator.png", full_page=True); step("operatör: OSB borç grafiği ve döngüler")
    b.close()
    bad = [e for e in errors + errors2 if "favicon" not in e]
    print("console errors:", bad[:5])
print("== UI:", len(log), "adım geçti")
