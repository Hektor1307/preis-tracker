import { describe, expect, it } from 'vitest';
import { convertToEurCents, formatEuro, parseAmountToMinor } from '../src/shared/money';
import { computeScale, heatCell, interpolateColor } from '../src/shared/heatmap';
import { bestOfDay, decideLow, eligibility, lowDedupeKey, pickBest, shouldReplaceDaily } from '../src/shared/lows';
import { isDue, localDay, nextScheduledRun, zonedToUtc } from '../src/shared/time';
import { checkPublicUrl, canonicalizeUrl } from '../src/shared/urlsafety';
import { isAllowedByRobots, parseRobots } from '../src/engine/robots';
import { computeTotal } from '../src/shared/totals';
import { isValidGtin, normSize, colorGroup } from '../src/shared/normalize';
import type { EvaluatedOffer } from '../src/shared/types';

describe('Geldbeträge (ganzzahlige Cent)', () => {
  it('parst deutsche und englische Formate', () => {
    expect(parseAmountToMinor('1.299,00')).toBe(129900);
    expect(parseAmountToMinor('1,299.00')).toBe(129900);
    expect(parseAmountToMinor('379')).toBe(37900);
    expect(parseAmountToMinor(49.9)).toBe(4990);
    expect(parseAmountToMinor('19,99 €')).toBe(1999);
    expect(parseAmountToMinor('0')).toBeNull();
    expect(parseAmountToMinor('')).toBeNull();
    expect(parseAmountToMinor('ab 10 - 20')).toBeNull();
    expect(parseAmountToMinor('12000', 'JPY')).toBe(12000);
  });
  it('formatiert deutsch', () => {
    expect(formatEuro(37900).replace(/ /g, ' ')).toBe('379,00 €');
    expect(formatEuro(null)).toBe('–');
  });
  it('rechnet Fremdwährungen exakt um (EZB-Kurs: 1 EUR = x)', () => {
    expect(convertToEurCents(10800, 'USD', '1.0800')).toBe(10000);
    expect(convertToEurCents(10000, 'CHF', '0.9412')).toBe(10625); // 100 CHF / 0.9412 = 106.247... -> 106,25 €
    expect(convertToEurCents(1_000_000, 'JPY', '162.50')).toBe(615385);
    expect(convertToEurCents(5000, 'EUR', '1')).toBe(5000);
  });
});

describe('Heatmap-Farbskala', () => {
  it('berechnet die Skala pro Produkt und ignoriert fehlende Werte', () => {
    const s = computeScale([40000, null, 38000, undefined, 42000]);
    expect(s).toMatchObject({ min: 38000, max: 42000, flat: false, count: 3 });
    expect(heatCell(38000, s).marker).toBe('▼');
    expect(heatCell(42000, s).marker).toBe('▲');
    expect(heatCell(null, s).label).toBe('Kein bestätigter Preis');
  });
  it('färbt bei neuem Tiefstpreis alle Zellen neu', () => {
    const before = computeScale([40000, 42000]);
    expect(heatCell(40000, before).label).toBe('Historischer Tiefstpreis');
    const after = computeScale([40000, 42000, 37900]);
    expect(heatCell(40000, after).label).not.toBe('Historischer Tiefstpreis');
    expect(heatCell(37900, after).label).toBe('Historischer Tiefstpreis');
  });
  it('neutral bei identischen Preisen', () => {
    const s = computeScale([100, 100, 100]);
    expect(s.flat).toBe(true);
    expect(heatCell(100, s).label).toBe('Bislang unverändert');
  });
  it('interpoliert kontinuierlich', () => {
    expect(interpolateColor(0)).toEqual([21, 128, 61]);
    expect(interpolateColor(1)).toEqual([220, 38, 38]);
    const mid = interpolateColor(0.125);
    expect(mid[0]).toBeGreaterThan(21);
    expect(mid[0]).toBeLessThan(134);
  });
  it('unterschiedliche Produkte haben unabhängige Skalen', () => {
    const a = computeScale([1000, 2000]);
    const b = computeScale([100000, 200000]);
    expect(heatCell(1000, a).marker).toBe('▼');
    expect(heatCell(100000, b).marker).toBe('▼');
  });
});

