import { describe, expect, it } from 'vitest';
import { isLikelyShopUrl, NO_PRICE_ERROR, runOutcome } from '../src/engine/queries';

describe('Laufergebnis zählt nur echte Preise', () => {
  it('ohne einen einzigen echten Preis ist der Lauf nicht abgeschlossen', () => {
    expect(runOutcome(1, 0, 0)).toEqual({ status: 'fehlgeschlagen', error: NO_PRICE_ERROR });
  });
  it('mit echtem Preis für alle Produkte ist der Lauf abgeschlossen', () => {
    expect(runOutcome(2, 0, 2)).toEqual({ status: 'erfolgreich', error: null });
  });
  it('mit echtem Preis nur für einen Teil ist der Lauf teilweise abgeschlossen', () => {
    expect(runOutcome(3, 0, 1)).toEqual({ status: 'teilweise', error: '2 Produkt(e) ohne echten Preis' });
    expect(runOutcome(3, 1, 2)).toEqual({ status: 'teilweise', error: '1 Produkt(e) mit Fehlern' });
  });
  it('nur technische Fehler werden als solche gemeldet', () => {
    expect(runOutcome(2, 2, 0)).toEqual({ status: 'fehlgeschlagen', error: '2 Produkt(e) mit technischen Fehlern' });
  });
});

describe('Nicht-Shops werden aussortiert', () => {
  it('Firmen- und Suchdienstseiten sind keine Shops', () => {
    for (const u of ['https://tracxn.com/d/companies/ysl/abc', 'https://www.tavily.com/blog/x', 'https://www.crunchbase.com/organization/ysl', 'https://de.linkedin.com/company/ysl', 'https://www.example-shop.de/company/about'])
      expect(isLikelyShopUrl(u)).toBe(false);
  });
  it('echte Produktseiten bleiben erhalten', () => {
    expect(isLikelyShopUrl('https://www.saksfifthavenue.com/product/saint-laurent-cassandre-belt-0400012345.html')).toBe(true);
  });
});
