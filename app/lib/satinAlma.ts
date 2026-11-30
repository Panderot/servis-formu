import type { LisansTuru } from "./paket";

// Licence purchase (task 89): with card payment off (IYZICO_ACIK) every "Get a licence" leads to the purchase page
// on motiqai.com (iyzico payment link; the iyzico contract's channel is motiqai.com). The page reads ?lisans=
// (empty: yearly). The account's email never goes into this URL (browser history, logs); the customer types it on
// the payment page and the owner opens the licence by hand (public.abonelikler). Nothing else writes this address.
export function satinAlmaAdresi(donem: LisansTuru, dil: "tr" | "en"): string {
  return `https://motiqai.com/${dil === "en" ? "buy" : "satin-al"}?lisans=${donem}`;
}

// Opens the purchase page in a new tab. APK/EXE (Tauri): only the inside of this function changes there
// (opener plugin, openUrl), every button keeps calling it.
export function satinAlmaSayfasiniAc(donem: LisansTuru, dil: "tr" | "en"): void {
  window.open(satinAlmaAdresi(donem, dil), "_blank", "noopener,noreferrer");
}