function offer(p: Partial<EvaluatedOffer>): EvaluatedOffer {
  return {
    url: 'https://shop.example/p', domain: 'shop.example', merchant_name: 'Shop', series: 'alternativ', source: 'test', status: 'bestaetigt',
    condition: 'neu', availability: 'verfuegbar', original_currency: 'EUR', original_price_minor: 1000, original_total_minor: 1000, fx: null,
    components: { item_cents: 1000, shipping_cents: 0, tax_cents: 0, duty_cents: 0, fees_cents: 0, vat_included: true, notes: [] },
    total_cents: 1000, complete: true, match: { score: 95, level: 'sicher', reasons: [] }, trust: { level: 'vertrauenswuerdig', score: 80, reasons: [], source: 'automatisch' },
    checked_at: '2026-11-29T07:00:00Z', ...p,
  };
}

describe('Tiefstpreis-Logik', () => {
  it('erster Preis ist nur Ausgangswert', () => expect(decideLow(null, 39900).kind).toBe('baseline'));
  it('auch 1 Cent weniger ist ein neuer Tiefstpreis', () => expect(decideLow(39900, 39899)).toEqual({ kind: 'new_low', previousLow: 39900, saving: 1 }));
  it('gleich hoher Tiefstpreis löst nichts aus', () => expect(decideLow(39900, 39900).kind).toBe('none'));
  it('höherer Preis löst nichts aus', () => expect(decideLow(39900, 40000).kind).toBe('none'));
  it('lehnt 0 oder Kommabeträge ab', () => { expect(() => decideLow(100, 0)).toThrow(); expect(() => decideLow(100, 10.5)).toThrow(); });
  it('Deduplizierungsschlüssel ist stabil', () => expect(lowDedupeKey('p', 'v', 100)).toBe(lowDedupeKey('p', 'v', 100)));
  it('niedriger Tagespreis wird nicht durch höheren ersetzt', () => {
    expect(shouldReplaceDaily(37900, 39900)).toBe(false);
    expect(shouldReplaceDaily(39900, 37900)).toBe(true);
    expect(shouldReplaceDaily(null, 39900)).toBe(true);
  });
  it('fehlende Werte zählen nicht als 0', () => {
    expect(bestOfDay({ offiziell: null, alternativ: null })).toEqual({ value: null, limited: true });
    expect(bestOfDay({ offiziell: 39900, alternativ: null })).toEqual({ value: 39900, limited: true });
    expect(bestOfDay({ offiziell: 39900, alternativ: 37900 })).toEqual({ value: 37900, limited: false });
  });
  it('schließt ungeeignete Angebote aus', () => {
    const allowed = ['neu', 'neu_reduziert', 'outlet', 'bware'] as const;
    expect(eligibility({ offer: offer({}), allowedConditions: [...allowed] }).ok).toBe(true);
    expect(eligibility({ offer: offer({ availability: 'ausverkauft' }), allowedConditions: [...allowed] }).ok).toBe(false);
    expect(eligibility({ offer: offer({ trust: { level: 'nicht_pruefbar', score: 40, reasons: [], source: 'automatisch' } }), allowedConditions: [...allowed] }).ok).toBe(false);
    expect(eligibility({ offer: offer({ complete: false, total_cents: null }), allowedConditions: [...allowed] }).ok).toBe(false);
    expect(eligibility({ offer: offer({ condition: 'gebraucht' }), allowedConditions: [...allowed] }).ok).toBe(false);
    expect(eligibility({ offer: offer({ condition: 'bware' }), allowedConditions: ['neu'] }).ok).toBe(false);
    expect(eligibility({ offer: offer({ match: { score: 70, level: 'unsicher', reasons: [] } }), allowedConditions: [...allowed] }).ok).toBe(false);
    expect(eligibility({ offer: offer({}), allowedConditions: [...allowed], listStatus: 'block' }).ok).toBe(false);
    expect(eligibility({ offer: offer({ special_conditions: ['Mitgliedspreis'] }), allowedConditions: [...allowed] }).ok).toBe(false);
  });
  it('wählt das günstigste Angebot, bei Gleichstand Neuware', () => {
    const a = offer({ total_cents: 1000, condition: 'bware', url: 'a' });
    const b = offer({ total_cents: 1000, condition: 'neu', url: 'b' });
    const c = offer({ total_cents: 1200, url: 'c' });
    expect(pickBest([a, b, c])?.url).toBe('b');
  });
});

