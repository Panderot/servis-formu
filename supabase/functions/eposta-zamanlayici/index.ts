// eposta-zamanlayici (task 82): pg_cron calls this every 5 minutes (supabase/kurulum.sql section 8). No user JWT
// (verify_jwt = false in config.toml); the x-cron-gizli header is checked against the Vault secret through
// eposta_cron_dogrula (the value never leaves the database). Sends the welcome and trial e-mails with Brevo
// (plain fetch, no SDK).
// Secrets (names only; npx supabase secrets set): BREVO_API_KEY; EPOSTA_BASLANGIC (ISO date: only accounts opened after it
// get e-mails; missing = nothing is sent); EPOSTA_TEST_ALICI (optional: every e-mail goes to this address, subject [TEST]).
// Each e-mail is first claimed with a row in eposta_gonderimleri (primary key user_id + tur), so it is sent once even
// if two runs overlap; when Brevo refuses it the row is deleted and the next run tries again.
// Logs carry the user id, the e-mail type and an error code only: never an e-mail address, never a secret.
import { createClient, type SupabaseClient } from "npm:@supabase/supabase-js@2.117.2";
import { sablon, type Eposta, type Tur } from "./sablon.ts";

// Kept here (not imported from _shared/iyzico.ts) so the e-mails don't depend on the payment code; same logic.
// Edge Functions get SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY; projects on the new keys also get SUPABASE_SECRET_KEYS.
function yonetici(): SupabaseClient {
  let anahtar = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "";
  if (!anahtar) {
    try {
      anahtar = JSON.parse(Deno.env.get("SUPABASE_SECRET_KEYS") ?? "{}").default ?? "";
    } catch {
      anahtar = "";
    }
  }
  const url = Deno.env.get("SUPABASE_URL") ?? "";
  if (!url || !anahtar) throw new Error("eksik ortam degiskeni: SUPABASE_URL / SUPABASE_SERVICE_ROLE_KEY");
  return createClient(url, anahtar, { auth: { persistSession: false, autoRefreshToken: false } });
}
const uygulamaUrl = () => (Deno.env.get("UYGULAMA_URL") ?? "https://fixnotee.vercel.app").replace(/\/+$/, "");

const GUNLUK_SINIR = 250; // Brevo free plan: 300 a day, password codes from Supabase included
const TUR_BASINA = 50;
const SURE_SINIRI = 100_000; // ms; stop claiming new e-mails after this, the next run continues
const BREVO = "https://api.brevo.com/v3/smtp/email";
const GONDEREN = { name: "Fixnote", email: "merhaba@motiqai.com" };
const YANIT = { email: "info@motiqai.com" };

type Aday = { user_id: string; email: string; dil: string; tur: Tur };
type Sonuc = { ok: true; mesajId?: string } | { ok: false; kod: string; dur: boolean };

const json = (durum: number, govde: unknown) =>
  new Response(JSON.stringify(govde), { status: durum, headers: { "Content-Type": "application/json" } });
const log = (olay: string, ek: Record<string, unknown> = {}) => console.log(JSON.stringify({ f: "eposta-zamanlayici", olay, ...ek }));

async function gonder(anahtar: string, alici: string, konu: string, e: Eposta, tur: Tur): Promise<Sonuc> {
  try {
    const r = await fetch(BREVO, {
      method: "POST",
      headers: { "api-key": anahtar, "Content-Type": "application/json", Accept: "application/json" },
      body: JSON.stringify({
        sender: GONDEREN,
        replyTo: YANIT,
        to: [{ email: alici }],
        subject: konu,
        htmlContent: e.html,
        textContent: e.text,
        tags: [tur],
      }),
      signal: AbortSignal.timeout(15_000),
    });
    const govde = (await r.json().catch(() => ({}))) as { messageId?: unknown; code?: unknown };
    if (r.ok) return { ok: true, mesajId: typeof govde.messageId === "string" ? govde.messageId.slice(0, 200) : undefined };
    // Brevo's error "code" is a short word (invalid_parameter, unauthorized...); its "message" may contain the address, so it is not logged.
    const kod = `${r.status}${typeof govde.code === "string" ? ":" + govde.code.slice(0, 40) : ""}`;
    // Wrong key, no credits, blocked or rate limited: the other e-mails would fail too, stop this run.
    return { ok: false, kod, dur: [401, 402, 403, 429].includes(r.status) };
  } catch (err) {
    const zaman = err instanceof DOMException && (err.name === "TimeoutError" || err.name === "AbortError");
    return { ok: false, kod: zaman ? "zaman_asimi" : "ag", dur: false };
  }
}

