// Berechnung des tatsächlich zu zahlenden Gesamtpreises bei Lieferung nach Deutschland.
// Grundsatz: Ist ein Pflichtbestandteil unbekannt, gilt das Angebot als UNVOLLSTÄNDIG – es wird nicht geschätzt.

import type { FxInfo, OfferStatus, PriceComponents } from './types';
import { convertToEurCents } from './money';

export const EU_COUNTRIES = ['AT', 'BE', 'BG', 'CY', 'CZ', 'DE', 'DK', 'EE', 'ES', 'FI', 'FR', 'GR', 'HR', 'HU', 'IE', 'IT', 'LT', 'LU', 'LV', 'MT', 'NL', 'PL', 'PT', 'RO', 'SE', 'SI', 'SK'];

const TLD_COUNTRY: Record<string, string> = { de: 'DE', at: 'AT', fr: 'FR', it: 'IT', es: 'ES', nl: 'NL', be: 'BE', pl: 'PL', dk: 'DK', se: 'SE', fi: 'FI', ie: 'IE', pt: 'PT', cz: 'CZ', lu: 'LU', gr: 'GR', ch: 'CH', uk: 'GB', us: 'US', jp: 'JP', ca: 'CA', au: 'AU', no: 'NO' };

export function countryFromDomain(domain: string): string | null {
  const tld = domain.toLowerCase().split('.').pop() ?? '';
  return TLD_COUNTRY[tld] ?? null;
}

export interface ShippingRule { flat_cents: number; free_from_cents: number | null }

export interface TotalInput {
  price_minor: number;                // Produktpreis in Originalwährung
  currency: string;
  vat_included: boolean | null;       // laut Seite; null = nicht angegeben (bei EU-Endkundenpreisen üblich: inkl.)
  shipping_minor_de: number | null;   // Versand nach DE aus strukturierten Daten (Originalwährung)
  merchant_country: string | null;
  shipping_rule: ShippingRule | null; // manuell hinterlegte Versandregel (EUR)
  duties_included: boolean;           // Händler liefert nachweislich verzollt (DDP)
  fx: FxInfo | null;                  // nötig bei Fremdwährung
}

export interface TotalResult {
  components: PriceComponents | null;
  total_cents: number | null;
  complete: boolean;
  status: OfferStatus;               // 'bestaetigt' oder Grund der Unvollständigkeit
  original_total_minor: number | null;
}

export function computeTotal(i: TotalInput): TotalResult {
  const notes: string[] = [];
  const cur = i.currency.toUpperCase();
  if (cur !== 'EUR' && !i.fx) {
    return { components: null, total_cents: null, complete: false, status: 'preis_unklar', original_total_minor: null };
  }
  const toEur = (minor: number) => (cur === 'EUR' ? minor : convertToEurCents(minor, cur, i.fx!.rate));
  const item = toEur(i.price_minor);

  // Versand
  let shipping: number | null = null;
  let shippingOrigMinor: number | null = null;
  if (i.shipping_minor_de !== null) {
    shipping = toEur(i.shipping_minor_de);
    shippingOrigMinor = i.shipping_minor_de;
    notes.push(i.shipping_minor_de === 0 ? 'Versand nach Deutschland kostenlos (laut Produktseite)' : 'Versandkosten nach Deutschland laut Produktseite');
  } else if (i.shipping_rule) {
    const free = i.shipping_rule.free_from_cents !== null && item >= i.shipping_rule.free_from_cents;
    shipping = free ? 0 : i.shipping_rule.flat_cents;
    notes.push(free ? 'Versandkostenfrei laut Ihrer hinterlegten Versandregel' : 'Versandkosten laut Ihrer hinterlegten Versandregel');
  }

  // Steuern und Einfuhrabgaben
  const country = i.merchant_country?.toUpperCase() ?? null;
  let tax: number | null = 0;
  let duty: number | null = 0;
  const fees: number | null = 0;
  let status: OfferStatus = 'bestaetigt';
  if (country && EU_COUNTRIES.includes(country)) {
    if (i.vat_included === false) {
      tax = null; status = 'preis_unklar';
      notes.push('Preis laut Seite ohne Mehrwertsteuer – Endpreis unklar');
    } else {
      notes.push('Händler in der EU: keine Einfuhrabgaben; Mehrwertsteuer im Preis enthalten');
    }
  } else if (i.duties_included) {
    notes.push('Händler liefert laut Ihrer Bestätigung verzollt (DDP): Zoll und Einfuhrumsatzsteuer im Preis enthalten');
  } else {
    tax = null; duty = null; status = 'einfuhrkosten_unbekannt';
    notes.push(country ? `Händler außerhalb der EU (${country}): Einfuhrumsatzsteuer (19 %), Zoll (seit 01.07.2026 mind. 3 € pro Warenposition bis 150 €) und Gebühren des Paketdienstes können anfallen` : 'Sitz des Händlers unbekannt – Einfuhrabgaben können nicht ausgeschlossen werden');
  }
  // Versandkosten nicht angegeben: Der Artikelpreis aus dem Shop zählt trotzdem als echter Preis,
  // wird aber überall als „zzgl. Versand“ gekennzeichnet (nichts wird geschätzt).
  const shippingUnknown = shipping === null && status === 'bestaetigt';
  if (shippingUnknown) notes.push('Versandkosten auf der Shop-Seite nicht angegeben – Preis zzgl. Versand');

  const components: PriceComponents = {
    item_cents: item, shipping_cents: shipping, tax_cents: tax, duty_cents: duty, fees_cents: fees,
    vat_included: i.vat_included, notes,
  };
  const complete = status === 'bestaetigt' && shipping !== null && tax !== null && duty !== null && fees !== null;
  const total = complete ? item + shipping! + tax! + duty! + fees! : shippingUnknown ? item + tax! + duty! + fees! : null;
  const original_total_minor = complete ? i.price_minor + (shippingOrigMinor ?? (cur === 'EUR' ? shipping! : 0)) : shippingUnknown ? i.price_minor : null;
  return { components, total_cents: total, complete, status, original_total_minor };
}
