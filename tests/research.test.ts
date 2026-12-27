import { describe, expect, it } from 'vitest';
import { extractProduct } from '../src/shared/extract';
import { evaluatePage, type EvalContext, type MerchantInfo } from '../src/engine/evaluate';
import { scoreMatch, type MatchTarget } from '../src/shared/match';
import { scoreTrust, analyzeImprintText, type TrustSignals } from '../src/shared/trust';
import { OFFICIAL_BELT, retailerPage } from './fixtures/pages';

const target: MatchTarget = {
  brand: 'TESTMARKE', name: 'Ledergürtel Classic', model: 'TM-BELT-100', mpn: 'TM-BELT-100', sku: null, gtin: null, alt_names: ['Classic Leather Belt'],
  variant: { size: '90', color: 'Schwarz', color_code: null, material: null, fit: null, gtin: '4006381333931', mpn: null },
};
const trustedMerchant: MerchantInfo = {
  domain: 'haendler.example', name: 'Testhändler GmbH', country: 'DE', trust_level: 'vertrauenswuerdig', trust_score: 80, trust_reasons: [],
  manual_override: null, list_status: 'none', ships_to_de: 'ja', duties_included: false, shipping_rule: null, signals: null,
};
const ctx = (p: Partial<EvalContext> = {}): EvalContext => ({ target, series: 'alternativ', source: 'test', merchant: trustedMerchant, isOfficial: false, officialReferenceCents: 39900, fx: null, now: '2026-11-29T07:00:00Z', ...p });

describe('Produktdaten aus JSON-LD (Testdaten)', () => {
  it('extrahiert Produktgruppe mit Varianten', () => {
    const ex = extractProduct(OFFICIAL_BELT, 'https://shop.example/guertel');
    expect(ex.source).toBe('json-ld');
    expect(ex.name).toBe('Ledergürtel Classic');
    expect(ex.brand).toBe('TESTMARKE');
    expect(ex.description).toContain('&');
    expect(ex.variants).toHaveLength(3);
    expect(ex.variants[0]).toMatchObject({ size: '90', color: 'Schwarz', gtin: '4006381333931' });
    expect(ex.variants[0].offers[0].price_minor).toBe(39900);
    expect(ex.image).toBe('https://shop.example/img/belt.jpg');
  });
  it('offizielle Seite: richtige Variante, Versand nach DE kostenlos', () => {
    const r = evaluatePage(OFFICIAL_BELT, 'https://shop.example/de-de/guertel', ctx({ series: 'offiziell', isOfficial: true, merchant: null }));
    expect(r.status).toBe('bestaetigt');
    expect(r.total_cents).toBe(39900);
    expect(r.availability).toBe('verfuegbar');
    expect(r.extracted?.gtin).toBe('4006381333931');
  });
  it('offizielle Seite: gewünschte Größe ausverkauft', () => {
    const r = evaluatePage(OFFICIAL_BELT, 'https://shop.example/guertel', ctx({ series: 'offiziell', isOfficial: true, merchant: null, target: { ...target, variant: { ...target.variant, size: '95', gtin: null } } }));
    expect(r.status).toBe('ausverkauft');
  });
  it('offizielle Seite: Größe existiert nicht', () => {
    const r = evaluatePage(OFFICIAL_BELT, 'https://shop.example/guertel', ctx({ series: 'offiziell', isOfficial: true, merchant: null, target: { ...target, variant: { ...target.variant, size: '110', gtin: null } } }));
    expect(r.status).toBe('groesse_nicht_verfuegbar');
  });
});

