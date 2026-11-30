// Extraktion strukturierter Produktdaten aus HTML (ohne DOM, läuft in Node und Workers).
// Bevorzugt schema.org JSON-LD, dann Microdata, dann Open-Graph-Produkt-Tags.
// ALLE Inhalte sind nicht vertrauenswürdig: Es werden nur Datenfelder gelesen, nie Anweisungen ausgeführt.

import { parseAmountToMinor } from './money';

export interface ExtractedShipping {
  country: string | null;      // ISO-Land, für das die Versandangabe gilt
  cost_minor: number | null;   // 0 = kostenlos
  currency: string | null;
}

export interface ExtractedOffer {
  price_minor: number | null;
  currency: string | null;
  regular_price_minor: number | null;   // Streichpreis/UVP, falls angegeben
  availability_raw: string | null;
  condition_raw: string | null;
  seller: string | null;
  url: string | null;
  shipping: ExtractedShipping[];
  vat_included: boolean | null;
  price_type_raw: string | null;        // z. B. MemberPrice / SalePrice
  eligible_region: string[];
  sku: string | null;
  gtin: string | null;
  size: string | null;
  color: string | null;
}

export interface ExtractedVariant {
  name: string | null;
  sku: string | null;
  mpn: string | null;
  gtin: string | null;
  color: string | null;
  size: string | null;
  material: string | null;
  url: string | null;
  offers: ExtractedOffer[];
}

export interface ExtractedProduct {
  source: 'json-ld' | 'microdata' | 'opengraph' | 'none';
  name: string | null;
  brand: string | null;
  model: string | null;
  description: string | null;
  mpn: string | null;
  sku: string | null;
  gtin: string | null;
  color: string | null;
  size: string | null;
  material: string | null;
  image: string | null;
  category: string | null;
  offers: ExtractedOffer[];
  variants: ExtractedVariant[];
  canonical_url: string | null;
  page_title: string | null;
  page_text_hints: string[];          // kurze Hinweise (z. B. "B-Ware", "Outlet") aus Titel/URL
  site_name: string | null;
}

const ENTITY_MAP: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', euro: '€', auml: 'ä', ouml: 'ö', uuml: 'ü', Auml: 'Ä', Ouml: 'Ö', Uuml: 'Ü', szlig: 'ß', eacute: 'é', egrave: 'è', ndash: '–', mdash: '—', hellip: '…', rsquo: '’', lsquo: '‘', rdquo: '”', ldquo: '“', bdquo: '„', reg: '®', trade: '™', copy: '©', times: '×', frac12: '½', deg: '°', middot: '·' };

export function decodeEntities(s: string): string {
  return s.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (m, e: string) => {
    if (e[0] === '#') {
      const code = e[1] === 'x' || e[1] === 'X' ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10);
      return Number.isFinite(code) && code > 0 && code < 0x110000 ? String.fromCodePoint(code) : m;
    }
    return ENTITY_MAP[e] ?? m;
  });
}

export function cleanText(v: unknown, max = 500): string | null {
  if (v === null || v === undefined) return null;
  let s = typeof v === 'string' ? v : typeof v === 'number' ? String(v) : null;
  if (s === null) return null;
  s = decodeEntities(s).replace(/<[^>]*>/g, ' ').replace(/[\u0000-\u001f\u007f]/g, ' ').replace(/\s+/g, ' ').trim();
  if (!s) return null;
  return s.length > max ? `${s.slice(0, max - 1)}…` : s;
}

function asArray<T>(v: T | T[] | undefined | null): T[] {
  if (v === undefined || v === null) return [];
  return Array.isArray(v) ? v : [v];
}

