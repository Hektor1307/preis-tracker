// Seriositätsbewertung von Händlern. Die Bewertung ist eine Einschätzung, KEINE Garantie.

import type { TrustLevel, TrustResult } from './types';

export interface TrustSignals {
  domain: string;
  /** Impressum/Legal-Notice-Seite gefunden */
  imprint_found: boolean;
  /** Handelsregister-Nr., USt-IdNr. oder vergleichbare Firmenkennung gefunden */
  company_id_found: boolean;
  company_name: string | null;
  address_found: boolean;
  email_found: boolean;
  phone_found: boolean;
  shipping_page_found: boolean;
  returns_page_found: boolean;
  /** Domainalter in Tagen laut RDAP, null = unbekannt */
  domain_age_days: number | null;
  /** erkannte vertrauenswürdige Zahlungsarten (PayPal, Klarna, Kreditkarte, Rechnung ...) */
  payment_methods: string[];
  /** nur Vorkasse/Überweisung/Krypto erkannt */
  only_prepayment: boolean;
  /** Preis liegt > 45 % unter dem offiziellen Preis */
  price_anomaly: boolean;
  /** Seite ist ein Marktplatz und Verkäufer ist ein Dritter */
  marketplace_third_party: boolean;
  marketplace_seller_name: string | null;
  /** Hinweise auf Fälschungen (z. B. Begriffe „Replica“ im Shop) */
  counterfeit_hints: boolean;
  /** Händler gibt sich als autorisierter Händler aus und ist auf der Herstellerseite gelistet (manuell/kuratiert) */
  authorized_dealer: boolean | null;
  https: boolean;
  /** Fehlerhafte Abrufe – Bewertung unvollständig */
  incomplete: boolean;
}

/**
 * Kuratierte Liste großer, etablierter Händler (Startwert, keine abschließende Liste).
 * Die Suche ist NICHT auf diese Liste beschränkt – neue Händler werden automatisch bewertet.
 * Marktplätze sind bewusst nicht enthalten, weil dort der tatsächliche Verkäufer zählt.
 */
export const CURATED_MERCHANTS: Record<string, { name: string; country: string }> = {
  'zalando.de': { name: 'Zalando', country: 'DE' },
  'otto.de': { name: 'OTTO', country: 'DE' },
  'mediamarkt.de': { name: 'MediaMarkt', country: 'DE' },
  'saturn.de': { name: 'Saturn', country: 'DE' },
  'cyberport.de': { name: 'Cyberport', country: 'DE' },
  'notebooksbilliger.de': { name: 'notebooksbilliger.de', country: 'DE' },
  'alternate.de': { name: 'Alternate', country: 'DE' },
  'galaxus.de': { name: 'Galaxus', country: 'DE' },
  'conrad.de': { name: 'Conrad', country: 'DE' },
  'breuninger.com': { name: 'Breuninger', country: 'DE' },
  'galeria.de': { name: 'Galeria', country: 'DE' },
  'peek-cloppenburg.de': { name: 'Peek & Cloppenburg', country: 'DE' },
  'aboutyou.de': { name: 'ABOUT YOU', country: 'DE' },
  'mytheresa.com': { name: 'Mytheresa', country: 'DE' },
  'fashionclinic.com': { name: 'Fashion Clinic', country: 'PT' },
  'apple.com': { name: 'Apple', country: 'IE' },
  'bergfreunde.de': { name: 'Bergfreunde', country: 'DE' },
  'globetrotter.de': { name: 'Globetrotter', country: 'DE' },
  'bike24.de': { name: 'BIKE24', country: 'DE' },
  'hornbach.de': { name: 'Hornbach', country: 'DE' },
  'obi.de': { name: 'OBI', country: 'DE' },
  'bauhaus.info': { name: 'Bauhaus', country: 'DE' },
  'hagebau.de': { name: 'hagebau', country: 'DE' },
  'tchibo.de': { name: 'Tchibo', country: 'DE' },
  'thalia.de': { name: 'Thalia', country: 'DE' },
  'douglas.de': { name: 'Douglas', country: 'DE' },
  'manufactum.de': { name: 'Manufactum', country: 'DE' },
  'engelhorn.de': { name: 'engelhorn', country: 'DE' },
  'snipes.com': { name: 'SNIPES', country: 'DE' },
  'net-a-porter.com': { name: 'NET-A-PORTER', country: 'GB' },
  'mrporter.com': { name: 'MR PORTER', country: 'GB' },
  'luisaviaroma.com': { name: 'LUISAVIAROMA', country: 'IT' },
  'ssense.com': { name: 'SSENSE', country: 'CA' },
  'matchesfashion.com': { name: 'MATCHES', country: 'GB' },
  'stylebop.com': { name: 'Stylebop', country: 'DE' },
  'idealo.de': { name: 'idealo', country: 'DE' },
};