describe('Exakte Produktidentifikation', () => {
  it('erkennt exakt passendes Angebot (GTIN der Variante)', () => {
    const html = retailerPage({ name: 'TESTMARKE Ledergürtel Classic Schwarz', gtin: '4006381333931', color: 'Schwarz', size: '90', price: '379.00', shippingDe: 0 });
    const r = evaluatePage(html, 'https://haendler.example/p/1', ctx());
    expect(r.match.level).toBe('sicher');
    expect(r.status).toBe('bestaetigt');
    expect(r.total_cents).toBe(37900);
  });
  it('schließt falsche Größe aus', () => {
    const html = retailerPage({ name: 'TESTMARKE Ledergürtel Classic Schwarz', sku: 'TM-BELT-100', color: 'Schwarz', size: '100', price: '299.00', shippingDe: 0 });
    const r = evaluatePage(html, 'https://haendler.example/p/2', ctx());
    expect(r.status).toBe('kein_treffer');
    expect(r.status_detail).toContain('Größe');
  });
  it('schließt falsche Farbe aus', () => {
    const html = retailerPage({ name: 'TESTMARKE Ledergürtel Classic', sku: 'TM-BELT-100', color: 'Braun', size: '90', price: '299.00', shippingDe: 0 });
    const r = evaluatePage(html, 'https://haendler.example/p/3', ctx());
    expect(r.status).toBe('kein_treffer');
    expect(r.status_detail).toContain('Farbe');
  });
  it('schließt abweichende GTIN (andere Variante) aus', () => {
    const html = retailerPage({ name: 'TESTMARKE Ledergürtel Classic Schwarz 95', gtin: '4006381333948', price: '299.00', shippingDe: 0 });
    expect(evaluatePage(html, 'https://haendler.example/p/4', ctx()).status).toBe('kein_treffer');
  });
  it('schließt ähnliches, aber nicht identisches Modell aus (Generation)', () => {
    const t: MatchTarget = { brand: 'TESTMARKE', name: 'Kopfhörer Pro 2', model: null, mpn: 'TMK-PRO2', sku: null, gtin: null, alt_names: [], variant: { size: null, color: null, color_code: null, material: null, fit: null, gtin: null, mpn: null } };
    expect(scoreMatch(t, { title: 'TESTMARKE Kopfhörer Pro 3', brand: 'TESTMARKE', gtin: null, mpn: null, sku: null, color: null, size: null, material: null }).level).toBe('kein_treffer');
    expect(scoreMatch(t, { title: 'TESTMARKE Kopfhörer Pro Max 2', brand: 'TESTMARKE', gtin: null, mpn: null, sku: null, color: null, size: null, material: null }).level).toBe('kein_treffer');
    expect(scoreMatch(t, { title: 'TESTMARKE Kopfhörer Pro 2 TMK-PRO2', brand: 'TESTMARKE', gtin: null, mpn: 'TMK-PRO2', sku: null, color: null, size: null, material: null }).level).toBe('sicher');
  });
  it('schließt Zubehör und Replikate aus', () => {
    expect(scoreMatch(target, { title: 'Hülle für TESTMARKE Ledergürtel Classic', brand: null, gtin: null, mpn: null, sku: null, color: null, size: null, material: null }).level).toBe('kein_treffer');
    expect(scoreMatch(target, { title: 'TESTMARKE Ledergürtel Classic Replica 1:1', brand: 'TESTMARKE', gtin: null, mpn: null, sku: null, color: null, size: null, material: null }).level).toBe('kein_treffer');
  });
  it('schließt andere Marke aus', () => {
    expect(scoreMatch(target, { title: 'Ledergürtel Classic', brand: 'ANDEREMARKE', gtin: null, mpn: null, sku: null, color: null, size: null, material: null }).level).toBe('kein_treffer');
  });
  it('ohne Produktkennung höchstens unbestätigter Treffer', () => {
    const m = scoreMatch(target, { title: 'TESTMARKE Ledergürtel Classic Schwarz 90', brand: 'TESTMARKE', gtin: null, mpn: null, sku: null, color: 'Schwarz', size: '90', material: null });
    expect(m.level).not.toBe('sicher');
  });
  it('schließt ausverkaufte Angebote aus', () => {
    const html = retailerPage({ name: 'TESTMARKE Ledergürtel Classic Schwarz', gtin: '4006381333931', price: '299.00', availability: 'OutOfStock', shippingDe: 0 });
    expect(evaluatePage(html, 'https://haendler.example/p/5', ctx()).status).toBe('ausverkauft');
  });
  it('nicht ausreichend überprüfte Händler zählen nicht als Bestpreis', () => {
    const html = retailerPage({ name: 'TESTMARKE Ledergürtel Classic Schwarz', gtin: '4006381333931', price: '349.00', shippingDe: 0 });
    const r = evaluatePage(html, 'https://unbekannt.example/p', ctx({ merchant: { ...trustedMerchant, trust_level: 'nicht_pruefbar', trust_score: 35 } }));
    expect(r.status).toBe('haendler_nicht_pruefbar');
  });
  it('auffällig billige Angebote werden als verdächtig markiert', () => {
    const html = retailerPage({ name: 'TESTMARKE Ledergürtel Classic Schwarz', gtin: '4006381333931', price: '99.00', shippingDe: 0 });
    const r = evaluatePage(html, 'https://haendler.example/p/6', ctx());
    expect(r.trust.level).toBe('verdaechtig');
    expect(r.status).toBe('haendler_verdaechtig');
  });
  it('Versandkosten unbekannt -> Preis zzgl. Versand, als unvollständig gekennzeichnet', () => {
    const html = retailerPage({ name: 'TESTMARKE Ledergürtel Classic Schwarz', gtin: '4006381333931', price: '359.00', shippingDe: null });
    const r = evaluatePage(html, 'https://haendler.example/p/7', ctx());
    expect(r.complete).toBe(false);
    expect(r.components?.shipping_cents).toBeNull();
    expect(r.total_cents).toBe(35900);
    expect(r.status_detail).toContain('zzgl. Versand');
  });
  it('Versandkosten werden addiert', () => {
    const html = retailerPage({ name: 'TESTMARKE Ledergürtel Classic Schwarz', gtin: '4006381333931', price: '359.00', shippingDe: 4.95 });
    expect(evaluatePage(html, 'https://haendler.example/p/8', ctx()).total_cents).toBe(36395);
  });
  it('internationale Preise werden mit EZB-Kurs umgerechnet (verzollt)', () => {
    const html = retailerPage({ name: 'TESTMARKE Ledergürtel Classic Schwarz', gtin: '4006381333931', price: '330.00', currency: 'GBP', shippingDe: 15 });
    const r = evaluatePage(html, 'https://uk.example/p', ctx({ merchant: { ...trustedMerchant, country: 'GB', duties_included: true }, fx: { date: '2026-11-27', rates: { GBP: '0.8400' }, source: 'EZB' } }));
    expect(r.status).toBe('bestaetigt');
    expect(r.total_cents).toBe(39286 + 1786);
    expect(r.fx?.rate).toBe('0.8400');
    expect(r.original_currency).toBe('GBP');
  });
  it('B-Ware und Outlet werden gekennzeichnet', () => {
    const html = retailerPage({ name: 'TESTMARKE Ledergürtel Classic Schwarz (B-Ware)', title: 'B-Ware: TESTMARKE Ledergürtel', gtin: '4006381333931', price: '320.00', shippingDe: 0 });
    const r = evaluatePage(html, 'https://haendler.example/b-ware/p', ctx());
    expect(r.condition).toBe('bware');
    expect(r.condition_note).toBeTruthy();
    const o = evaluatePage(retailerPage({ name: 'TESTMARKE Ledergürtel Classic Schwarz', gtin: '4006381333931', price: '330.00', shippingDe: 0 }), 'https://haendler.example/outlet/p', ctx());
    expect(o.condition).toBe('outlet');
  });
  it('gebrauchte Ware wird ausgeschlossen', () => {
    const html = retailerPage({ name: 'TESTMARKE Ledergürtel Classic Schwarz', gtin: '4006381333931', price: '200.00', condition: 'UsedCondition', shippingDe: 0 });
    const r = evaluatePage(html, 'https://haendler.example/p/9', ctx({ officialReferenceCents: null }));
    expect(r.condition).toBe('gebraucht');
  });
  it('Marktplatz-Drittverkäufer gelten als nicht überprüfbar', () => {
    const html = retailerPage({ name: 'TESTMARKE Ledergürtel Classic Schwarz', gtin: '4006381333931', price: '360.00', shippingDe: 0, seller: 'Irgendwer Handel' });
    const r = evaluatePage(html, 'https://marktplatz.example/p', ctx({ marketplace: true, merchant: { ...trustedMerchant, name: 'Marktplatz' } }));
    expect(r.trust.level).toBe('nicht_pruefbar');
    expect(r.status).toBe('haendler_nicht_pruefbar');
  });
});

