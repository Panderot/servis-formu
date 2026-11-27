"use client";
import { useEffect, useState } from "react";
import Link from "next/link";
import Ikon, { Isaret } from "../components/Ikon";
import { DilDugmesi } from "../components/Dil";
import { aktifDil, useDil } from "../lib/dil";
import { DENEME_GUN, guvenliSonra, hataMetni, hatirlaAyarla, hatirlaniyor, hesapAyarli, supabase } from "../components/supabase";
import { LISANS_WHATSAPP } from "../lib/paket";

// unuttum > kod > yeniSifre > degisti: password reset with the 6-digit code from the e-mail (task 82).
// yenile: the older reset link (?yenile=1), kept for links that are still out there.
type Mod = "giris" | "kayit" | "unuttum" | "kod" | "yeniSifre" | "degisti" | "yenile" | "gonderildi";

const DEGERLER = {
  tr: ["Formu telefonda doldur, müşteriye ekranda imzalat", "Firma başlıklı A4 rapor anında hazır", "PDF'i WhatsApp'tan müşteriye gönder"],
  en: ["Fill in the form on your phone, get it signed on screen", "A branded A4 report, ready instantly", "Send the PDF to your customer on WhatsApp"],
};
// texts set from event handlers use the language at that moment
const cAn = (tr: string, en: string) => (aktifDil() === "en" ? en : tr);
const BEKLEME = 60; // seconds before "Resend code"
const saniyeSonra = (m: string) => /after (\d+) seconds?/i.exec(m)?.[1];

// Errors of the code flow (send, verify). Supabase answers an unknown address like a known one, so nothing here tells
// whether an account exists.
function kodHata(err: unknown): string {
  const e = (err ?? {}) as { code?: string; status?: number; message?: string };
  const m = String(e.message ?? err ?? "");
  const sn = saniyeSonra(m);
  if (sn || e.status === 429 || e.code === "over_email_send_rate_limit" || e.code === "over_request_rate_limit")
    return sn
      ? cAn(`Çok fazla deneme. ${sn} saniye sonra tekrar dene.`, `Too many attempts. Try again in ${sn} seconds.`)
      : cAn("Çok fazla deneme. Birkaç dakika sonra tekrar dene.", "Too many attempts. Try again in a few minutes.");
  if (e.code === "otp_expired" || e.code === "otp_disabled" || (/expired|invalid/i.test(m) && /token|otp|code/i.test(m)))
    return cAn("Kod yanlış ya da süresi dolmuş. Kodu kontrol et ya da yeni kod iste.", "The code is wrong or has expired. Check it or request a new one.");
  if (/error sending|smtp|sending.*email|email.*send/i.test(m) || e.status === 500)
    return cAn("E-posta gönderilemedi. Biraz sonra tekrar dene ya da WhatsApp'tan yaz.", "The email couldn't be sent. Try again shortly or message us on WhatsApp.");
  return hataMetni(m);
}


