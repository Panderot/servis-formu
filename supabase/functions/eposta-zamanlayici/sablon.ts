// Fixnote e-posta şablonları (görev 82). Saf fonksiyonlar: Deno ya da Node'a özgü hiçbir şey yok (önizleme betiği
// ../fixnote-kontrol/gorev-82/ bunları Node ile çizer). Görünüm motiqai.com temasıdır: koyu zemin, tek turuncu vurgu.
// Tablo düzeni, en fazla 560 px, bütün stiller satır içi (e-posta programları <style> ve dış CSS'i güvenilir okumaz).
// Satıcı bilgisi app/lib/satici.ts (SATICI), WhatsApp numarası app/lib/paket.ts (LISANS_WHATSAPP), fiyatlar
// app/lib/paket.ts (LISANS) ile aynı kalmalı.

export type Tur = "hos_geldin" | "deneme_yarin" | "deneme_bitti";
export type Dil = "tr" | "en";
export interface Eposta {
  subject: string;
  html: string;
  text: string;
}

const RENK = { zemin: "#050505", kart: "#111111", kenar: "#222222", yazi: "#F0EDE9", ikincil: "#A8A29E", vurgu: "#FF7A00" };
const FONT = "'Manrope', Arial, Helvetica, sans-serif";
const WHATSAPP = "905369011714";
const ADRES = "Mecidiyeköy Mah. Selahattin Pınar Aralığı Sk. Hüseyin Özer İş Merkezi No: 3 İç Kapı No: 8, 34387 Şişli / İstanbul";

const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

// Lisans satın alma sayfası (motiqai.com). Parametresiz: bütün lisanslar.
export function lisansLinki(dil: Dil, lisans?: "aylik" | "yillik" | "suresiz"): string {
  const kok = dil === "en" ? "https://motiqai.com/buy" : "https://motiqai.com/satin-al";
  return lisans ? `${kok}?lisans=${lisans}` : kok;
}
const waLinki = (dil: Dil) =>
  `https://wa.me/${WHATSAPP}?text=${encodeURIComponent(dil === "en" ? "Hello, I need help with Fixnote." : "Merhaba, Fixnote ile ilgili yardım istiyorum.")}`;

// ---------- yapı taşları ----------

const p = (metin: string, ek = "") =>
  `<p style="margin:0 0 16px;font-family:${FONT};font-size:16px;line-height:1.6;color:${RENK.yazi};${ek}">${metin}</p>`;

const baslik = (metin: string) =>
  `<h1 style="margin:0 0 16px;font-family:${FONT};font-size:26px;line-height:1.25;font-weight:800;color:${RENK.yazi};letter-spacing:-0.01em;">${esc(metin)}</h1>`;

// Kurşun geçirmez düğme: arka plan td'de (Outlook dahil her yerde görünür), bağlantı içinde.
const dugme = (yazi: string, href: string) => `
<table role="presentation" cellpadding="0" cellspacing="0" border="0" style="margin:24px 0 0;border-collapse:separate;">
  <tr>
    <td align="center" bgcolor="${RENK.vurgu}" style="background:${RENK.vurgu};border-radius:10px;">
      <a href="${esc(href)}" target="_blank" style="display:inline-block;padding:14px 28px;font-family:${FONT};font-size:16px;line-height:1.2;font-weight:700;color:${RENK.zemin};text-decoration:none;border-radius:10px;">${esc(yazi)}</a>
    </td>
  </tr>
</table>`;

const kucukLink = (yazi: string, href: string) =>
  `<p style="margin:16px 0 0;font-family:${FONT};font-size:14px;line-height:1.5;"><a href="${esc(href)}" target="_blank" style="color:${RENK.vurgu};text-decoration:underline;">${esc(yazi)}</a></p>`;