describe('Händlerbewertung', () => {
  const base: TrustSignals = { domain: 'neu-shop.example', imprint_found: true, company_id_found: true, company_name: 'Neu Shop GmbH', address_found: true, email_found: true, phone_found: true, shipping_page_found: true, returns_page_found: true, domain_age_days: 3000, payment_methods: ['PayPal', 'Rechnung'], only_prepayment: false, price_anomaly: false, marketplace_third_party: false, marketplace_seller_name: null, counterfeit_hints: false, authorized_dealer: null, https: true, incomplete: false };
  it('gut dokumentierter alter Shop ist vertrauenswürdig', () => expect(scoreTrust(base).level).toBe('vertrauenswuerdig'));
  it('junge Domain ist verdächtig', () => expect(scoreTrust({ ...base, domain_age_days: 40 }).level).toBe('verdaechtig'));
  it('ohne Impressum und Kontakt nicht ausreichend überprüfbar/verdächtig', () => {
    const l = scoreTrust({ ...base, imprint_found: false, company_id_found: false, address_found: false, email_found: false, phone_found: false, returns_page_found: false, domain_age_days: null }).level;
    expect(['nicht_pruefbar', 'verdaechtig']).toContain(l);
  });
  it('Begründung ist nachvollziehbar', () => expect(scoreTrust(base).reasons.length).toBeGreaterThan(5));
  it('erkennt Impressumsangaben', () => {
    const a = analyzeImprintText('Impressum Musterhandel GmbH, Musterstraße 1, 10115 Berlin, Deutschland. Tel.: +49 30 1234567, E-Mail: info@musterhandel.example. Registergericht: Amtsgericht Berlin HRB 123456. USt-IdNr.: DE123456789');
    expect(a).toMatchObject({ company_id_found: true, address_found: true, email_found: true, phone_found: true, company_name: 'Musterhandel GmbH' });
  });
});