export default function GirisFormu() {
  const dil = useDil();
  const c = (tr: string, en: string) => (dil === "en" ? en : tr);
  const [mod, setMod] = useState<Mod>("giris");
  const [eposta, setEposta] = useState("");
  const [sifre, setSifre] = useState("");
  const [goster, setGoster] = useState(false);
  const [hatirla, setHatirla] = useState(true); // "Beni hatırla", read from this browser on load
  const [hata, setHata] = useState("");
  const [bekle, setBekle] = useState(false);
  const [gonderilen, setGonderilen] = useState<"kayit" | "sifre">("kayit");
  const [sonra, setSonra] = useState("/app");
  const [silindi, setSilindi] = useState(false); // came here after Settings > Delete my account
  const [kod, setKod] = useState("");
  const [sifre2, setSifre2] = useState("");
  const [sayac, setSayac] = useState(0); // seconds until the code can be sent again
  const [bilgi, setBilgi] = useState("");
  const [panoVar, setPanoVar] = useState(false); // the browser can read the clipboard ("Paste" button)

  useEffect(() => {
    if (sayac <= 0) return;
    const t = setTimeout(() => setSayac((x) => x - 1), 1000);
    return () => clearTimeout(t);
  }, [sayac]);
  useEffect(() => {
    setPanoVar(typeof navigator !== "undefined" && typeof navigator.clipboard?.readText === "function");
  }, []);

  // Read ?sonra= and ?yenile=1 on the client; an existing session goes straight to the app.
  useEffect(() => {
    setHatirla(hatirlaniyor());
    const q = new URLSearchParams(window.location.search);
    const hedef = guvenliSonra(q.get("sonra"));
    setSonra(hedef);
    if (q.get("silindi") === "1") {
      setSilindi(true);
      window.history.replaceState(null, "", window.location.pathname);
    }
    const yenile = q.get("yenile") === "1";
    if (yenile) setMod("yenile");
    else if (q.get("kayit") === "1") setMod("kayit"); // trial buttons open the sign-up tab
    const sb = supabase();
    if (!sb) return;
    if (yenile) {
      // The reset link brings a one-time session in the URL hash. No session means the link is
      // invalid, already used or expired: switch to "request a new link". Tokens leave the address bar.
      sb.auth.getSession().then(({ data }) => {
        if (window.location.hash) window.history.replaceState(null, "", window.location.pathname + window.location.search);
        if (!data.session) {
          setMod("unuttum");
          setHata(cAn("Bu sıfırlama bağlantısı geçersiz ya da süresi dolmuş. E-posta adresini yaz, yeni bağlantı gönderelim.", "This reset link is invalid or has expired. Enter your email address and we'll send a new one."));
        }
      });
      return;
    }
    sb.auth.getSession().then(({ data }) => {
      if (data.session) window.location.replace(hedef);
    });
  }, []);

  const degistir = (m: Mod) => {
    setMod(m);
    setHata("");
    setBilgi("");
    setSifre("");
    setSifre2("");
  };

  // "Şifremi unuttum" (task 82): Supabase e-mails a 6-digit code (Reset Password template,
  // supabase/eposta-sablonlari/sifre-kodu.html). WhatsApp stays as a small fallback link: the owner can still give a
  // temporary password (../fixnote-kontrol/sifre-ver.cjs).
  async function kodGonder(tekrar: boolean) {
    const sb = supabase();
    const ep = eposta.trim();
    if (!sb || bekle || !ep) return;
    setHata("");
    setBilgi("");
    setBekle(true);
    try {
      const { error } = await sb.auth.resetPasswordForEmail(ep);
      if (error) throw error;
      setKod("");
      setSayac(BEKLEME);
      setMod("kod");
      if (tekrar) setBilgi(cAn("Yeni kod gönderildi.", "A new code has been sent."));
    } catch (err) {
      const sn = saniyeSonra(String((err as { message?: string })?.message ?? ""));
      if (sn) setSayac(Number(sn));
      setHata(kodHata(err));
    } finally {
      setBekle(false);
    }
  }

  async function kodDogrula(deger: string) {
    const sb = supabase();
    if (!sb || bekle) return;
    if (!/^\d{6}$/.test(deger)) {
      setHata(cAn("E-postadaki 6 haneli kodu yaz.", "Enter the 6-digit code from the email."));
      return;
    }
    setHata("");
    setBilgi("");
    setBekle(true);
    try {
      hatirlaAyarla(hatirla);
      const { data, error } = await sb.auth.verifyOtp({ email: eposta.trim(), token: deger, type: "recovery" });
      if (error) throw error;
      if (!data.session) throw new Error("token expired");
      setSifre("");
      setSifre2("");
      setMod("yeniSifre");
    } catch (err) {
      setHata(kodHata(err));
    } finally {
      setBekle(false);
    }
  }

  const kodYaz = (ham: string) => {
    const d = ham.replace(/\D/g, "").slice(0, 6);
    setKod(d);
    setHata("");
    if (d.length === 6 && kod.length !== 6) kodDogrula(d);
  };
  async function yapistir() {
    try {
      kodYaz(await navigator.clipboard.readText());
    } catch {
      setHata(cAn("Pano okunamadı; kodu elle yaz.", "Couldn't read the clipboard; type the code."));
    }
  }

  const unuttumLink = `https://wa.me/${LISANS_WHATSAPP}?text=${encodeURIComponent(c(`Merhaba, Fixnote şifremi unuttum. Hesabım: ${eposta.trim()}`, `Hello, I forgot my Fixnote password. My account: ${eposta.trim()}`))}`;

  async function gonder(e: React.FormEvent) {
    e.preventDefault();
    if (mod === "unuttum") return kodGonder(false);
    if (mod === "kod") return kodDogrula(kod);
    const sb = supabase();
    if (!sb || bekle) return;
    setHata("");
    if ((mod === "kayit" || mod === "yenile" || mod === "yeniSifre") && sifre.length < 8) {
      setHata(cAn("Şifre en az 8 karakter olmalı.", "The password must be at least 8 characters."));
      return;
    }
    if (mod === "yeniSifre" && sifre !== sifre2) {
      setHata(cAn("İki şifre aynı değil.", "The two passwords don't match."));
      return;
    }
    setBekle(true);
    if (mod === "giris" || mod === "kayit") hatirlaAyarla(hatirla);
    try {
      if (mod === "giris") {
        const { error } = await sb.auth.signInWithPassword({ email: eposta.trim(), password: sifre });
        if (error) throw error;
        window.location.replace(sonra);
        return;
      }
      if (mod === "kayit") {
        // dil: the interface language at sign-up; the automatic e-mails (task 82) are sent in it.
        const { data, error } = await sb.auth.signUp({ email: eposta.trim(), password: sifre, options: { emailRedirectTo: window.location.origin + sonra, data: { dil: aktifDil() } } });
        if (error) throw error;
        // With e-mail confirmation on, an existing address comes back as a user without identities.
        if (data.user && data.user.identities && data.user.identities.length === 0) {
          setHata(cAn("Bu e-posta ile zaten bir hesap var. Giriş yapmayı dene.", "There is already an account with this email. Try signing in."));
          return;
        }
        if (data.session) {
          window.location.replace(sonra);
          return;
        }
        setGonderilen("kayit");
        setMod("gonderildi");
        return;
      }
      if (mod === "yeniSifre") {
        // the session comes from verifyOtp; it stays open after the change
        const { error } = await sb.auth.updateUser({ password: sifre });
        if (error) throw error;
        setSifre("");
        setSifre2("");
        setMod("degisti");
        return;
      }
      if (mod === "yenile") {
        const { data } = await sb.auth.getSession();
        if (!data.session) {
          setHata(cAn("Sıfırlama bağlantısının süresi dolmuş. Yeni bir bağlantı iste.", "The reset link has expired. Request a new one."));
          return;
        }
        const { error } = await sb.auth.updateUser({ password: sifre });
        if (error) throw error;
        window.location.replace(sonra);
      }
    } catch (err) {
      setHata(hataMetni(err instanceof Error ? err.message : String(err)));
    } finally {
      setBekle(false);
    }
  }

  const kapali = !hesapAyarli || bekle;
  const baslik = { giris: c("Tekrar hoş geldin", "Welcome back"), kayit: c(`${DENEME_GUN} gün ücretsiz dene`, `Try free for ${DENEME_GUN} days`), unuttum: c("Şifreni sıfırla", "Reset your password"), kod: c("Kodu yaz", "Enter the code"), yeniSifre: c("Yeni şifre belirle", "Set a new password"), degisti: c("Şifren değişti", "Your password has been changed"), yenile: c("Yeni şifre belirle", "Set a new password"), gonderildi: c("E-postanı kontrol et", "Check your email") }[mod];
  const aciklama = {
    giris: c("Fixnote hesabına giriş yap.", "Sign in to your Fixnote account."),
    kayit: c("Hesabını oluştur, deneme hemen başlasın. Kart istenmez.", "Create your account and the trial starts right away. No card needed."),
    unuttum: c("Hesabının e-postasını yaz, sana 6 haneli bir kod gönderelim.", "Enter your account email and we'll send you a 6-digit code."),
    kod: c("Bu e-postaya ait bir hesap varsa 6 haneli kod gönderdik. Gelen kutunu ve spam klasörünü kontrol et.", "If there is an account for this email, we've sent a 6-digit code. Check your inbox and your spam folder."),
    yeniSifre: c("Hesabın için yeni bir şifre yaz. En az 8 karakter.", "Enter a new password for your account. At least 8 characters."),
    degisti: c("Oturumun açık; kaldığın yerden devam edebilirsin.", "You're signed in; carry on where you left off."),
    yenile: c("Hesabın için yeni bir şifre yaz.", "Enter a new password for your account."),
    gonderildi: gonderilen === "kayit"
      ? c(`${eposta.trim()} adresine doğrulama bağlantısı gönderdik. Bağlantıya tıklayınca hesabın açılır ve ${DENEME_GUN} günlük deneme başlar.`, `We sent a confirmation link to ${eposta.trim()}. Click it to open your account and start your ${DENEME_GUN}-day trial.`)
      : c(`${eposta.trim()} adresine kayıtlı bir hesap varsa, şifre sıfırlama bağlantısı birkaç dakika içinde gelir. Gelen kutunda göremezsen spam klasörüne de bak.`, `If there is an account for ${eposta.trim()}, a password reset link will arrive within a few minutes. If you can't see it in your inbox, check your spam folder.`),
  }[mod];
  const dugme = { giris: c("Giriş yap", "Sign in"), kayit: c("Hesap oluştur", "Create account"), unuttum: c("Kod gönder", "Send code"), kod: c("Kodu doğrula", "Verify code"), yeniSifre: c("Şifreyi kaydet", "Save password"), degisti: "", yenile: c("Şifreyi kaydet", "Save password"), gonderildi: "" }[mod];

  return (
    <main className="gr-sayfa">
      <aside className="gr-marka">
        <Link href="/" className="gr-logo gr-logo-buyuk" style={{ alignSelf: "flex-start" }}><Isaret boy={28} />Fixnote</Link>
        <div className="gr-marka-orta">
          <h2 className="gr-manset">{c("Rapor kapıda biter,", "Report done at the door,")}<br /><span style={{ color: "#7cc4d6" }}>{c("akşamın sana kalır.", "your evening stays yours.")}</span></h2>
          <ul className="gr-degerler">
            {DEGERLER[dil].map((d) => (
              <li key={d}>
                <span className="gr-tik" aria-hidden="true"><Ikon ad="tik" boy={14} kalinlik={3} /></span>{d}
              </li>
            ))}
          </ul>
        </div>
        <div className="gr-meta">{c(`${DENEME_GUN} gün ücretsiz · Kart istemez · Kayıtların hesabında, her telefondan`, `${DENEME_GUN} days free · No card needed · Your records in your account, on any phone`)}</div>
      </aside>

      <section className="gr-form-alan">
        <div className="gr-ust">
          <Link href="/" className="gr-logo"><Isaret boy={26} />Fixnote</Link>
          <span style={{ display: "flex", alignItems: "center", gap: 8 }}>
            <DilDugmesi />
          </span>
        </div>

        <div className="gr-merkez">
          <div className="gr-kart">
            {!hesapAyarli && (
              <div role="status" className="gr-not">{c("Giriş henüz yapılandırılmadı. Supabase adresi ve anahtarı eklenince bu sayfa çalışır.", "Sign-in isn't configured yet. This page works once the Supabase address and key are added.")}</div>
            )}

            {silindi && (
              <div role="status" className="gr-not" data-hesap-silindi style={{ background: "var(--ok-soft)", color: "var(--ok)" }}>{c("Hesabın ve kayıtların silindi.", "Your account and records have been deleted.")}</div>
            )}

            {(mod === "giris" || mod === "kayit") && (
              <div role="tablist" aria-label={c("Giriş türü", "Sign-in type")} className="gr-sekmeler">
                <span className="gr-gosterge" data-sag={mod === "kayit"} aria-hidden="true" />
                {([["giris", c("Giriş yap", "Sign in")], ["kayit", c(`${DENEME_GUN} gün ücretsiz dene`, `Try free for ${DENEME_GUN} days`)]] as const).map(([m, t]) => (
                  <button key={m} type="button" role="tab" aria-selected={mod === m} onClick={() => degistir(m)} className="gr-sekme">{t}</button>
                ))}
              </div>
            )}

            {mod === "gonderildi" && (
              <span className="gr-ikon" aria-hidden="true"><Ikon ad="mesaj" boy={24} /></span>
            )}
            {mod === "degisti" && (
              <span className="gr-ikon" aria-hidden="true"><Ikon ad="tik" boy={24} kalinlik={2.6} /></span>
            )}
            <h1 className="gr-baslik">{baslik}</h1>
            <p className="gr-aciklama">{aciklama}</p>

            {mod === "gonderildi" ? (
              <>
                <button type="button" className="btn btn-ghost gr-dugme gr-google" onClick={() => degistir("giris")}>{c("Girişe dön", "Back to sign in")}</button>
              </>
            ) : mod === "degisti" ? (
              <button type="button" data-sifre-degisti className="btn gr-dugme" onClick={() => window.location.replace(sonra)}>{c("Uygulamaya geç", "Go to the app")}</button>
            ) : (
              <>
                <form onSubmit={gonder} className="gr-form gr-form-tek">
                  {(mod === "giris" || mod === "kayit" || mod === "unuttum") && (
                    <div>
                      <label className="gr-lbl" htmlFor="g-eposta">{c("E-posta", "Email")}</label>
                      <input id="g-eposta" className="field gr-girdi" type="email" autoComplete="email" required value={eposta} onChange={(e) => setEposta(e.target.value)} placeholder={c("ornek@firma.com", "you@company.com")} />
                    </div>
                  )}
                  {mod === "kod" && (
                    <div>
                      <div className="gr-lbl-satir">
                        <label className="gr-lbl" htmlFor="g-kod">{c("6 haneli kod", "6-digit code")}</label>
                        {panoVar && <button type="button" data-kod-yapistir onClick={yapistir} className="gr-baglanti">{c("Yapıştır", "Paste")}</button>}
                      </div>
                      <input id="g-kod" data-kod className="field gr-girdi gr-kod" type="text" inputMode="numeric" autoComplete="one-time-code" pattern="[0-9]*" required value={kod} onChange={(e) => kodYaz(e.target.value)} placeholder="000000" aria-describedby="g-kod-not" />
                      <div id="g-kod-not" className="gr-kod-not">{eposta.trim()}</div>
                    </div>
                  )}
                  {(mod === "giris" || mod === "kayit" || mod === "yenile" || mod === "yeniSifre") && (
                    <div>
                      <div className="gr-lbl-satir">
                        <label className="gr-lbl" htmlFor="g-sifre">{mod === "yenile" || mod === "yeniSifre" ? c("Yeni şifre", "New password") : c("Şifre", "Password")}</label>
                        {mod === "giris" && <button type="button" onClick={() => degistir("unuttum")} className="gr-baglanti">{c("Şifremi unuttum", "Forgot password?")}</button>}
                      </div>
                      <div className="gr-sifre-kutu">
                        <input id="g-sifre" className="field gr-girdi" type={goster ? "text" : "password"} autoComplete={mod === "giris" ? "current-password" : "new-password"} required minLength={mod === "giris" ? undefined : 8} value={sifre} onChange={(e) => setSifre(e.target.value)} placeholder={mod === "giris" ? c("Şifren", "Your password") : c("En az 8 karakter", "At least 8 characters")} />
                        <button type="button" onClick={() => setGoster(!goster)} aria-label={goster ? c("Şifreyi gizle", "Hide password") : c("Şifreyi göster", "Show password")} className="gr-goster">{goster ? c("Gizle", "Hide") : c("Göster", "Show")}</button>
                      </div>
                    </div>
                  )}
                  {mod === "yeniSifre" && (
                    // for password managers: which account the new password belongs to
                    <input type="email" name="username" autoComplete="username" value={eposta.trim()} readOnly hidden />
                  )}
                  {mod === "yeniSifre" && (
                    <div>
                      <label className="gr-lbl" htmlFor="g-sifre2">{c("Yeni şifre (tekrar)", "New password (again)")}</label>
                      <input id="g-sifre2" className="field gr-girdi" type={goster ? "text" : "password"} autoComplete="new-password" required minLength={8} value={sifre2} onChange={(e) => setSifre2(e.target.value)} placeholder={c("Aynı şifreyi tekrar yaz", "Type the same password again")} />
                    </div>
                  )}
                  {(mod === "giris" || mod === "kayit") && (
                    <label className="gr-hatirla">
                      <input type="checkbox" checked={hatirla} onChange={(e) => setHatirla(e.target.checked)} />
                      {c("Beni hatırla", "Remember me")}
                    </label>
                  )}
                  {hata && <div role="alert" className="gr-hata">{hata}</div>}
                  {bilgi && !hata && <div role="status" className="gr-bilgi">{bilgi}</div>}
                  <button type="submit" className="btn gr-dugme" disabled={kapali}>{bekle ? c("Bekle...", "Please wait...") : dugme}</button>
                </form>
                {mod === "kod" && (
                  <div className="gr-kod-alt">
                    <button type="button" data-kod-tekrar onClick={() => kodGonder(true)} disabled={sayac > 0 || bekle} className="gr-baglanti">
                      {sayac > 0 ? c(`Kodu tekrar gönder (${sayac} sn)`, `Resend code (${sayac}s)`) : c("Kodu tekrar gönder", "Resend code")}
                    </button>
                    <button type="button" onClick={() => degistir("unuttum")} className="gr-baglanti">{c("E-postayı değiştir", "Change email")}</button>
                  </div>
                )}
                {(mod === "unuttum" || mod === "kod") && (
                  // fallback: the owner gives a temporary password on WhatsApp (task 78)
                  <p className="gr-kayit-not">{c("E-posta gelmedi mi?", "No email?")} <a data-unuttum-wa href={unuttumLink} target="_blank" rel="noopener noreferrer" className="gr-yasal">{c("WhatsApp'tan yaz", "Message us on WhatsApp")}</a></p>
                )}
                {mod === "kayit" && <p className="gr-kayit-not">{dil === "en" ? (
                  <>Creating an account starts your free {DENEME_GUN}-day trial. Your service records are stored in your account, so you see them on any phone. By creating an account you accept the <a href="/kosullar" target="_blank" rel="noopener" className="gr-yasal">Terms of use</a>. Your personal data is processed as described in the <a href="/gizlilik" target="_blank" rel="noopener" className="gr-yasal">Privacy policy</a>.</>
                ) : (
                  <>Hesap oluşturunca {DENEME_GUN} günlük ücretsiz deneme başlar. Servis kayıtların hesabında saklanır; her telefondan görürsün. Hesap oluşturarak <a href="/kosullar" target="_blank" rel="noopener" className="gr-yasal">Kullanım koşulları</a>nı kabul edersin. Kişisel verilerin <a href="/gizlilik" target="_blank" rel="noopener" className="gr-yasal">Gizlilik politikası</a>nda anlatıldığı şekilde işlenir.</>
                )}</p>}
                {(mod === "unuttum" || mod === "kod" || mod === "yenile") && (
                  <button type="button" onClick={() => degistir("giris")} className="gr-baglanti gr-geri">{c("Girişe dön", "Back to sign in")}</button>
                )}
              </>
            )}
          </div>
        </div>
      </section>
    </main>
  );
}
