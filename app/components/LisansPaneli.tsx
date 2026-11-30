"use client";
import { createContext, useContext, useEffect, useRef, useState, type CSSProperties, type KeyboardEvent, type ReactNode } from "react";
import Link from "next/link";
import Ikon from "./Ikon";
import { lisansOku } from "./odeme";
import { IYZICO_ACIK, LISANS, LISANS_WHATSAPP, lisansAdi, lisansBirimi, lisansYazisi, tl, type LisansTuru } from "../lib/paket";
import { satinAlmaSayfasiniAc } from "../lib/satinAlma";
import type { Dil } from "../lib/servis";

// Licence panel (task 89). With card payment off (IYZICO_ACIK) every "Get a licence" opens this panel instead of a page:
// 1) "onay": payment is made on motiqai.com; type the Fixnote account's email there (shown with a copy button).
//    "Open the payment page" calls satinAlmaSayfasiniAc (app/lib/satinAlma.ts, the only place with the address).
// 2) "bekleme": the licence opens within 24 hours (the owner writes public.abonelikler by hand); "Check my licence"
//    (lisansOku, app/components/odeme.ts) and a small WhatsApp link for problems.
// Closing unmounts it, so it opens again at step 1. With card payment on, the buttons stay links to /abonelik (task 81).
// Opened from the licence page cards (AbonelikSecimi.tsx, the card's licence) and, through LisansPaneliBaglam, from the
// top bar and the read-only menu buttons in /app (HesapKapisi.tsx, Uygulama.tsx; yearly, renewal: the current licence).
// Motion: globals.css "licence panel" (opacity and transform only, off with reduced motion).

// Opens the panel in /app (provided by HesapKapisi for the owner; null for a technician or outside the app).
export const LisansPaneliBaglam = createContext<((donem: LisansTuru) => void) | null>(null);

// "Get a licence" / "Renew" in /app: a button that opens the panel, or the old link to /abonelik when card payment is on
// (or no panel is available). data-* attributes pass through.
export function LisansAlDugme({ donem = "yillik", className, style, children, ...veri }: { donem?: LisansTuru; className?: string; style?: CSSProperties; children: ReactNode; [ad: `data-${string}`]: string | boolean | undefined }) {
  const ac = useContext(LisansPaneliBaglam);
  if (IYZICO_ACIK || !ac)
    return <Link href="/abonelik" className={className} style={style} {...veri}>{children}</Link>;
  return <button type="button" aria-haspopup="dialog" className={className} style={style} onClick={() => ac(donem)} {...veri}>{children}</button>;
}

type Kontrol = { tur: "" } | { tur: "bakiyor" } | { tur: "yok" } | { tur: "hata" } | { tur: "aktif"; yazi: string };