const adimlar = (liste: string[]) => `
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="margin:8px 0 0;">
  ${liste
    .map(
      (a, i) => `<tr>
    <td valign="top" width="36" style="padding:0 0 14px;font-family:${FONT};font-size:16px;line-height:1.6;font-weight:800;color:${RENK.vurgu};">${i + 1}.</td>
    <td valign="top" style="padding:0 0 14px;font-family:${FONT};font-size:16px;line-height:1.6;color:${RENK.yazi};">${esc(a)}</td>
  </tr>`,
    )
    .join("")}
</table>`;

type Fiyat = { ad: string; tutar: string; alt: string; href: string; onerilen?: boolean };
const fiyatKutulari = (liste: Fiyat[], onerilenYazi: string) => `
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="margin:8px 0 0;border-collapse:separate;">
  ${liste
    .map((f) => {
      const kenar = f.onerilen ? `2px solid ${RENK.vurgu}` : `1px solid ${RENK.kenar}`;
      const etiket = f.onerilen
        ? ` <span style="display:inline-block;margin-left:6px;padding:2px 8px;border-radius:999px;background:${RENK.vurgu};color:${RENK.zemin};font-size:11px;line-height:1.5;font-weight:700;vertical-align:2px;">${esc(onerilenYazi)}</span>`
        : "";
      return `<tr><td style="padding:0 0 10px;">
    <a href="${esc(f.href)}" target="_blank" style="display:block;text-decoration:none;color:${RENK.yazi};">
      <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" bgcolor="${RENK.zemin}" style="background:${RENK.zemin};border:${kenar};border-radius:12px;border-collapse:separate;">
        <tr>
          <td style="padding:16px 18px;font-family:${FONT};">
            <div style="font-size:15px;line-height:1.4;font-weight:700;color:${RENK.yazi};">${esc(f.ad)}${etiket}</div>
            <div style="font-size:22px;line-height:1.3;font-weight:800;color:${RENK.yazi};margin-top:4px;">${esc(f.tutar)}</div>
            <div style="font-size:13px;line-height:1.5;color:${RENK.ikincil};margin-top:2px;">${esc(f.alt)}</div>
          </td>
        </tr>
      </table>
    </a>
  </td></tr>`;
    })
    .join("")}
</table>`;

const altBilgi = (dil: Dil | "iki") => {
  const neden = {
    tr: "Bu e-postayı Fixnote hesabın olduğu için aldın.",
    en: "You received this email because you have a Fixnote account.",
  };
  const isletme = (d: Dil) =>
    `Baret Güngörmezer (${d === "en" ? "sole proprietorship" : "şahıs işletmesi"}) · ${esc(ADRES)}${d === "en" ? ", Türkiye" : ""} · ` +
    `<a href="mailto:info@motiqai.com" style="color:${RENK.ikincil};text-decoration:underline;">info@motiqai.com</a> · ` +
    `<a href="https://motiqai.com" target="_blank" style="color:${RENK.ikincil};text-decoration:underline;">motiqai.com</a>`;
  const ilk = dil === "iki" ? `${esc(neden.tr)}<br>${esc(neden.en)}` : esc(neden[dil]);
  return `<p style="margin:0 0 8px;font-family:${FONT};font-size:12px;line-height:1.6;color:${RENK.ikincil};">${ilk}</p>
<p style="margin:0;font-family:${FONT};font-size:12px;line-height:1.6;color:${RENK.ikincil};">${isletme(dil === "en" ? "en" : "tr")}</p>`;
};

// Gizli önizleme metni (gelen kutusunda konunun yanında görünen satır). Arkasındaki boşluklar e-posta programının
// gövdeden metin çekip önizlemeye eklemesini engeller.
const onizleme = (metin: string) =>
  `<div style="display:none;max-height:0;max-width:0;overflow:hidden;opacity:0;mso-hide:all;font-size:1px;line-height:1px;color:${RENK.zemin};">${esc(metin)}${"&#8199;&#65279;&#847; ".repeat(40)}</div>`;