import { isLookalike, merchantKey } from '../src/engine/queries';
describe('verschiedene Händler', () => {
  it('Länderableger zählen als derselbe Händler', () => {
    expect(merchantKey('zalando.de')).toBe('zalando');
    expect(merchantKey('zalando.co.uk')).toBe('zalando');
    expect(merchantKey('icrush.de')).toBe('icrush');
  });
  it('ähnlich klingende Kopie-Domains werden erkannt', () => {
    expect(isLookalike('wearcainte', 'cainte')).toBe(true);
    expect(isLookalike('cainteprime', 'cainte')).toBe(true);
    expect(isLookalike('cainte', 'cainte')).toBe(false);
    expect(isLookalike('farfetch', 'ysl')).toBe(false);
  });
});

describe('Markennamen und Farbnamen bei anderen Händlern', () => {
  const v = { size: null, color: null, color_code: null, material: null, fit: null, gtin: null, mpn: null };
  it('„SAINT LAURENT“ beim Händler ist dieselbe Marke wie „SaintLaurent“', () => {
    const t: MatchTarget = { brand: 'SaintLaurent', name: 'Cassandre Vadim Gürtel aus Glattleder', model: null, mpn: '864585BOO0E1000', sku: null, gtin: null, alt_names: [], variant: v };
    const r = scoreMatch(t, { title: 'Cassandre Vadim Gürtel aus schwarzem Glattleder', brand: 'SAINT LAURENT', gtin: null, mpn: '864585BOO0E1000', sku: null, color: null, size: null, material: null });
    expect(r.level).not.toBe('kein_treffer');
  });
  it('„Polo Ralph Lauren“ ist dieselbe Marke wie „Ralph Lauren“, „classic stone/offwhite“ passt zu „Classic Stone“', () => {
    const t: MatchTarget = { brand: 'Ralph Lauren', name: 'Bedford Stretch Straight Fit Chino Pant', model: null, mpn: null, sku: null, gtin: null, alt_names: [], variant: { ...v, color: 'Classic Stone' } };
    const r = scoreMatch(t, { title: 'Bedford Stretch Straight Fit Chino Pant', brand: 'Polo Ralph Lauren', gtin: null, mpn: null, sku: null, color: 'classic stone/offwhite', size: null, material: null });
    expect(r.reasons.map((x) => x.text)).toContain('Farbe stimmt überein');
    expect(r.reasons.map((x) => x.text)).toContain('Marke stimmt überein');
  });
  it('eine wirklich andere Marke wird weiterhin ausgeschlossen', () => {
    const t: MatchTarget = { brand: 'YSL', name: 'Gürtel', model: null, mpn: null, sku: null, gtin: null, alt_names: [], variant: v };
    expect(scoreMatch(t, { title: 'Gürtel', brand: 'Gucci', gtin: null, mpn: null, sku: null, color: null, size: null, material: null }).level).toBe('kein_treffer');
  });
});