export default function LisansPaneli({ donem, uid, eposta, dil, onKapat }: { donem: LisansTuru; uid: string; eposta: string; dil: Dil; onKapat: () => void }) {
  const c = (tr: string, en: string) => (dil === "en" ? en : tr);
  const [gorunum, setGorunum] = useState<"onay" | "bekleme">("onay");
  const [kopyalandi, setKopyalandi] = useState(false);
  const [kontrol, setKontrol] = useState<Kontrol>({ tur: "" });
  const kartRef = useRef<HTMLDivElement>(null);
  const epostaRef = useRef<HTMLSpanElement>(null);

  // Page behind does not scroll (html scrolls, since globals.css clips its overflow-x); the scrollbar's width is kept
  // as padding so the page does not shift. Focus returns to the button that opened the panel.
  useEffect(() => {
    const acan = document.activeElement as HTMLElement | null;
    const html = document.documentElement;
    const once = { tasma: html.style.overflow, bosluk: html.style.paddingRight };
    const cubuk = window.innerWidth - html.clientWidth;
    html.style.overflow = "hidden";
    if (cubuk > 0) html.style.paddingRight = `${cubuk}px`;
    return () => {
      html.style.overflow = once.tasma;
      html.style.paddingRight = once.bosluk;
      acan?.focus?.();
    };
  }, []);
  useEffect(() => {
    kartRef.current?.querySelector<HTMLElement>("[data-ilk-odak]")?.focus();
  }, [gorunum]);

  // Escape closes; Tab stays inside the panel.
  const tus = (e: KeyboardEvent) => {
    if (e.key === "Escape") {
      e.stopPropagation();
      onKapat();
      return;
    }
    if (e.key !== "Tab") return;
    const odak = Array.from(kartRef.current?.querySelectorAll<HTMLElement>("button:not([disabled]), a[href]") ?? []);
    if (!odak.length) return;
    const ilk = odak[0];
    const son = odak[odak.length - 1];
    if (e.shiftKey && document.activeElement === ilk) {
      e.preventDefault();
      son.focus();
    } else if (!e.shiftKey && document.activeElement === son) {
      e.preventDefault();
      ilk.focus();
    }
  };

  const kopyala = async () => {
    let oldu = false;
    try {
      await navigator.clipboard.writeText(eposta);
      oldu = true;
    } catch {}
    if (!oldu && epostaRef.current) {
      // No clipboard permission (older browsers): select the address and copy; it stays selected to copy by hand.
      const r = document.createRange();
      r.selectNodeContents(epostaRef.current);
      const s = window.getSelection();
      s?.removeAllRanges();
      s?.addRange(r);
      try {
        oldu = document.execCommand("copy");
      } catch {}
    }
    if (oldu) {
      setKopyalandi(true);
      window.setTimeout(() => setKopyalandi(false), 2000);
    }
  };

  const odemeyeGit = () => {
    satinAlmaSayfasiniAc(donem, dil);
    setGorunum("bekleme");
  };

  const kontrolEt = async () => {
    setKontrol({ tur: "bakiyor" });
    const s = await lisansOku(uid);
    setKontrol(s.tur === "aktif" ? { tur: "aktif", yazi: lisansYazisi(s.donem, s.bitis, dil) } : s);
  };

  const wa = `https://wa.me/${LISANS_WHATSAPP}?text=${encodeURIComponent(c(`Merhaba, Fixnote lisansı için ödeme yaptım. Hesap e-postam: ${eposta}`, `Hello, I've paid for a Fixnote licence. My account email: ${eposta}`))}`;
  const metin = { fontSize: 14.5, color: "var(--muted)", fontWeight: 600, lineHeight: 1.6, margin: 0 } as const;

  return (
    <div className="lp-arka no-print" onMouseDown={(e) => e.target === e.currentTarget && onKapat()} onKeyDown={tus}>
      <div ref={kartRef} role="dialog" aria-modal="true" aria-labelledby="lp-baslik" data-lisans-paneli={gorunum} data-donem={donem} className="lp-kart">
        <button type="button" data-lp-kapat onClick={onKapat} aria-label={c("Kapat", "Close")} style={{ position: "absolute", top: 8, right: 8, width: 40, height: 40, border: "none", background: "none", borderRadius: 10, color: "var(--muted)", display: "grid", placeItems: "center", cursor: "pointer" }}>
          <Ikon ad="carpi" boy={16} />
        </button>
        <span data-lp-lisans className="num" style={{ display: "inline-block", fontSize: 12.5, fontWeight: 700, color: "var(--accent-ink)", background: "var(--accent-soft)", borderRadius: 999, padding: "4px 10px", marginRight: 40 }}>
          {lisansAdi(donem, dil)} · {tl(LISANS[donem], dil)} {lisansBirimi(donem, dil)}
        </span>

        {gorunum === "onay" ? (
          <>
            <h2 id="lp-baslik" style={{ fontSize: 20, fontWeight: 800, letterSpacing: "-0.03em", lineHeight: 1.3, margin: "12px 0 8px" }}>{c("Ödeme motiqai.com'da yapılır", "Payment is made on motiqai.com")}</h2>
            <p style={metin}>{c("Ödeme sayfasında e-posta olarak Fixnote hesabındaki adresi yaz:", "On the payment page, enter the email address of your Fixnote account:")}</p>
            <div style={{ display: "flex", alignItems: "center", gap: 8, marginTop: 10, padding: "8px 8px 8px 12px", border: "1px solid var(--line)", borderRadius: 12, background: "var(--bg)" }}>
              <span ref={epostaRef} data-lp-eposta style={{ flex: 1, minWidth: 0, fontSize: 15, fontWeight: 800, color: "var(--ink)", overflowWrap: "anywhere", userSelect: "all" }}>{eposta}</span>
              <button type="button" data-lp-kopyala className="chip" onClick={kopyala} style={{ flex: "none", minHeight: 40 }}>
                <Ikon ad={kopyalandi ? "tik" : "kopya"} boy={14} />{kopyalandi ? c("Kopyalandı", "Copied") : c("Kopyala", "Copy")}
              </button>
            </div>
            <p style={{ ...metin, marginTop: 10 }}>{c("Böylece lisansını doğru hesaba açarız.", "That way we activate your licence on the right account.")}</p>
            <div style={{ display: "grid", gap: 8, marginTop: 20 }}>
              <button type="button" data-ilk-odak data-lp-ac className="btn" onClick={odemeyeGit} style={{ width: "100%", paddingTop: 13, paddingBottom: 13 }}>
                {c("Ödeme sayfasını aç", "Open the payment page")}<Ikon ad="dis" boy={15} />
              </button>
              <button type="button" data-lp-vazgec className="btn btn-ghost" onClick={onKapat} style={{ width: "100%" }}>{c("Vazgeç", "Cancel")}</button>
            </div>
          </>
        ) : (
          <>
            <h2 id="lp-baslik" style={{ fontSize: 20, fontWeight: 800, letterSpacing: "-0.03em", lineHeight: 1.3, margin: "12px 0 8px" }}>{c("Ödemeden sonra", "After you pay")}</h2>
            <p style={metin}>{c("Ödemeni tamamladıysan lisansın en geç 24 saat içinde açılır. Açıldığında aşağıdaki düğmeye bas.", "If you've completed the payment, your licence is activated within 24 hours at the latest. When it is, press the button below.")}</p>
            <button type="button" data-ilk-odak data-lp-kontrol className="btn" onClick={kontrolEt} disabled={kontrol.tur === "bakiyor"} style={{ width: "100%", marginTop: 18, paddingTop: 13, paddingBottom: 13 }}>
              {kontrol.tur === "bakiyor" ? c("Kontrol ediliyor…", "Checking…") : c("Lisansımı kontrol et", "Check my licence")}
            </button>
            {kontrol.tur === "aktif" && (
              <div role="status" data-lp-sonuc="aktif" style={{ marginTop: 10, fontSize: 14, fontWeight: 700, color: "var(--ok)", textAlign: "center" }}>
                {kontrol.yazi} · <a href="/app" style={{ textDecoration: "underline", textUnderlineOffset: 3, display: "inline-block", padding: "6px 0" }}>{c("Devam et", "Continue")}</a>
              </div>
            )}
            {kontrol.tur === "yok" && <div role="status" data-lp-sonuc="yok" style={{ marginTop: 10, fontSize: 14, fontWeight: 700, color: "var(--warn)", textAlign: "center" }}>{c("Henüz açılmadı", "Not active yet")}</div>}
            {kontrol.tur === "hata" && <div role="alert" data-lp-sonuc="hata" style={{ marginTop: 10, fontSize: 13.5, fontWeight: 700, color: "var(--bad)", textAlign: "center" }}>{c("Bağlantı kurulamadı. İnternetini kontrol edip tekrar dene.", "Couldn't connect. Check your internet connection and try again.")}</div>}
            <a data-lp-whatsapp href={wa} target="_blank" rel="noopener noreferrer" style={{ display: "flex", alignItems: "center", justifyContent: "center", gap: 6, marginTop: 12, padding: "8px 4px", fontSize: 13, fontWeight: 700, color: "var(--muted)", textDecoration: "underline", textUnderlineOffset: 3 }}>
              <Ikon ad="mesaj" boy={13} />{c("Sorun mu var? WhatsApp'tan yaz", "Having trouble? Message us on WhatsApp")}
            </a>
          </>
        )}
      </div>
    </div>
  );
}
