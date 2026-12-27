// Suchanfragen je Produkt. Es werden mehrere Formulierungen erzeugt und über die Tage rotiert,
// damit bei gleichem Kontingent regelmäßig auch neue Händler entdeckt werden.

import type { ProductRecord, VariantRecord } from '../shared/types';

export function buildQueries(p: ProductRecord, v: VariantRecord | null): string[] {
  const brand = p.brand ?? '';
  const color = v?.color ?? '';
  const code = v?.color_code ?? '';
  const mpn = v?.mpn ?? p.mpn ?? '';
  const gtin = v?.gtin ?? p.gtin ?? '';
  // Zuerst die Shop-Anfrage. Die reine GTIN liefert fast nur Barcode-Datenbanken, deshalb nur mit „kaufen“ und weiter hinten.
  const q: string[] = [`${brand} ${p.name} ${color} kaufen`.replace(/\s+/g, ' ').trim()];
  if (mpn) q.push(`${brand} ${mpn}`.trim());
  if (mpn && code) q.push(`${brand} ${mpn} ${code}`.trim());
  if (gtin) q.push(`${gtin} kaufen`);
  for (const alt of p.alt_names.slice(0, 3)) q.push(`${brand} ${alt} ${color}`.replace(/\s+/g, ' ').trim());
  if (p.model && p.model !== mpn) q.push(`${brand} ${p.model} ${color}`.replace(/\s+/g, ' ').trim());
  // englische Formulierung für internationale Händler
  q.push(`${brand} ${p.name} ${color} buy online ships to Germany`.replace(/\s+/g, ' ').trim());
  return [...new Set(q.filter((x) => x.length > 3))];
}

/** Wählt für einen Tag und Anbieter eine Anfrage (Rotation). Die präziseste Anfrage wird bevorzugt. */
export function pickQuery(queries: string[], dayIndex: number, providerIndex: number): string {
  if (queries.length === 0) return '';
  // Tag 0: präziseste Anfrage beim ersten Anbieter, zweite beim zweiten usw.; danach rotierend
  const idx = (dayIndex + providerIndex) % queries.length;
  return dayIndex % 2 === 0 && providerIndex === 0 ? queries[0] : queries[idx];
}

/**
 * Händlerkennung ohne Länderendung: zalando.de, fr.zalando.be und zalando.at gelten als derselbe Händler „zalando“.
 * Erwartet die registrierbare Domain (z. B. „zalando.co.uk“).
 */
export function merchantKey(registrable: string): string {
  return registrable.toLowerCase().split('.')[0].replace(/^www\d*$/, '');
}

/** Klingt die Domain wie der Hersteller, ist aber nicht dessen Shop (z. B. „wearcainte.shop“ zu „cainte“)? */
export function isLookalike(key: string, officialKey: string): boolean {
  return officialKey.length >= 4 && key !== officialKey && key.includes(officialKey);
}

const NON_SHOP_DOMAINS = /(^|\.)(wikipedia\.org|youtube\.com|reddit\.com|pinterest\.[a-z.]+|instagram\.com|facebook\.com|tiktok\.com|x\.com|twitter\.com|idealo\.[a-z.]+|geizhals\.[a-z.]+|billiger\.de|guenstiger\.de|preis\.de|google\.[a-z.]+|bing\.com|duckduckgo\.com|chip\.de|computerbild\.de|heise\.de|vogue\.[a-z.]+|gq-magazin\.de|stern\.de|spiegel\.de|t-online\.de|medium\.com|quora\.com|trustpilot\.com|lyst\.[a-z.]+|stylight\.[a-z.]+|shopstyle\.[a-z.]+|tavily\.com|exa\.ai|tracxn\.com|crunchbase\.com|linkedin\.com|glassdoor\.[a-z.]+|kununu\.com|zoominfo\.com|dnb\.com|owler\.com|pitchbook\.com|cbinsights\.com|similarweb\.com|statista\.com|bloomberg\.com|reuters\.com|forbes\.com|businessinsider\.[a-z.]+|northdata\.[a-z.]+|wikidata\.org|fandom\.com|barcodespider\.com|upcitemdb\.com|buycott\.com|barcodelookup\.com|barcodeindex\.com|barcode-list\.com|barcode\.[a-z.]+|ean-search\.org|go-upc\.com|eandata\.com|upcdatabase\.[a-z.]+|gtinsearch\.org|prospeo\.io|internetresearchunit\.[a-z.]+|stswiki\.[a-z.]+|rocketreach\.co|apollo\.io|threads\.net|tumblr\.com|vk\.com|weibo\.com)$/i;

export function isLikelyShopUrl(url: string): boolean {
  try {
    const u = new URL(url);
    if (NON_SHOP_DOMAINS.test(u.hostname)) return false;
    if (/\/(blog|news|magazin|magazine|ratgeber|forum|review|test|vergleich|search|suche|company|companies|unternehmen|wiki|press|presse|jobs|karriere|careers)\b/i.test(u.pathname)) return false;
    if (u.pathname === '/' || u.pathname === '') return false;
    return true;
  } catch { return false; }
}

/** Kennzeichnet einen Lauf ohne einen einzigen echten Preis (wird in der App als „Kein Preis gefunden“ angezeigt). */
export const NO_PRICE_ERROR = 'Kein Shop mit echtem Preis gefunden';

/**
 * Ergebnis eines Laufs:
 * - erfolgreich: für jedes geprüfte Produkt mindestens ein Shop mit echtem, bestätigtem Preis
 * - teilweise: für einen Teil der Produkte
 * - fehlgeschlagen: für kein Produkt (oder nur technische Fehler)
 */
export function runOutcome(total: number, failed: number, priced: number): { status: 'erfolgreich' | 'teilweise' | 'fehlgeschlagen'; error: string | null } {
  if (total === 0) return { status: 'fehlgeschlagen', error: 'Keine Produkte geprüft' };
  if (priced === 0) return { status: 'fehlgeschlagen', error: failed === total ? `${failed} Produkt(e) mit technischen Fehlern` : NO_PRICE_ERROR };
  const notes: string[] = [];
  if (priced < total - failed) notes.push(`${total - failed - priced} Produkt(e) ohne echten Preis`);
  if (failed) notes.push(`${failed} Produkt(e) mit Fehlern`);
  return { status: priced === total ? 'erfolgreich' : 'teilweise', error: notes.length ? notes.join(', ') : null };
}

/** Wie viele Suchanfragen bis heute verbraucht sein dürfen, damit das Monatskontingent bis Monatsende reicht. */
export function paceLimit(limit: number, now = new Date()): number {
  const days = new Date(now.getFullYear(), now.getMonth() + 1, 0).getDate();
  return Math.floor(limit * now.getDate() / days);
}