/** Marktplätze: hier zählt der tatsächliche Verkäufer, nicht die Plattform. */
export const MARKETPLACES = ['amazon.de', 'amazon.com', 'amazon.fr', 'amazon.it', 'amazon.es', 'amazon.co.uk', 'ebay.de', 'ebay.com', 'kaufland.de', 'otto.de', 'galaxus.de', 'farfetch.com', 'vestiairecollective.com', 'aliexpress.com', 'temu.com', 'wish.com', 'shein.com', 'etsy.com', 'rakuten.de', 'manomano.de', 'real.de', 'zalando.de', 'idealo.de', 'check24.de', 'kleinanzeigen.de'];

/** Plattformen, die überwiegend Privat-/Gebrauchtverkäufe vermitteln: immer ausschließen. */
export const EXCLUDED_PLATFORMS = ['kleinanzeigen.de', 'vinted.de', 'vinted.com', 'vestiairecollective.com', 'rebuy.de', 'momox.de', 'depop.com', 'poshmark.com', 'grailed.com', 'therealreal.com', 'mercari.com', 'wish.com', 'temu.com', 'aliexpress.com', 'dhgate.com'];

export function registrableDomain(host: string): string {
  const h = host.toLowerCase().replace(/^www\d?\./, '').replace(/\.$/, '');
  const parts = h.split('.');
  const twoLevelTlds = ['co.uk', 'com.au', 'co.jp', 'com.br', 'co.nz', 'com.tr', 'co.kr', 'com.cn', 'com.hk', 'com.sg', 'com.mx', 'org.uk'];
  const last2 = parts.slice(-2).join('.');
  if (twoLevelTlds.includes(last2) && parts.length >= 3) return parts.slice(-3).join('.');
  return parts.slice(-2).join('.');
}

export function levelFromScore(score: number, redFlag: boolean): TrustLevel {
  if (redFlag) return 'verdaechtig';
  if (score >= 70) return 'vertrauenswuerdig';
  if (score >= 50) return 'wahrscheinlich';
  if (score >= 30) return 'nicht_pruefbar';
  return 'verdaechtig';
}

export function scoreTrust(s: TrustSignals): TrustResult {
  const reasons: { points: number; text: string }[] = [];
  let score = 0;
  let redFlag = false;
  const add = (p: number, t: string) => { score += p; reasons.push({ points: p, text: t }); };

  const curated = CURATED_MERCHANTS[registrableDomain(s.domain)];
  if (curated && !s.marketplace_third_party) add(45, `Großer, etablierter Händler (kuratierte Startliste: ${curated.name})`);

  if (s.imprint_found) add(15, 'Impressum bzw. Unternehmensangaben gefunden');
  else add(-15, 'Kein Impressum gefunden');
  if (s.company_id_found) add(15, 'Handelsregister- oder Umsatzsteuer-Identifikationsnummer angegeben');
  if (s.address_found) add(5, 'Geschäftsadresse angegeben');
  if (s.email_found && s.phone_found) add(8, 'E-Mail und Telefon angegeben');
  else if (s.email_found || s.phone_found) add(4, 'Kontaktmöglichkeit angegeben');
  else add(-10, 'Keine Kontaktmöglichkeit gefunden');
  if (s.shipping_page_found) add(6, 'Versandbedingungen veröffentlicht');
  if (s.returns_page_found) add(6, 'Rückgabe-/Widerrufsbedingungen veröffentlicht');
  else add(-5, 'Keine Widerrufs-/Rückgabebedingungen gefunden');

  if (s.domain_age_days === null) reasons.push({ points: 0, text: 'Domainalter nicht zuverlässig ermittelbar' });
  else if (s.domain_age_days < 180) { add(-35, `Domain sehr jung (${s.domain_age_days} Tage) – typisches Fakeshop-Merkmal`); redFlag = true; }
  else if (s.domain_age_days < 365) add(-15, `Domain jünger als ein Jahr (${s.domain_age_days} Tage)`);
  else if (s.domain_age_days < 365 * 5) add(8, `Domain seit ${Math.floor(s.domain_age_days / 365)} Jahr(en) registriert`);
  else add(15, `Domain seit über ${Math.floor(s.domain_age_days / 365)} Jahren registriert`);

  if (s.payment_methods.length) add(Math.min(8, s.payment_methods.length * 3), `Zahlungsarten mit Käuferschutz: ${s.payment_methods.join(', ')}`);
  if (s.only_prepayment) { add(-25, 'Nur Vorkasse/Überweisung erkennbar – erhöhtes Risiko'); }
  if (s.price_anomaly) { add(-30, 'Preis auffällig weit unter dem offiziellen Preis'); redFlag = true; }
  if (s.counterfeit_hints) { add(-40, 'Hinweise auf Replikate/Fälschungen im Shop'); redFlag = true; }
  if (s.authorized_dealer === true) add(15, 'Als autorisierter Händler nachgewiesen');
  if (s.marketplace_third_party) add(-20, `Marktplatz-Angebot eines Drittverkäufers${s.marketplace_seller_name ? ` („${s.marketplace_seller_name}“)` : ''} – Verkäufer nicht automatisch überprüfbar`);
  if (!s.https) { add(-20, 'Keine verschlüsselte Verbindung (HTTPS)'); }
  reasons.push({ points: 0, text: 'Unabhängige Händlerbewertungen (z. B. Trusted Shops, Trustpilot) und Fakeshop-Warnlisten werden mangels kostenloser Schnittstelle nicht automatisch abgefragt – bei Bedarf selbst prüfen (z. B. Fakeshop-Finder der Verbraucherzentrale).' });
  if (s.incomplete) reasons.push({ points: 0, text: 'Einige Seiten des Händlers waren nicht abrufbar – Bewertung unvollständig' });

  score = Math.max(0, Math.min(100, score));
  let level = levelFromScore(score, redFlag);
  if (s.incomplete && level === 'vertrauenswuerdig' && !curated) level = 'wahrscheinlich';
  return { level, score, reasons, source: curated && !s.marketplace_third_party ? 'kuratiert' : 'automatisch' };
}