function typeOf(node: any): string[] {
  return asArray(node?.['@type']).map((t: any) => String(t).replace(/^https?:\/\/schema\.org\//, ''));
}

function nameOf(v: any): string | null {
  if (!v) return null;
  if (typeof v === 'string') return cleanText(v, 200);
  if (Array.isArray(v)) return nameOf(v[0]);
  if (typeof v === 'object') return cleanText(v.name ?? v['@value'] ?? null, 200);
  return null;
}

function firstImage(v: any): string | null {
  if (!v) return null;
  if (typeof v === 'string') return v;
  if (Array.isArray(v)) return firstImage(v[0]);
  if (typeof v === 'object') return v.url ?? v.contentUrl ?? v['@id'] ?? null;
  return null;
}

function gtinOf(node: any): string | null {
  for (const k of ['gtin14', 'gtin13', 'gtin12', 'gtin8', 'gtin', 'ean', 'isbn']) {
    const v = node?.[k];
    if (v !== undefined && v !== null && v !== '') {
      const s = String(Array.isArray(v) ? v[0] : v).replace(/\D/g, '');
      if (s.length >= 8 && s.length <= 14) return s;
    }
  }
  return null;
}

/** Versucht, fehlerhaftes JSON aus JSON-LD-Blöcken zu parsen. */
export function lenientJsonParse(raw: string): any {
  let s = raw.trim().replace(/^<!\[CDATA\[/, '').replace(/\]\]>$/, '').replace(/^\/\/.*$/gm, '').trim();
  try { return JSON.parse(s); } catch { /* weiter */ }
  s = s.replace(/,\s*([}\]])/g, '$1').replace(/[\u0000-\u001f]+/g, ' ');
  try { return JSON.parse(s); } catch { /* weiter */ }
  try { return JSON.parse(decodeEntities(s)); } catch { return null; }
}

function collectNodes(data: any, out: any[], depth = 0): void {
  if (!data || depth > 8) return;
  if (Array.isArray(data)) { for (const d of data) collectNodes(d, out, depth + 1); return; }
  if (typeof data !== 'object') return;
  out.push(data);
  if (data['@graph']) collectNodes(data['@graph'], out, depth + 1);
  if (data.mainEntity) collectNodes(data.mainEntity, out, depth + 1);
  if (data.itemListElement) collectNodes(asArray(data.itemListElement).map((e: any) => e?.item ?? e), out, depth + 1);
}