describe('Zeit (Europe/Berlin, Sommer-/Winterzeit)', () => {
  it('08:00 Winterzeit = 07:00 UTC, Sommerzeit = 06:00 UTC', () => {
    expect(zonedToUtc('2026-01-15', '08:00').toISOString()).toBe('2026-01-15T07:00:00.000Z');
    expect(zonedToUtc('2026-07-15', '08:00').toISOString()).toBe('2026-07-15T06:00:00.000Z');
    expect(zonedToUtc('2026-03-29', '08:00').toISOString()).toBe('2026-03-29T06:00:00.000Z'); // Tag der Umstellung
  });
  it('Kalendertag in Berlin', () => {
    expect(localDay(new Date('2026-11-29T23:30:00Z'))).toBe('2026-11-30');
    expect(localDay(new Date('2026-07-01T21:59:00Z'))).toBe('2026-07-01');
  });
  it('Fälligkeit', () => {
    expect(isDue(new Date('2026-11-29T06:59:00Z'), '08:00')).toBe(false);
    expect(isDue(new Date('2026-11-29T07:07:00Z'), '08:00')).toBe(true);
    expect(nextScheduledRun(new Date('2026-11-29T10:00:00Z'), '08:00', 'Europe/Berlin', true).toISOString()).toBe('2026-11-30T07:00:00.000Z');
  });
});

describe('SSRF-Schutz', () => {
  it('blockiert interne Adressen', () => {
    for (const u of ['http://localhost/', 'http://127.0.0.1/', 'http://10.0.0.1/', 'http://192.168.1.1/', 'http://169.254.169.254/latest', 'http://[::1]/', 'http://2130706433/', 'file:///etc/passwd', 'https://user:pw@shop.example/', 'https://shop.example:8080/', 'http://intranet/'])
      expect(checkPublicUrl(u).ok, u).toBe(false);
    expect(checkPublicUrl('https://www.shop.example/produkt?id=1').ok).toBe(true);
  });
  it('entfernt Tracking-Parameter', () => {
    expect(canonicalizeUrl('https://shop.example/p?id=1&utm_source=x&gclid=y#a')).toBe('https://shop.example/p?id=1');
  });
});

describe('robots.txt', () => {
  const rules = parseRobots('User-agent: *\nDisallow: /checkout\nAllow: /checkout/info\n\nUser-agent: PreisTrackerBot\nDisallow: /privat\n');
  it('beachtet spezifische Gruppen', () => {
    expect(isAllowedByRobots(rules, 'PreisTrackerBot', '/privat/x')).toBe(false);
    expect(isAllowedByRobots(rules, 'PreisTrackerBot', '/checkout')).toBe(true); // eigene Gruppe gilt
    expect(isAllowedByRobots(rules, 'AndererBot', '/checkout')).toBe(false);
    expect(isAllowedByRobots(rules, 'AndererBot', '/checkout/info')).toBe(true);
  });
});