Deno.serve(async (req) => {
  if (req.method !== "POST") return json(405, { hata: "yontem" });
  const gelen = (req.headers.get("x-cron-gizli") ?? "").slice(0, 200);
  if (gelen.length < 32) return json(401, { hata: "yetki" });

  const sb = yonetici();
  const { data: dogru, error: dHata } = await sb.rpc("eposta_cron_dogrula", { p_deger: gelen });
  if (dHata) {
    log("dogrulama_hatasi", { kod: dHata.code });
    return json(500, { hata: "dogrulama" });
  }
  if (dogru !== true) return json(401, { hata: "yetki" });

  const baslangicHam = (Deno.env.get("EPOSTA_BASLANGIC") ?? "").trim();
  if (!baslangicHam) return json(200, { durum: "kapali" });
  const baslangic = new Date(baslangicHam);
  if (Number.isNaN(baslangic.getTime())) {
    log("baslangic_gecersiz");
    return json(200, { durum: "kapali", hata: "baslangic_gecersiz" });
  }
  const anahtar = Deno.env.get("BREVO_API_KEY") ?? "";
  if (!anahtar) {
    log("brevo_anahtari_yok");
    return json(500, { hata: "brevo_anahtari_yok" });
  }
  const testAlici = (Deno.env.get("EPOSTA_TEST_ALICI") ?? "").trim();

  const { data: bugun, error: bHata } = await sb.rpc("eposta_bugun");
  if (bHata) {
    log("sayim_hatasi", { kod: bHata.code });
    return json(500, { hata: "sayim" });
  }
  const kalan = GUNLUK_SINIR - Number(bugun ?? 0);
  if (kalan <= 0) {
    log("gunluk_sinir", { bugun });
    return json(200, { durum: "gunluk_sinir", gonderilen: 0, atlanan: 0, hata: 0 });
  }

  const { data: adaylar, error: aHata } = await sb.rpc("eposta_adaylari", {
    p_baslangic: baslangic.toISOString(),
    p_limit: Math.min(TUR_BASINA, kalan),
  });
  if (aHata) {
    log("aday_hatasi", { kod: aHata.code });
    return json(500, { hata: "adaylar" });
  }

  const basla = Date.now();
  const uygulama = `${uygulamaUrl()}/app`;
  let gonderilen = 0;
  let atlanan = 0;
  let hata = 0;
  for (const a of (adaylar ?? []) as Aday[]) {
    if (Date.now() - basla > SURE_SINIRI) break;
    // 1) Claim: insert ... on conflict do nothing returning. No row back = another run has it.
    const { data: kap, error: kHata } = await sb
      .from("eposta_gonderimleri")
      .upsert({ user_id: a.user_id, tur: a.tur }, { onConflict: "user_id,tur", ignoreDuplicates: true })
      .select("user_id");
    if (kHata) {
      hata++;
      log("kapma_hatasi", { user_id: a.user_id, tur: a.tur, kod: kHata.code });
      continue;
    }
    if (!kap || kap.length === 0) {
      atlanan++;
      continue;
    }
    // 2) Send.
    const e = sablon(a.tur, a.dil === "en" ? "en" : "tr", { uygulamaUrl: uygulama });
    const s = await gonder(anahtar, testAlici || a.email, testAlici ? `[TEST] ${e.subject}` : e.subject, e, a.tur);
    // 3) Sent: keep Brevo's message id. Refused: release the claim, the next run tries again.
    if (s.ok) {
      gonderilen++;
      if (s.mesajId) {
        const { error } = await sb.from("eposta_gonderimleri").update({ mesaj_id: s.mesajId }).eq("user_id", a.user_id).eq("tur", a.tur);
        if (error) log("mesaj_id_yazilamadi", { user_id: a.user_id, tur: a.tur, kod: error.code });
      }
    } else {
      hata++;
      const { error } = await sb.from("eposta_gonderimleri").delete().eq("user_id", a.user_id).eq("tur", a.tur);
      log("gonderilemedi", { user_id: a.user_id, tur: a.tur, kod: s.kod, birakilamadi: error ? error.code : undefined });
      if (s.dur) break;
    }
  }
  log("bitti", { gonderilen, atlanan, hata, test: testAlici ? true : undefined });
  return json(200, { gonderilen, atlanan, hata });
});
