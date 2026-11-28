"use client";
// Welcome card on the dashboard (task 82): only for a new owner account without reports (Uygulama decides), above the
// dashboard. Three shortcuts: company details, new form, ask for the guide on WhatsApp. Closing it is remembered on this
// device per user (fx_hosgeldin_<uid>), so it never comes back. Motion: soft entrance only (globals.css .p-hosgeldin).
import Ikon from "./Ikon";
import { LISANS_WHATSAPP } from "../lib/paket";
import type { Dil } from "../lib/servis";

export const hosGeldinAnahtar = (uid: string) => `fx_hosgeldin_${uid}`;
export function hosGeldinKapali(uid: string): boolean {
  try {
    return localStorage.getItem(hosGeldinAnahtar(uid)) === "1";
  } catch {
    return false;
  }
}

export default function HosGeldinKarti({ uid, dil, onFirma, onYeni, onKapat }: { uid: string; dil: Dil; onFirma: () => void; onYeni: () => void; onKapat: () => void }) {
  const c = (tr: string, en: string) => (dil === "en" ? en : tr);
  const wa = `https://wa.me/${LISANS_WHATSAPP}?text=${encodeURIComponent(c("Merhaba, Fixnote kılavuzunu alabilir miyim?", "Hello, could I get the Fixnote guide?"))}`;
  const kapat = () => {
    try {
      localStorage.setItem(hosGeldinAnahtar(uid), "1");
    } catch {}
    onKapat();
  };
  return (
    <section data-hosgeldin className="card p-hosgeldin" aria-labelledby="hosgeldin-baslik" style={{ position: "relative", padding: "16px 16px 14px", marginBottom: 14, borderColor: "var(--accent)" }}>
      <button type="button" data-hosgeldin-kapat onClick={kapat} aria-label={c("Kapat", "Close")} style={{ position: "absolute", top: 6, right: 6, width: 40, height: 40, border: "none", background: "none", borderRadius: 10, color: "var(--muted)", display: "grid", placeItems: "center", cursor: "pointer" }}>
        <Ikon ad="carpi" boy={16} />
      </button>
      <h2 id="hosgeldin-baslik" style={{ margin: 0, paddingRight: 36, fontSize: 16, fontWeight: 800, lineHeight: 1.35 }}>{c("Hoş geldin! 3 adımda ilk raporun hazır", "Welcome! Your first report in 3 steps")}</h2>
      <p style={{ margin: "4px 0 12px", paddingRight: 36, fontSize: 13, color: "var(--muted)", fontWeight: 600, lineHeight: 1.5 }}>
        {c("Firma bilgilerini gir, ilk servis formunu doldur, raporu PDF olarak WhatsApp'tan gönder.", "Enter your company details, fill in your first service form, send the report as a PDF on WhatsApp.")}
      </p>
      <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
        <button type="button" data-hosgeldin-firma className="chip" onClick={onFirma} style={{ minHeight: 40 }}><Ikon ad="ayar" boy={14} />{c("Firma bilgileri", "Company details")}</button>
        <button type="button" data-hosgeldin-yeni className="btn" onClick={onYeni} style={{ padding: "9px 14px", minHeight: 40 }}><Ikon ad="arti" boy={14} kalinlik={2.6} />{c("Yeni form", "New form")}</button>
        <a data-hosgeldin-wa className="chip" href={wa} target="_blank" rel="noopener noreferrer" style={{ minHeight: 40, textDecoration: "none" }}><Ikon ad="mesaj" boy={14} />{c("Kılavuzu WhatsApp'tan iste", "Ask for the guide on WhatsApp")}</a>
      </div>
    </section>
  );
}
