// Automatische Händlerbewertung: Impressum, Kontakt, Versand-/Widerrufsseiten, Domainalter (RDAP), Zahlungsarten.
import { politeFetch } from './http';
import { analyzeImprintText, CURATED_MERCHANTS, detectPayments, MARKETPLACES, registrableDomain, type TrustSignals } from '../shared/trust';
import { cleanText } from '../shared/extract';
import { countryFromDomain } from '../shared/totals';

export interface MerchantProfile {
  domain: string;
  name: string | null;
  country: string | null;
  signals: TrustSignals;
}

const COUNTRY_WORDS: [RegExp, string][] = [
  [/\b(deutschland|germany|allemagne)\b/i, 'DE'], [/\b(österreich|austria)\b/i, 'AT'], [/\b(schweiz|switzerland|suisse)\b/i, 'CH'],
  [/\b(italien|italy|italia)\b/i, 'IT'], [/\b(frankreich|france)\b/i, 'FR'], [/\b(niederlande|netherlands|nederland)\b/i, 'NL'],
  [/\b(spanien|spain|españa)\b/i, 'ES'], [/\b(belgien|belgium|belgique)\b/i, 'BE'], [/\b(irland|ireland)\b/i, 'IE'],
  [/\b(dänemark|denmark|danmark)\b/i, 'DK'], [/\b(schweden|sweden|sverige)\b/i, 'SE'], [/\b(polen|poland|polska)\b/i, 'PL'],
  [/\b(united kingdom|england|großbritannien|vereinigtes königreich)\b/i, 'GB'], [/\b(united states|usa|vereinigte staaten)\b/i, 'US'],
  [/\b(kanada|canada)\b/i, 'CA'], [/\b(japan)\b/i, 'JP'], [/\b(china|hong kong)\b/i, 'CN'], [/\b(luxemburg|luxembourg)\b/i, 'LU'], [/\b(portugal)\b/i, 'PT'],
];

function htmlToText(html: string): string {
  return cleanText(html.replace(/<script[\s\S]*?<\/script>/gi, ' ').replace(/<style[\s\S]*?<\/style>/gi, ' '), 200000) ?? '';
}

function findLinks(html: string, base: string, re: RegExp): string[] {
  const out: string[] = [];
  for (const m of html.matchAll(/<a\b[^>]*href\s*=\s*(["'])(.*?)\1[^>]*>([\s\S]*?)<\/a>/gi)) {
    const href = m[2];
    const label = (m[3] ?? '').replace(/<[^>]+>/g, ' ');
    if (re.test(href) || re.test(label)) {
      try {
        const u = new URL(href, base);
        if (registrableDomain(u.hostname) === registrableDomain(new URL(base).hostname)) out.push(u.toString());
      } catch { /* ignorieren */ }
    }
    if (out.length >= 3) break;
  }
  return [...new Set(out)];
}

export async function domainAgeDays(domain: string): Promise<number | null> {
  try {
    const ctrl = new AbortController();
    const t = setTimeout(() => ctrl.abort(), 15000);
    const res = await fetch(`https://rdap.org/domain/${encodeURIComponent(domain)}`, { signal: ctrl.signal, headers: { Accept: 'application/rdap+json' } }).finally(() => clearTimeout(t));
    if (!res.ok) return null;
    const data = await res.json() as { events?: { eventAction: string; eventDate: string }[] };
    const reg = data.events?.find((e) => e.eventAction === 'registration');
    if (!reg) return null; // z. B. DENIC (.de) veröffentlicht kein Registrierungsdatum
    const days = Math.floor((Date.now() - new Date(reg.eventDate).getTime()) / 86400000);
    return Number.isFinite(days) && days >= 0 ? days : null;
  } catch { return null; }
}

export async function profileMerchant(host: string): Promise<MerchantProfile> {
  const domain = registrableDomain(host);
  const origin = `https://${host}`;
  const signals: TrustSignals = {
    domain, imprint_found: false, company_id_found: false, company_name: null, address_found: false,
    email_found: false, phone_found: false, shipping_page_found: false, returns_page_found: false,
    domain_age_days: null, payment_methods: [], only_prepayment: false, price_anomaly: false,
    marketplace_third_party: false, marketplace_seller_name: null, counterfeit_hints: false,
    authorized_dealer: null, https: true, incomplete: false,
  };
  let name: string | null = CURATED_MERCHANTS[domain]?.name ?? null;
  let country: string | null = CURATED_MERCHANTS[domain]?.country ?? null;

  const home = await politeFetch(origin + '/', { chrome: 'nur_bei_fehler' });
  let homeHtml = '';
  if (home.ok) {
    homeHtml = home.body;
    signals.https = home.url.startsWith('https:');
    const site = /<meta[^>]+property=["']og:site_name["'][^>]*content=["']([^"']+)/i.exec(homeHtml)?.[1];
    name = name ?? cleanText(site, 80);
  } else {
    signals.incomplete = true;
  }
  const homeText = home.ok ? htmlToText(homeHtml) : '';

  // Impressum
  let imprintLinks = home.ok ? findLinks(homeHtml, home.url, /impressum|imprint|legal[- ]?notice|mentions[- ]l[eé]gales|note[- ]legali|company[- ]info|about-us\/legal|corporate-info/i) : [];
  if (imprintLinks.length === 0) imprintLinks = [`${origin}/impressum`, `${origin}/imprint`];
  let imprintText = '';
  for (const l of imprintLinks.slice(0, 2)) {
    const r = await politeFetch(l, { chrome: 'nur_bei_fehler' });
    if (r.ok) { imprintText = htmlToText(r.body); signals.imprint_found = /impressum|imprint|legal notice|angaben gem|anbieterkennzeichnung|mentions l|company|unternehmen/i.test(imprintText); if (signals.imprint_found) break; }
  }
  const combined = `${imprintText} ${homeText.slice(-20000)}`;
  const a = analyzeImprintText(imprintText || homeText.slice(-20000));
  Object.assign(signals, { company_id_found: a.company_id_found, address_found: a.address_found, email_found: a.email_found, phone_found: a.phone_found, company_name: a.company_name });
  name = name ?? a.company_name;
  if (!country && imprintText) {
    let bestPos = Infinity;
    for (const [re, cc] of COUNTRY_WORDS) { const m = re.exec(imprintText); if (m && m.index < bestPos) { bestPos = m.index; country = cc; } }
  }
  country = country ?? countryFromDomain(domain);

  // Versand- und Widerrufsseiten
  if (home.ok) {
    signals.shipping_page_found = findLinks(homeHtml, home.url, /versand|lieferung|shipping|delivery|livraison|spedizion/i).length > 0;
    signals.returns_page_found = findLinks(homeHtml, home.url, /widerruf|rückgabe|ruecksendung|retoure|returns?|refund|retour|reso/i).length > 0;
    const pay = detectPayments(combined);
    signals.payment_methods = pay.methods;
    signals.only_prepayment = pay.onlyPrepayment;
    signals.counterfeit_hints = /\b(replica|replika|1:1 (qualität|quality)|aaa\+? quality|mirror quality|fake (designer|bags))\b/i.test(homeText);
  }
  signals.marketplace_third_party = false; // wird pro Angebot gesetzt
  signals.domain_age_days = await domainAgeDays(domain);
  return { domain, name: name ?? domain, country, signals };
}

export function isMarketplace(domain: string): boolean {
  return MARKETPLACES.includes(registrableDomain(domain));
}
