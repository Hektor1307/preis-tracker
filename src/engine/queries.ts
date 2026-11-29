// Suchanfragen je Produkt. Es werden mehrere Formulierungen erzeugt und über die Tage rotiert,
// damit bei gleichem Kontingent regelmäßig auch neue Händler entdeckt werden.

import type { ProductRecord, VariantRecord } from '../shared/types';

export function buildQueries(p: ProductRecord, v: VariantRecord | null): string[] {
  const brand = p.brand ?? '';
  const color = v?.color ?? '';
  const code = v?.color_code ?? '';
  const mpn = v?.mpn ?? p.mpn ?? '';
  const gtin = v?.gtin ?? p.gtin ?? '';
  const q: string[] = [];
  if (gtin) q.push(`"${gtin}"`);
  if (mpn) q.push(`${brand} ${mpn}`.trim());
  if (mpn && code) q.push(`${brand} ${mpn} ${code}`.trim());
  q.push(`${brand} ${p.name} ${color} kaufen`.replace(/\s+/g, ' ').trim());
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

const NON_SHOP_DOMAINS = /(^|\.)(wikipedia\.org|youtube\.com|reddit\.com|pinterest\.[a-z.]+|instagram\.com|facebook\.com|tiktok\.com|x\.com|twitter\.com|idealo\.[a-z.]+|geizhals\.[a-z.]+|billiger\.de|guenstiger\.de|preis\.de|google\.[a-z.]+|bing\.com|duckduckgo\.com|chip\.de|computerbild\.de|heise\.de|vogue\.[a-z.]+|gq-magazin\.de|stern\.de|spiegel\.de|t-online\.de|medium\.com|quora\.com|trustpilot\.com|lyst\.[a-z.]+|stylight\.[a-z.]+|shopstyle\.[a-z.]+)$/i;

export function isLikelyShopUrl(url: string): boolean {
  try {
    const u = new URL(url);
    if (NON_SHOP_DOMAINS.test(u.hostname)) return false;
    if (/\/(blog|news|magazin|magazine|ratgeber|forum|review|test|vergleich|search|suche)\b/i.test(u.pathname)) return false;
    if (u.pathname === '/' || u.pathname === '') return false;
    return true;
  } catch { return false; }
}