/** Wendet manuelle Korrektur und Sperr-/Freigabeliste an. */
export function effectiveTrust(auto: TrustResult, override: TrustLevel | null, listStatus: 'none' | 'allow' | 'block'): TrustResult {
  if (listStatus === 'block') return { ...auto, level: 'verdaechtig', source: 'liste', reasons: [{ points: 0, text: 'Auf Ihrer persönlichen Sperrliste' }, ...auto.reasons] };
  if (listStatus === 'allow') return { ...auto, level: 'vertrauenswuerdig', source: 'liste', reasons: [{ points: 0, text: 'Auf Ihrer persönlichen Freigabeliste' }, ...auto.reasons] };
  if (override) return { ...auto, level: override, source: 'manuell', reasons: [{ points: 0, text: 'Einstufung manuell von Ihnen festgelegt' }, ...auto.reasons] };
  return auto;
}

/** Erkennt aus Impressum-/Seitentext typische Merkmale (rein textbasiert). */
export function analyzeImprintText(text: string): Pick<TrustSignals, 'company_id_found' | 'address_found' | 'email_found' | 'phone_found' | 'company_name'> {
  const t = text.replace(/\s+/g, ' ');
  const company_id_found = /\b(HR[AB]\s?\d{2,7}|Handelsregister|Registergericht|USt[.\- ]?Id(?:Nr)?\.?|Umsatzsteuer-?Identifikationsnummer|\bDE\s?\d{9}\b|VAT (?:No|number|ID)|Company (?:No|number|registration)|Registro delle Imprese|P\.?\s?IVA|SIRET|RCS|KvK|CHE-\d{3}\.\d{3}\.\d{3}|Firmenbuch|FN\s?\d+)/i.test(t);
  const address_found = /\b\d{4,5}\s+[A-ZÄÖÜ][a-zäöüß]+/.test(t) || /\b[A-Z]{1,2}\d[A-Z\d]?\s?\d[A-Z]{2}\b/.test(t);
  const email_found = /[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/i.test(t) || /\bE-?Mail\b/i.test(t);
  const phone_found = /(Tel(?:efon)?|Phone|Fon)[.:\s]*\+?[\d\s()/-]{7,}/i.test(t) || /\+\d{2}[\s\d()/-]{7,}/.test(t);
  const nameM = /\b([A-ZÄÖÜ][\wÄÖÜäöüß&.\- ]{2,60}\s(?:GmbH|AG|SE|KG|OHG|UG|e\.K\.|Ltd\.?|Limited|S\.p\.A\.|S\.r\.l\.|SAS|SARL|B\.V\.|Inc\.?|LLC)(?:\s?&\s?Co\.?\s?KG)?)/.exec(t);
  return { company_id_found, address_found, email_found, phone_found, company_name: nameM ? nameM[1].replace(/^(Impressum|Imprint|Anbieter|Kontakt|Herausgeber|Betreiber)\s+/i, '').trim() : null };
}

export function detectPayments(text: string): { methods: string[]; onlyPrepayment: boolean } {
  const t = text.toLowerCase();
  const methods: string[] = [];
  if (/paypal/.test(t)) methods.push('PayPal');
  if (/klarna/.test(t)) methods.push('Klarna');
  if (/kauf auf rechnung|rechnungskauf|auf rechnung|invoice/.test(t)) methods.push('Rechnung');
  if (/visa|mastercard|kreditkarte|credit card|american express/.test(t)) methods.push('Kreditkarte');
  if (/apple pay/.test(t)) methods.push('Apple Pay');
  const prepay = /vorkasse|überweisung|bank transfer|bitcoin|crypto|western union/.test(t);
  return { methods, onlyPrepayment: methods.length === 0 && prepay };
}
