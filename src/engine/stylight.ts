/**
 * Stylight als zusätzliche Quelle für Händler (nicht für Preise):
 * Artikelseiten (laut robots.txt erlaubt) nennen, welche Händler den Artikel führen. Die Weiterleitungen (/go/)
 * sind gesperrt und werden nie aufgerufen – die App sucht den Artikel stattdessen direkt beim Händler und
 * übernimmt einen Preis erst, wenn er dort bestätigt ist.
 */

export interface StylightInfo { name: string; sellers: { name: string; price: number | null; currency: string | null }[] }

export function isStylightArticle(url: string): boolean {
  try {
    const u = new URL(url);
    return /(^|\.)stylight\.[a-z.]+$/i.test(u.hostname) && /^\/Artikel\//.test(u.pathname) && !u.search;
  } catch { return false; }
}

/** Liest Produktname und Händler aus dem JSON-LD einer Stylight-Artikelseite. */
export function parseStylightArticle(html: string): StylightInfo | null {
  const blocks = html.match(/<script[^>]+application\/ld\+json[^>]*>([\s\S]*?)<\/script>/gi) ?? [];
  for (const b of blocks) {
    let data: any;
    try { data = JSON.parse(b.replace(/^<script[^>]*>/i, '').replace(/<\/script>$/i, '')); } catch { continue; }
    for (const d of Array.isArray(data) ? data : [data]) {
      if (!d || d['@type'] !== 'Product') continue;
      const agg = d.offers ?? {};
      const list: any[] = Array.isArray(agg.offers) ? agg.offers : Array.isArray(agg) ? agg : agg['@type'] === 'Offer' ? [agg] : [];
      const sellers = new Map<string, { name: string; price: number | null; currency: string | null }>();
      for (const o of list) {
        const n = typeof o?.seller?.name === 'string' ? o.seller.name.trim() : '';
        if (!n) continue;
        const price = typeof o.price === 'number' ? o.price : Number.parseFloat(String(o.price ?? '')) || null;
        const prev = sellers.get(n.toLowerCase());
        if (!prev || (price !== null && (prev.price === null || price < prev.price))) sellers.set(n.toLowerCase(), { name: n, price, currency: o.priceCurrency ?? null });
      }
      return { name: String(d.name ?? '').trim(), sellers: [...sellers.values()] };
    }
  }
  return null;
}