describe('Gesamtpreis', () => {
  it('EU-Händler mit Versand aus Produktdaten', () => {
    const r = computeTotal({ price_minor: 37900, currency: 'EUR', vat_included: null, shipping_minor_de: 495, merchant_country: 'IT', shipping_rule: null, duties_included: false, fx: null });
    expect(r).toMatchObject({ complete: true, total_cents: 38395, status: 'bestaetigt' });
  });
  it('Versand unbekannt -> Preis zzgl. Versand (unvollständig, aber echter Shop-Preis)', () => {
    const r = computeTotal({ price_minor: 37900, currency: 'EUR', vat_included: null, shipping_minor_de: null, merchant_country: 'DE', shipping_rule: null, duties_included: false, fx: null });
    expect(r).toMatchObject({ complete: false, total_cents: 37900, status: 'bestaetigt' });
    expect(r.components?.shipping_cents).toBeNull();
  });
  it('Versandregel des Händlers (frei ab Betrag)', () => {
    const r = computeTotal({ price_minor: 6000, currency: 'EUR', vat_included: null, shipping_minor_de: null, merchant_country: 'DE', shipping_rule: { flat_cents: 495, free_from_cents: 5000 }, duties_included: false, fx: null });
    expect(r.total_cents).toBe(6000);
    const r2 = computeTotal({ price_minor: 3000, currency: 'EUR', vat_included: null, shipping_minor_de: null, merchant_country: 'DE', shipping_rule: { flat_cents: 495, free_from_cents: 5000 }, duties_included: false, fx: null });
    expect(r2.total_cents).toBe(3495);
  });
  it('Nicht-EU ohne Verzollung -> Einfuhrkosten unbekannt', () => {
    const r = computeTotal({ price_minor: 30000, currency: 'USD', vat_included: null, shipping_minor_de: 2000, merchant_country: 'US', shipping_rule: null, duties_included: false, fx: { currency: 'USD', rate: '1.0500', date: '2026-11-27', source: 'EZB' } });
    expect(r).toMatchObject({ complete: false, status: 'einfuhrkosten_unbekannt', total_cents: null });
  });
  it('Nicht-EU verzollt (DDP) wird umgerechnet', () => {
    const r = computeTotal({ price_minor: 30000, currency: 'GBP', vat_included: true, shipping_minor_de: 1500, merchant_country: 'GB', shipping_rule: null, duties_included: true, fx: { currency: 'GBP', rate: '0.8500', date: '2026-11-27', source: 'EZB' } });
    expect(r.complete).toBe(true);
    expect(r.total_cents).toBe(convertToEurCents(30000, 'GBP', '0.8500') + convertToEurCents(1500, 'GBP', '0.8500'));
    expect(r.original_total_minor).toBe(31500);
  });
  it('Fremdwährung ohne Kurs -> Preis unklar', () => {
    const r = computeTotal({ price_minor: 30000, currency: 'CHF', vat_included: null, shipping_minor_de: 0, merchant_country: 'CH', shipping_rule: null, duties_included: true, fx: null });
    expect(r.status).toBe('preis_unklar');
  });
  it('Netto-Preis eines EU-Händlers wird nicht als Endpreis gewertet (keine doppelte/fehlende Steuer)', () => {
    const r = computeTotal({ price_minor: 30000, currency: 'EUR', vat_included: false, shipping_minor_de: 0, merchant_country: 'DE', shipping_rule: null, duties_included: false, fx: null });
    expect(r.complete).toBe(false);
  });
});

describe('Normalisierung', () => {
  it('GTIN-Prüfziffer', () => { expect(isValidGtin('4006381333931')).toBe(true); expect(isValidGtin('4006381333932')).toBe(false); });
  it('Größen und Farben', () => {
    expect(normSize('EU 42')).toBe('42'); expect(normSize('Medium')).toBe('M'); expect(normSize('Gr. 90 cm')).toBe('90');
    expect(colorGroup('Nero')).toBe('schwarz'); expect(colorGroup('Space Grey')).toBe('grau'); expect(colorGroup('Cognac')).toBe('braun');
  });
});

import { productStats, type SeriesRow } from '../src/shared/stats';
describe('Produktkennzahlen', () => {
  const rows: SeriesRow[] = [
    ['2026-11-25', 39900, null, null, null, 'neu', 'Marke'],
    ['2026-11-26', null, null, null, null, null, null],
    ['2026-11-27', 39900, 37900, 'Händler A', 'neu', 'neu', 'Marke'],
    ['2026-11-28', 41900, 38900, 'Händler B', 'bware', 'neu', 'Marke'],
  ];
  it('berechnet Tiefst-/Höchstpreis ohne fehlende Tage als 0 zu werten', () => {
    const s = productStats(rows);
    expect(s).toMatchObject({ low: 37900, lowDay: '2026-11-27', high: 39900, current: 38900, currentMerchant: 'Händler B', currentCondition: 'bware', first: 39900, changeVsPrev: 1000, savingVsOfficial: 3000, days: 3, isNewLow: false });
  });
  it('erkennt neuen Tiefstpreis nur bei strikt niedrigerem Wert', () => {
    expect(productStats([...rows, ['2026-11-29', 37900, null, null, null, 'neu', 'Marke']]).isNewLow).toBe(false);
    expect(productStats([...rows, ['2026-11-29', 37899, null, null, null, 'neu', 'Marke']]).isNewLow).toBe(true);
  });
});
