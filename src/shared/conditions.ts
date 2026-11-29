import type { Availability, Condition } from './types';

/** schema.org itemCondition + Hinweise aus Titel/URL -> Artikelzustand */
export function mapCondition(raw: string | null, hints: string[], hasDiscount: boolean): { condition: Condition; note?: string } {
  const r = (raw ?? '').toLowerCase();
  if (hints.includes('gebraucht') || /used/.test(r)) return { condition: 'gebraucht' };
  if (/damaged/.test(r)) return { condition: 'defekt', note: 'Als beschädigt gekennzeichnet' };
  if (hints.includes('generalueberholt') || /refurbished/.test(r)) return { condition: 'generalueberholt' };
  if (hints.includes('bware')) return { condition: 'bware', note: 'B-Ware laut Angebot (z. B. Verpackungsschaden/Retoure) – Details auf der Händlerseite prüfen' };
  if (hints.includes('outlet')) return { condition: 'outlet' };
  if (!r || /newcondition|new/.test(r)) return { condition: hasDiscount ? 'neu_reduziert' : 'neu' };
  return { condition: 'unklar' };
}

export function mapAvailability(raw: string | null): Availability {
  const r = (raw ?? '').toLowerCase();
  if (!r) return 'unbekannt';
  if (/outofstock|soldout|sold out|discontinued|out_of_stock|out of stock|unavailable|ausverkauft|nicht verf/.test(r)) return 'ausverkauft';
  if (/instock|limitedavailability|onlineonly|instoreonly|in_stock|in stock|available|verf(ü|ue)gbar|lieferbar/.test(r)) return 'verfuegbar';
  if (/preorder|presale|backorder/.test(r)) return 'vorbestellbar';
  return 'unbekannt';
}

/** eBay-Zustands-IDs -> Artikelzustand (für optionalen eBay-Adapter) */
export function mapEbayCondition(id: string | number): { condition: Condition; note?: string } {
  const n = Number(id);
  if (n === 1000) return { condition: 'neu' };
  if (n === 1500) return { condition: 'bware', note: 'Neu – sonstige (z. B. geöffnete Verpackung)' };
  if (n === 1750) return { condition: 'bware', note: 'Neu mit Fehlern – Mängel laut Angebot prüfen' };
  if (n >= 2000 && n <= 2500) return { condition: 'generalueberholt' };
  if (n === 7000) return { condition: 'defekt' };
  return { condition: 'gebraucht' };
}
