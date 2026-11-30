import { describe, expect, it } from 'vitest';
import { extractProduct } from '../src/shared/extract';
import { evaluatePage, type EvalContext } from '../src/engine/evaluate';
import { computeTotal } from '../src/shared/totals';
import { eligibility } from '../src/shared/lows';
import { SHOPIFY_GRAPH, ZALANDO_GROUP } from './fixtures/real-shops';

const target = (name: string, brand: string | null, size: string | null, color: string | null) => ({
  brand, name, model: null, mpn: null, sku: null, gtin: null, alt_names: [],
  variant: { size, color, color_code: null, material: null, fit: null, gtin: null, mpn: null },
});
const officialCtx = (t: ReturnType<typeof target>): EvalContext => ({ target: t, now: new Date().toISOString(), fx: null, officialReferenceCents: null, series: 'offiziell', source: 'offizielle_seite', merchant: null, isOfficial: true } as EvalContext);

describe('Echte Shop-Strukturen', () => {
  it('Shopify: verteilte Blöcke mit gleicher @id werden zusammengeführt, Marke per Verweis aufgelöst, HTML-Zeichen dekodiert', () => {
    const ex = extractProduct(SHOPIFY_GRAPH, 'https://icrush.de/products/sleek-kette?variant=54434335916355');
    expect(ex.name).toBe('Sleek Kette');
    expect(ex.brand).toBe('ICRUSH GmbH');
    expect(ex.variants.map((v) => v.offers[0]?.price_minor)).toEqual([1590, 1290]);
    expect(ex.page_title).toContain('–');
  });
  it('Shopify: die verlinkte Variante (?variant=) wird gewählt', () => {
    const r = evaluatePage(SHOPIFY_GRAPH, 'https://icrush.de/products/sleek-kette?variant=54434335916355', officialCtx(target('Sleek Kette', null, '40-45', '18K vergoldet, Silber, 14K vergoldet')));
    expect(r.components?.item_cents).toBe(1590);
    expect(r.status).toBe('bestaetigt');
  });
  it('Zalando: Farbe nur an der Produktgruppe, Größe wählt den richtigen Preis', () => {
    const r = evaluatePage(ZALANDO_GROUP, 'https://www.zalando.de/adidas-originals-samba-sneaker-low-ad115o03m-a11.html', officialCtx(target('SAMBA OG', 'adidas Originals', '42 2/3', 'footwear white/core black/clear granit/weiß')));
    expect(r.components?.item_cents).toBe(11995);
    expect(r.status).toBe('bestaetigt');
    expect(r.components?.shipping_cents).toBeNull();
    expect(r.total_cents).toBe(11995);
    expect(r.status_detail).toContain('zzgl. Versand');
  });
});

describe('Preis zzgl. Versand', () => {
  it('EU-Händler ohne Versandangabe: Artikelpreis zählt, aber als unvollständig gekennzeichnet', () => {
    const t = computeTotal({ price_minor: 5000, currency: 'EUR', vat_included: true, shipping_minor_de: null, merchant_country: 'DE', shipping_rule: null, duties_included: false, fx: null });
    expect(t.status).toBe('bestaetigt');
    expect(t.total_cents).toBe(5000);
    expect(t.complete).toBe(false);
    expect(t.components?.shipping_cents).toBeNull();
  });
  it('Händler außerhalb der EU ohne Einfuhrkosten zählt weiterhin nicht', () => {
    const t = computeTotal({ price_minor: 5000, currency: 'EUR', vat_included: null, shipping_minor_de: null, merchant_country: 'US', shipping_rule: null, duties_included: false, fx: null });
    expect(t.status).toBe('einfuhrkosten_unbekannt');
    expect(t.total_cents).toBeNull();
  });
  it('Angebot nur mit fehlenden Versandkosten ist für Tiefstpreise zugelassen', () => {
    const r = evaluatePage(ZALANDO_GROUP, 'https://www.zalando.de/adidas-originals-samba-sneaker-low-ad115o03m-a11.html', officialCtx(target('SAMBA OG', 'adidas Originals', '42', 'footwear white/core black/clear granit/weiß')));
    expect(eligibility({ offer: r, allowedConditions: ['neu', 'neu_reduziert'] }).ok).toBe(true);
  });
});