function availabilityText(v: any): string | null {
  if (!v) return null;
  return String(Array.isArray(v) ? v[0] : v).replace(/^https?:\/\/schema\.org\//, '');
}

function parseShipping(details: any, fallbackCurrency: string | null): ExtractedShipping[] {
  const out: ExtractedShipping[] = [];
  for (const d of asArray(details)) {
    if (!d || typeof d !== 'object') continue;
    const rate = d.shippingRate ?? d.shippingCost;
    const cur = (rate?.currency ?? fallbackCurrency ?? null) as string | null;
    let cost: number | null = null;
    if (rate && typeof rate === 'object') {
      const val = rate.value ?? rate.price ?? rate.minValue;
      if (val === 0 || val === '0' || val === '0.00') cost = 0;
      else cost = parseAmountToMinor(val, cur ?? 'EUR');
    } else if (rate === 0 || rate === '0') cost = 0;
    const dests = asArray(d.shippingDestination ?? d.deliveryLeadTime?.shippingDestination);
    if (dests.length === 0) out.push({ country: null, cost_minor: cost, currency: cur });
    for (const dest of dests) {
      const c = typeof dest === 'string' ? dest : dest?.addressCountry ?? dest?.name ?? null;
      for (const cc of asArray(c)) out.push({ country: cc ? String(typeof cc === 'object' ? (cc as any).name ?? '' : cc).toUpperCase().slice(0, 2) : null, cost_minor: cost, currency: cur });
    }
  }
  return out;
}

function parseOffers(offersNode: any, ctx: { sku: string | null; gtin: string | null; size: string | null; color: string | null }): ExtractedOffer[] {
  const out: ExtractedOffer[] = [];
  for (const o of asArray(offersNode)) {
    if (!o || typeof o !== 'object') continue;
    const types = typeOf(o);
    if (types.includes('AggregateOffer') && o.offers) { out.push(...parseOffers(o.offers, ctx)); continue; }
    const specs = asArray(o.priceSpecification);
    let currency: string | null = (o.priceCurrency ?? specs[0]?.priceCurrency ?? null);
    currency = currency ? String(currency).toUpperCase().trim().slice(0, 3) : null;
    let price: number | null = null;
    let regular: number | null = null;
    let vatIncluded: boolean | null = null;
    let priceType: string | null = null;
    if (o.price !== undefined && o.price !== null && o.price !== '') price = parseAmountToMinor(o.price, currency ?? 'EUR');
    else if (types.includes('AggregateOffer') && o.lowPrice !== undefined) price = null; // Spanne ist kein eindeutiger Preis
    for (const sp of specs) {
      if (!sp || typeof sp !== 'object') continue;
      const pt = String(sp.priceType ?? '').replace(/^https?:\/\/schema\.org\//, '');
      const v = parseAmountToMinor(sp.price, (sp.priceCurrency ?? currency ?? 'EUR') as string);
      if (/ListPrice|StrikethroughPrice|MSRP|SRP/i.test(pt)) { if (v) regular = v; continue; }
      if (/Member|Subscription|Minimum|Install/i.test(pt)) { priceType = pt; continue; }
      if (price === null && v) price = v;
      if (sp.valueAddedTaxIncluded !== undefined) vatIncluded = sp.valueAddedTaxIncluded === true || sp.valueAddedTaxIncluded === 'true' || sp.valueAddedTaxIncluded === 'True';
      if (!currency && sp.priceCurrency) currency = String(sp.priceCurrency).toUpperCase().slice(0, 3);
    }
    out.push({
      price_minor: price,
      currency,
      regular_price_minor: regular,
      availability_raw: availabilityText(o.availability),
      condition_raw: availabilityText(o.itemCondition),
      seller: nameOf(o.seller) ?? nameOf(o.offeredBy),
      url: typeof o.url === 'string' ? o.url : null,
      shipping: parseShipping(o.shippingDetails, currency),
      vat_included: vatIncluded,
      price_type_raw: priceType,
      eligible_region: asArray(o.eligibleRegion ?? o.areaServed).map((r: any) => String(typeof r === 'object' ? r?.name ?? r?.addressCountry ?? '' : r)).filter(Boolean),
      sku: cleanText(o.sku, 80) ?? ctx.sku,
      gtin: gtinOf(o) ?? ctx.gtin,
      size: ctx.size,
      color: ctx.color,
    });
  }
  return out;
}

function attr(node: any, key: string): string | null {
  const v = node?.[key];
  if (v === undefined || v === null) {
    // additionalProperty: [{name: 'Farbe', value: 'Schwarz'}]
    for (const ap of asArray(node?.additionalProperty)) {
      const n = String(ap?.name ?? '').toLowerCase();
      if ((key === 'color' && /farbe|colou?r/.test(n)) || (key === 'size' && /größe|groesse|size/.test(n)) || (key === 'material' && /material/.test(n))) return cleanText(ap.value, 80);
    }
    return null;
  }
  if (typeof v === 'object' && !Array.isArray(v)) return cleanText(v.name ?? v.value ?? null, 80);
  return cleanText(Array.isArray(v) ? v.join(', ') : v, 80);
}

function metaContent(html: string, attrName: string, value: string): string | null {
  const re = new RegExp(`<meta[^>]+${attrName}\\s*=\\s*["']${value.replace(/[.*+?^${}()|[\]\\:]/g, '\\$&')}["'][^>]*>`, 'i');
  const m = re.exec(html);
  if (!m) return null;
  const c = /content\s*=\s*(["'])([\s\S]*?)\1/i.exec(m[0]);
  return c ? decodeEntities(c[2]).trim() : null;
}

function microdataProp(html: string, prop: string): string | null {
  const re = new RegExp(`<[^>]+itemprop\\s*=\\s*["']${prop}["'][^>]*>`, 'i');
  const m = re.exec(html);
  if (!m) return null;
  const c = /content\s*=\s*(["'])([\s\S]*?)\1/i.exec(m[0]);
  if (c) return decodeEntities(c[2]).trim();
  const after = html.slice(m.index + m[0].length, m.index + m[0].length + 200);
  const t = /^([^<]{1,100})/.exec(after);
  return t ? cleanText(t[1], 100) : null;
}

export function extractProduct(html: string, pageUrl?: string): ExtractedProduct {
  // Größe begrenzen, um Speicher/CPU zu schonen
  if (html.length > 4_000_000) html = html.slice(0, 4_000_000);
  const result: ExtractedProduct = {
    source: 'none', name: null, brand: null, model: null, description: null, mpn: null, sku: null, gtin: null,
    color: null, size: null, material: null, image: null, category: null, offers: [], variants: [],
    canonical_url: null, page_title: null, page_text_hints: [], site_name: null,
  };
  const titleM = /<title[^>]*>([\s\S]*?)<\/title>/i.exec(html);
  result.page_title = titleM ? cleanText(titleM[1], 300) : null;
  const canon = /<link[^>]+rel\s*=\s*["']canonical["'][^>]*>/i.exec(html);
  if (canon) { const h = /href\s*=\s*(["'])(.*?)\1/i.exec(canon[0]); if (h) result.canonical_url = decodeEntities(h[2]); }
  result.site_name = metaContent(html, 'property', 'og:site_name');

  // 1) JSON-LD
  const nodes: any[] = [];
  const re = /<script[^>]+type\s*=\s*["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi;
  let m: RegExpExecArray | null;
  let blocks = 0;
  while ((m = re.exec(html)) && blocks < 40) {
    blocks++;
    const parsed = lenientJsonParse(m[1]);
    if (parsed) collectNodes(parsed, nodes);
  }
  // Knoten mit gleicher @id zusammenführen (manche Shops verteilen ein Produkt auf mehrere Blöcke)
  // und Verweise wie {"@id": "..."} durch den vollständigen Knoten ersetzen.
  const byId = new Map<string, any>();
  for (const n of nodes) {
    const id = typeof n['@id'] === 'string' ? n['@id'] : null;
    if (!id || Object.keys(n).length <= 1) continue;
    const prev = byId.get(id);
    byId.set(id, prev ? Object.assign(prev, ...Object.entries(n).filter(([k]) => !(k in prev) || k === 'hasVariant' || k === 'offers').map(([k, v]) => ({ [k]: v }))) : n);
  }
  const isRef = (v: any) => v && typeof v === 'object' && !Array.isArray(v) && typeof v['@id'] === 'string' && Object.keys(v).length === 1;
  const resolveRefs = (obj: any, depth: number, seen: Set<any>): void => {
    if (!obj || typeof obj !== 'object' || depth > 7 || seen.has(obj)) return;
    seen.add(obj);
    for (const k of Object.keys(obj)) {
      if (k === '@id') continue;
      const v = obj[k];
      if (Array.isArray(v)) { v.forEach((x, i) => { if (isRef(x) && byId.has(x['@id'])) v[i] = byId.get(x['@id']); else resolveRefs(x, depth + 1, seen); }); }
      else if (isRef(v) && byId.has(v['@id'])) obj[k] = byId.get(v['@id']);
      else resolveRefs(v, depth + 1, seen);
    }
  };
  const merged: any[] = [];
  const usedIds = new Set<string>();
  for (const n of nodes) {
    const id = typeof n['@id'] === 'string' ? n['@id'] : null;
    if (id && byId.has(id)) { if (usedIds.has(id)) continue; usedIds.add(id); merged.push(byId.get(id)); }
    else if (!isRef(n)) merged.push(n);
  }
  const seenRefs = new Set<any>();
  for (const n of merged) resolveRefs(n, 0, seenRefs);
  nodes.length = 0; nodes.push(...merged);
  const productNodes = nodes.filter((n) => typeOf(n).some((t) => t === 'Product' || t === 'ProductGroup' || t === 'IndividualProduct' || t === 'ProductModel' || t === 'Car'));
  if (productNodes.length > 0) {
    // Hauptprodukt: ProductGroup bevorzugen, sonst erstes Product mit Angeboten
    const main = productNodes.find((n) => typeOf(n).includes('ProductGroup') && (n.hasVariant || n.offers)) ?? productNodes.find((n) => typeOf(n).includes('ProductGroup')) ?? productNodes.find((n) => n.offers) ?? productNodes[0];
    result.source = 'json-ld';
    result.name = cleanText(main.name, 300);
    result.brand = nameOf(main.brand) ?? nameOf(main.manufacturer);
    result.model = nameOf(main.model) ?? cleanText(main.productGroupID, 100);
    result.description = cleanText(main.description, 1500);
    result.mpn = cleanText(main.mpn, 100);
    result.sku = cleanText(main.sku, 100);
    result.gtin = gtinOf(main);
    result.color = attr(main, 'color');
    result.size = attr(main, 'size');
    result.material = attr(main, 'material');
    result.image = firstImage(main.image);
    result.category = cleanText(typeof main.category === 'object' ? main.category?.name : main.category, 200);
    result.offers = parseOffers(main.offers, { sku: result.sku, gtin: result.gtin, size: result.size, color: result.color });
    const variantNodes = [...asArray(main.hasVariant), ...productNodes.filter((n) => n !== main && (n.isVariantOf || (typeOf(n).includes('Product') && n.offers)))];
    const seen = new Set<any>();
    for (const v of variantNodes) {
      if (!v || typeof v !== 'object' || seen.has(v)) continue;
      seen.add(v);
      const ctx = { sku: cleanText(v.sku, 100), gtin: gtinOf(v), size: attr(v, 'size'), color: attr(v, 'color') };
      result.variants.push({
        name: cleanText(v.name, 300), sku: ctx.sku, mpn: cleanText(v.mpn, 100), gtin: ctx.gtin,
        color: ctx.color, size: ctx.size, material: attr(v, 'material'), url: typeof v.url === 'string' ? v.url : null,
        offers: parseOffers(v.offers, ctx),
      });
    }
    if (!result.image) {
      const vi = variantNodes.map((v: any) => firstImage(v?.image)).find(Boolean);
      result.image = vi ?? null;
    }
  }

  // 2) Microdata (Fallback)
  if (result.source === 'none' && /itemtype\s*=\s*["']https?:\/\/schema\.org\/Product["']/i.test(html)) {
    result.source = 'microdata';
    result.name = microdataProp(html, 'name');
    result.brand = microdataProp(html, 'brand');
    result.mpn = microdataProp(html, 'mpn');
    result.sku = microdataProp(html, 'sku');
    const g = microdataProp(html, 'gtin13') ?? microdataProp(html, 'gtin') ?? microdataProp(html, 'gtin14') ?? microdataProp(html, 'gtin12');
    result.gtin = g ? g.replace(/\D/g, '') || null : null;
    result.image = microdataProp(html, 'image');
    const cur = microdataProp(html, 'priceCurrency');
    const price = microdataProp(html, 'price');
    result.offers = price ? [{
      price_minor: parseAmountToMinor(price, cur ?? 'EUR'), currency: cur ? cur.toUpperCase().slice(0, 3) : null,
      regular_price_minor: null, availability_raw: availabilityText(microdataProp(html, 'availability')),
      condition_raw: availabilityText(microdataProp(html, 'itemCondition')), seller: null, url: null, shipping: [],
      vat_included: null, price_type_raw: null, eligible_region: [], sku: result.sku, gtin: result.gtin, size: null, color: null,
    }] : [];
  }

  // 3) Open Graph / Produkt-Meta-Tags (ergänzend)
  const ogTitle = metaContent(html, 'property', 'og:title');
  const ogImage = metaContent(html, 'property', 'og:image');
  const ogDesc = metaContent(html, 'property', 'og:description') ?? metaContent(html, 'name', 'description');
  const ogPrice = metaContent(html, 'property', 'product:price:amount') ?? metaContent(html, 'property', 'og:price:amount');
  const ogCur = metaContent(html, 'property', 'product:price:currency') ?? metaContent(html, 'property', 'og:price:currency');
  if (result.source === 'none' && ogPrice) {
    result.source = 'opengraph';
    result.offers = [{
      price_minor: parseAmountToMinor(ogPrice, ogCur ?? 'EUR'), currency: ogCur ? ogCur.toUpperCase().slice(0, 3) : null,
      regular_price_minor: null,
      availability_raw: metaContent(html, 'property', 'product:availability') ?? metaContent(html, 'property', 'og:availability'),
      condition_raw: metaContent(html, 'property', 'product:condition'), seller: null, url: null, shipping: [],
      vat_included: null, price_type_raw: null, eligible_region: [], sku: null, gtin: null, size: null, color: null,
    }];
    result.brand = result.brand ?? metaContent(html, 'property', 'product:brand');
  }
  result.name = result.name ?? cleanText(ogTitle, 300) ?? result.page_title;
  result.image = result.image ?? ogImage;
  result.description = result.description ?? cleanText(ogDesc, 1500);

  // Bilder-URL absolut machen
  if (result.image && pageUrl) { try { result.image = new URL(result.image, pageUrl).toString(); } catch { result.image = null; } }

  const hintSrc = `${result.page_title ?? ''} ${result.name ?? ''} ${pageUrl ?? ''}`.toLowerCase();
  for (const [re2, hint] of [[/b-ware|b ware|bware|open[- ]box|retoure|aussteller/, 'bware'], [/outlet/, 'outlet'], [/refurbished|generalüberholt|wiederaufbereitet/, 'generalueberholt'], [/gebraucht|pre-?owned|second ?hand|used\b/, 'gebraucht']] as [RegExp, string][]) {
    if (re2.test(hintSrc)) result.page_text_hints.push(hint);
  }
  return result;
}