function sayfa(o: { dil: Dil; konu: string; onizleme: string; govde: string; alt: string }): string {
  return `<!DOCTYPE html>
<html lang="${o.dil}" xmlns="http://www.w3.org/1999/xhtml">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta http-equiv="X-UA-Compatible" content="IE=edge">
<meta name="color-scheme" content="dark">
<meta name="supported-color-schemes" content="dark">
<title>${esc(o.konu)}</title>
<link href="https://fonts.googleapis.com/css2?family=Manrope:wght@400;700;800&amp;display=swap" rel="stylesheet">
</head>
<body style="margin:0;padding:0;background:${RENK.zemin};color:${RENK.yazi};-webkit-text-size-adjust:100%;" bgcolor="${RENK.zemin}">
${onizleme(o.onizleme)}
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" bgcolor="${RENK.zemin}" style="background:${RENK.zemin};">
  <tr>
    <td align="center" style="padding:32px 16px;">
      <!--[if mso]><table role="presentation" width="560" align="center" cellpadding="0" cellspacing="0" border="0"><tr><td><![endif]-->
      <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="max-width:560px;">
        <tr>
          <td style="padding:0 4px 20px;font-family:${FONT};font-size:22px;line-height:1;font-weight:800;color:${RENK.yazi};letter-spacing:-0.01em;">Fixnote<span style="color:${RENK.vurgu};">.</span></td>
        </tr>
        <tr>
          <td bgcolor="${RENK.kart}" style="background:${RENK.kart};border:1px solid ${RENK.kenar};border-radius:16px;padding:32px 28px;">
${o.govde}
          </td>
        </tr>
        <tr>
          <td style="padding:20px 4px 0;">
${o.alt}
          </td>
        </tr>
      </table>
      <!--[if mso]></td></tr></table><![endif]-->
    </td>
  </tr>
</table>
</body>
</html>`;
}

const altMetin = (dil: Dil) =>
  (dil === "en"
    ? "You received this email because you have a Fixnote account.\nBaret Güngörmezer (sole proprietorship) · " + ADRES + ", Türkiye"
    : "Bu e-postayı Fixnote hesabın olduğu için aldın.\nBaret Güngörmezer (şahıs işletmesi) · " + ADRES) +
  "\ninfo@motiqai.com · motiqai.com";

// ---------- içerik ----------