import { paceLimit } from '../src/engine/queries';
describe('Kontingent-Takt für die Nachsuche', () => {
  it('erlaubt bis heute nur den anteiligen Verbrauch', () => {
    expect(paceLimit(1000, new Date(2026, 11, 1))).toBe(32);
    expect(paceLimit(1000, new Date(2026, 11, 27))).toBe(870);
    expect(paceLimit(1000, new Date(2026, 11, 31))).toBe(1000);
  });
});

import { isStylightArticle, parseStylightArticle } from '../src/engine/stylight';
describe('Stylight als Händlerquelle', () => {
  it('erkennt nur erlaubte Artikelseiten', () => {
    expect(isStylightArticle('https://www.stylight.de/Artikel/polo-ralph-lauren/slim-fit-bedford-hose--004825c7/')).toBe(true);
    expect(isStylightArticle('https://www.stylight.de/go/42129588/')).toBe(false);
    expect(isStylightArticle('https://www.stylight.de/Artikel/x/y/?page=2')).toBe(false);
  });
  it('liest Händler aus dem JSON-LD, je Händler den niedrigsten Preis', () => {
    const ld = { '@context': 'https://schema.org', '@type': 'Product', name: 'Klassische Chino', offers: { '@type': 'AggregateOffer', lowPrice: 140, offers: [
      { '@type': 'Offer', price: 153, priceCurrency: 'EUR', seller: { '@type': 'Organization', name: 'Farfetch' } },
      { '@type': 'Offer', price: 140, priceCurrency: 'EUR', seller: { '@type': 'Organization', name: 'Farfetch' } },
      { '@type': 'Offer', price: 182.5, priceCurrency: 'EUR', seller: { '@type': 'Organization', name: 'Miinto' } },
    ] } };
    const html = `<script type="application/ld+json">{"@type":"Organization","name":"Stylight"}</script><script type="application/ld+json">${JSON.stringify(ld)}</script>`;
    const r = parseStylightArticle(html)!;
    expect(r.name).toBe('Klassische Chino');
    expect(r.sellers).toEqual([{ name: 'Farfetch', price: 140, currency: 'EUR' }, { name: 'Miinto', price: 182.5, currency: 'EUR' }]);
  });
});

import { merchantLink } from '../src/worker/ingest';
describe('Google-Shopping-Händlerlinks', () => {
  it('löst Google-Weiterleitungen auf und verwirft Google-Seiten', () => {
    expect(merchantLink('https://www.breuninger.com/de/p/123')).toBe('https://www.breuninger.com/de/p/123');
    expect(merchantLink('https://www.google.de/url?url=https%3A%2F%2Fwww.mytheresa.com%2Fde%2Fx.html&sa=t')).toBe('https://www.mytheresa.com/de/x.html');
    expect(merchantLink('https://www.google.com/shopping/product/123')).toBeNull();
    expect(merchantLink(undefined)).toBeNull();
  });
});

