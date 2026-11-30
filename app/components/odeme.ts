import type { Dil } from "../lib/dil";
import type { Donem, Plan } from "../lib/paket";
import { supabase } from "./supabase";

// Browser side of online payment: asks our API for a Stripe page and goes there.
// Returns an error code if it could not ("oturum", "baglanti", "sunucu", ...).
async function git(yol: string, govde: object): Promise<string> {
  const sb = supabase();
  const token = sb ? (await sb.auth.getSession()).data.session?.access_token : undefined;
  if (!token) return "oturum";
  try {
    const r = await fetch(yol, { method: "POST", headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` }, body: JSON.stringify(govde) });
    const j = (await r.json().catch(() => ({}))) as { url?: string; hata?: string };
    if (r.ok && j.url) {
      window.location.assign(j.url);
      return "";
    }
    return j.hata || "sunucu";
  } catch {
    return "baglanti";
  }
}

// "Check my licence": reads the licence row again (after a purchase the owner writes it by hand).
// uid: the owner's user id (= the firm account). Used by the licence page and the licence panel.
export type LisansSonuc = { tur: "aktif"; bitis: Date; donem: string | null } | { tur: "yok" } | { tur: "hata" };
export async function lisansOku(uid: string): Promise<LisansSonuc> {
  const sb = supabase();
  if (!sb) return { tur: "hata" };
  const { data, error } = await sb.from("abonelikler").select("bitis, donem").eq("user_id", uid).retry(false).maybeSingle();
  if (error) return { tur: "hata" };
  const s = data as { bitis?: string; donem?: string | null } | null;
  const bitis = s?.bitis ? new Date(s.bitis) : null;
  return bitis && bitis.getTime() > Date.now() ? { tur: "aktif", bitis, donem: s?.donem ?? null } : { tur: "yok" };
}

// isletme: the user ticked "I use Fixnote for my business" (the API refuses without it and records it in Stripe).
export const odemeBaslat = (plan: Plan, donem: Donem, dil: Dil) => git("/api/odeme", { plan, donem, dil, isletme: true });
export const aboneligiYonet = (dil: Dil) => git("/api/odeme/portal", { dil });

export function odemeHataMetni(kod: string, dil: Dil): string {
  const c = (tr: string, en: string) => (dil === "en" ? en : tr);
  if (kod === "isletme") return c("Devam etmek için Fixnote'u işin için kullandığını onayla.", "To continue, confirm that you use Fixnote for your business.");
  if (kod === "oturum") return c("Oturumun kapanmış. Tekrar giriş yapıp dene.", "Your session has ended. Sign in again and retry.");
  if (kod === "baglanti") return c("Bağlantı kurulamadı. İnternetini kontrol edip tekrar dene.", "Couldn't connect. Check your internet connection and try again.");
  if (kod === "mesgul") return c("Ödeme sayfası başka bir sekmede hazırlanıyor. Birkaç saniye sonra tekrar dene.", "A payment page is being prepared in another tab. Try again in a few seconds.");
  if (kod === "kapali") return c("Online ödeme şu an kapalı. Abonelik için bize e-posta ile yaz.", "Online payment is off right now. Email us to subscribe.");
  return c("Ödeme sayfası açılamadı. Biraz sonra tekrar dene.", "The payment page couldn't be opened. Try again shortly.");
}