export function sablon(tur: Tur, dil: Dil, o: { uygulamaUrl: string }): Eposta {
  const en = dil === "en";
  const ik = RENK.ikincil;

  if (tur === "hos_geldin") {
    const k = en
      ? {
          konu: "Welcome to Fixnote",
          onizleme: "Your 3-day trial has started. Your first report takes 5 minutes.",
          baslik: "Welcome! Your trial has started.",
          metin: "For 3 days every Fixnote feature is open to you. We don't ask for a card.",
          adimlar: [
            "Enter your company details: logo, header, contact.",
            "Fill in your first service form and get it signed on screen.",
            "Send the branded A4 report as a PDF on WhatsApp.",
          ],
          dugme: "Open Fixnote",
          not: ["Stuck somewhere? Reply to this email or ", "message us on WhatsApp", "."],
        }
      : {
          konu: "Fixnote'a hoş geldin",
          onizleme: "3 günlük denemen başladı. İlk raporun 5 dakika sürer.",
          baslik: "Hoş geldin! Denemen başladı.",
          metin: "3 gün boyunca Fixnote'un bütün özellikleri açık. Kart bilgisi istemiyoruz.",
          adimlar: [
            "Firma bilgilerini gir: logo, başlık, iletişim.",
            "İlk servis formunu doldur, müşteriye ekranda imzalat.",
            "Firma başlıklı A4 raporu PDF olarak WhatsApp'tan gönder.",
          ],
          dugme: "Fixnote'u aç",
          not: ["Takıldığın yerde bu e-postaya yanıt ver ya da ", "WhatsApp'tan yaz", "."],
        };
    const govde =
      baslik(k.baslik) +
      p(esc(k.metin)) +
      adimlar(k.adimlar) +
      dugme(k.dugme, o.uygulamaUrl) +
      p(
        `${esc(k.not[0])}<a href="${esc(waLinki(dil))}" target="_blank" style="color:${RENK.vurgu};text-decoration:underline;">${esc(k.not[1])}</a>${esc(k.not[2])}`,
        `margin:24px 0 0;font-size:14px;color:${ik};`,
      );
    const text = [
      k.baslik,
      "",
      k.metin,
      "",
      ...k.adimlar.map((a, i) => `${i + 1}) ${a}`),
      "",
      `${k.dugme}: ${o.uygulamaUrl}`,
      "",
      `${k.not[0]}${k.not[1]}: https://wa.me/${WHATSAPP}`,
      "",
      "--",
      altMetin(dil),
    ].join("\n");
    return { subject: k.konu, html: sayfa({ dil, konu: k.konu, onizleme: k.onizleme, govde, alt: altBilgi(dil) }), text };
  }

  if (tur === "deneme_yarin") {
    const fiyatlar: Fiyat[] = en
      ? [
          { ad: "Monthly", tutar: "499 TL / month", alt: "Pay monthly · no commitment", href: lisansLinki(dil, "aylik") },
          { ad: "Yearly", tutar: "4,790 TL / year", alt: "399.17 TL a month · save 20%", href: lisansLinki(dil, "yillik"), onerilen: true },
          { ad: "Lifetime", tutar: "8,990 TL", alt: "One payment · first year of updates and support included", href: lisansLinki(dil, "suresiz") },
        ]
      : [
          { ad: "Aylık", tutar: "499 TL / ay", alt: "Her ay öde · taahhüt yok", href: lisansLinki(dil, "aylik") },
          { ad: "Yıllık", tutar: "4.790 TL / yıl", alt: "Ayda 399,17 TL · %20 avantajlı", href: lisansLinki(dil, "yillik"), onerilen: true },
          { ad: "Süresiz", tutar: "8.990 TL", alt: "Tek ödeme · ilk yıl güncelleme ve destek dahil", href: lisansLinki(dil, "suresiz") },
        ];
    const k = en
      ? {
          konu: "Your Fixnote trial ends tomorrow",
          onizleme: "Your records stay; with a licence you carry on where you left off.",
          baslik: "Your trial ends tomorrow",
          metin: "When the trial ends your records are not deleted, they just become read-only. Get a licence and you carry on where you left off.",
          onerilen: "Recommended",
          altSatir: "Prices in TL (TRY), VAT included. One licence runs on one device.",
          dugme: "Get a licence",
        }
      : {
          konu: "Fixnote denemen yarın bitiyor",
          onizleme: "Kayıtların kaybolmaz; lisansla kaldığın yerden devam edersin.",
          baslik: "Denemen yarın bitiyor",
          metin: "Deneme bitince kayıtların silinmez, sadece salt okunur olur. Lisans alınca kaldığın yerden devam edersin.",
          onerilen: "Önerilen",
          altSatir: "Fiyatlar TL, KDV dahil. Bir lisans bir cihazda çalışır.",
          dugme: "Lisans al",
        };
    const govde =
      baslik(k.baslik) +
      p(esc(k.metin), "margin:0 0 20px;") +
      fiyatKutulari(fiyatlar, k.onerilen) +
      p(esc(k.altSatir), `margin:6px 0 0;font-size:13px;color:${ik};`) +
      dugme(k.dugme, lisansLinki(dil, "yillik"));
    const text = [
      k.baslik,
      "",
      k.metin,
      "",
      ...fiyatlar.map((f) => `${f.ad}${f.onerilen ? ` (${k.onerilen})` : ""}: ${f.tutar} · ${f.alt}\n${f.href}`),
      "",
      k.altSatir,
      "",
      `${k.dugme}: ${lisansLinki(dil, "yillik")}`,
      "",
      "--",
      altMetin(dil),
    ].join("\n");
    return { subject: k.konu, html: sayfa({ dil, konu: k.konu, onizleme: k.onizleme, govde, alt: altBilgi(dil) }), text };
  }

  // deneme_bitti
  const k = en
    ? {
        konu: "Your Fixnote trial has ended, your records are still there",
        onizleme: "Get a licence and everything opens where you left off.",
        baslik: "Your trial has ended, your records are safe",
        metin: [
          "You can keep viewing your reports and customers. New reports and editing open with a licence.",
          "Already bought a licence? Just tap “Check my licence” in the app.",
        ],
        dugme: "Get a licence",
        tum: "All licences",
      }
    : {
        konu: "Fixnote denemen bitti, kayıtların duruyor",
        onizleme: "Lisans alınca her şey kaldığı yerden açılır.",
        baslik: "Denemen bitti, kayıtların güvende",
        metin: [
          "Raporlarını ve müşterilerini görmeye devam edebilirsin. Yeni rapor ve düzenleme lisansla açılır.",
          "Lisansını aldıysan uygulamada “Lisansımı kontrol et”e basman yeterli.",
        ],
        dugme: "Lisans al",
        tum: "Tüm lisanslar",
      };
  const govde =
    baslik(k.baslik) +
    k.metin.map((m) => p(esc(m))).join("") +
    dugme(k.dugme, lisansLinki(dil, "yillik")) +
    kucukLink(k.tum, lisansLinki(dil));
  const text = [
    k.baslik,
    "",
    ...k.metin,
    "",
    `${k.dugme}: ${lisansLinki(dil, "yillik")}`,
    `${k.tum}: ${lisansLinki(dil)}`,
    "",
    "--",
    altMetin(dil),
  ].join("\n");
  return { subject: k.konu, html: sayfa({ dil, konu: k.konu, onizleme: k.onizleme, govde, alt: altBilgi(dil) }), text };
}