import { materialGroup, sizeInSku } from '../src/shared/normalize';
import { selectVariantOffer } from '../src/engine/evaluate';
describe('Größe aus Artikelnummer, Materialgruppen', () => {
  it('erkennt die Größe als eigenen Teil der Artikelnummer', () => {
    expect(sizeInSku('GTT-864585BOO0E1000-85_cm', '85')).toBe(true);
    expect(sizeInSku('864585BOO0E.1000.95', '85')).toBeNull();
    expect(sizeInSku('10087_DAN-864585BOO0E1000-85', '85 cm')).toBe(true);
    expect(sizeInSku('85-ABC', '85')).toBeNull(); // erster Teil ist die Artikelnummer selbst
    expect(sizeInSku('ABC-M', 'M')).toBeNull();
  });
  it('Glattleder und calfskin leather sind dasselbe Material', () => {
    expect(materialGroup('Glattleder')).toBe('leder');
    expect(materialGroup('100% calfskin leather (Bos Taurus)')).toBe('leder');
    expect(materialGroup('Baumwolle')).not.toBe('leder');
  });
  it('wählt bei Shopify-Varianten ohne Größenfeld die Variante mit der Größe in der Artikelnummer', () => {
    const off = (p: number, sku: string) => ({ price_minor: p, currency: 'EUR', regular_price_minor: null, availability_raw: 'InStock', condition_raw: null, seller: null, url: null, shipping: [], vat_included: null, price_type_raw: null, eligible_region: [], sku, gtin: null, size: null, color: null });
    const v = (sku: string, p: number) => ({ name: null, sku, mpn: null, gtin: null, color: null, size: null, material: null, url: null, offers: [off(p, sku)] });
    const ex: any = { variants: [v('864585BOO0E.1000.80', 50000), v('864585BOO0E.1000.85', 51000), v('864585BOO0E.1000.95', 52000)], offers: [], size: null, color: null };
    const sel = selectVariantOffer(ex, { size: '85', color: 'schwarz', color_code: null, gtin: null, mpn: null } as any);
    expect(sel.variantConfirmed).toBe(true);
    expect(sel.offer?.price_minor).toBe(51000);
  });
  it('nimmt nicht die im Link vorgewählte Variante, wenn eine andere die gewünschte Größe hat', () => {
    const off = (p: number, sku: string, url: string) => ({ price_minor: p, currency: 'EUR', regular_price_minor: null, availability_raw: 'InStock', condition_raw: null, seller: null, url, shipping: [], vat_included: null, price_type_raw: null, eligible_region: [], sku, gtin: null, size: null, color: null });
    const v = (sku: string, p: number, id: string) => ({ name: null, sku, mpn: null, gtin: null, color: null, size: null, material: null, url: `https://shop.example/p?variant=${id}`, offers: [off(p, sku, `https://shop.example/p?variant=${id}`)] });
    const ex: any = { variants: [v('864585BOO0E.1000.85', 49500, '1'), v('864585BOO0E.1000.95', 49500, '2')], offers: [], size: null, color: null };
    const sel = selectVariantOffer(ex, { size: '85', color: 'schwarz', color_code: null, gtin: null, mpn: null } as any, 'https://shop.example/p?variant=2');
    expect(sel.variant?.sku).toBe('864585BOO0E.1000.85');
  });
});

describe('YSL-Gürtel bei wananluxury (echter Fall vom 27.12.)', () => {
  it('gilt als sicherer Treffer: gleiche Artikelnummer, Leder, Größe 85 in der Variante', () => {
    const t: MatchTarget = { brand: 'SaintLaurent', name: 'CASSANDRE VADIM GÜRTEL AUS GLATTLEDER', model: null, mpn: '864585BOO0E1000', sku: null, gtin: null, alt_names: [],
      variant: { size: '85', color: 'schwarz', color_code: null, material: 'Glattleder', fit: null, gtin: null, mpn: null } };
    const r = scoreMatch(t, { title: 'Cassandre Vadim Belts Black', brand: 'Saint Laurent', gtin: null, mpn: '864585BOO0E1000', sku: 'GTT-864585BOO0E1000-85_cm', color: 'Black', size: null, material: '100% calfskin leather (Bos Taurus)' });
    expect(r.hard_reject).toBeUndefined();
    expect(r.level).toBe('sicher');
  });
});