// Supabase'in "Reset password" şablonu (Authentication > Email Templates). Tek şablon, Türkçe üstte, İngilizce altta.
// {{ .Token }} Supabase'in 6 haneli kodudur; Supabase panele yapıştırılan bu HTML'i kendisi doldurur.
// Dosya hâli: supabase/eposta-sablonlari/sifre-kodu.html (../fixnote-kontrol/gorev-82/sablon-onizle.mjs üretir).
export function sifreKodu(): { subject: string; html: string } {
  const KOD = "{{ .Token }}";
  const kodKutusu = `
<table role="presentation" cellpadding="0" cellspacing="0" border="0" style="margin:8px 0 20px;border-collapse:separate;">
  <tr>
    <td align="center" bgcolor="${RENK.zemin}" style="background:${RENK.zemin};border:2px solid ${RENK.vurgu};border-radius:12px;padding:16px 18px 16px 26px;font-family:${FONT};font-size:32px;line-height:1.1;font-weight:800;letter-spacing:8px;color:${RENK.yazi};">${KOD}</td>
  </tr>
</table>`;
  const ayrac = `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="margin:8px 0 24px;"><tr><td style="border-top:1px solid ${RENK.kenar};font-size:0;line-height:0;height:1px;">&nbsp;</td></tr></table>`;
  const kucuk = (m: string) => p(esc(m), `font-size:14px;color:${RENK.ikincil};`);
  const govde =
    baslik("Şifre sıfırlama kodun") +
    p(esc("Fixnote şifreni yenilemek için bu 6 haneli kodu uygulamadaki kod alanına yaz:")) +
    kodKutusu +
    kucuk("Kod 1 saat geçerli. Bu isteği sen yapmadıysan bu e-postayı yok sayabilirsin; şifren değişmez.") +
    ayrac +
    `<h2 style="margin:0 0 12px;font-family:${FONT};font-size:20px;line-height:1.3;font-weight:800;color:${RENK.yazi};">Your password reset code</h2>` +
    p(esc("To reset your Fixnote password, enter the 6-digit code above in the code field in the app.")) +
    kucuk("The code is valid for 1 hour. If you didn't ask for this, you can ignore this email; your password won't change.");
  const subject = "Fixnote şifre sıfırlama kodun / Your Fixnote password reset code";
  return {
    subject,
    html: sayfa({ dil: "tr", konu: subject, onizleme: `Kodun / Your code: ${KOD}`, govde, alt: altBilgi("iki") }),
  };
}
