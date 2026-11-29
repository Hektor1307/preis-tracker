// Gemeinsame Typen für Worker (Cloudflare), Engine (GitHub Actions) und Frontend.

export type ProductStatus = 'active' | 'paused' | 'archived';

/** Artikelzustände. Nur neu, neu_reduziert, outlet und bware sind standardmäßig erlaubt. */
export type Condition =
  | 'neu'
  | 'neu_reduziert'
  | 'outlet'
  | 'bware'
  | 'generalueberholt'
  | 'gebraucht'
  | 'defekt'
  | 'unklar';

export const DEFAULT_ALLOWED_CONDITIONS: Condition[] = ['neu', 'neu_reduziert', 'outlet', 'bware'];

export const CONDITION_LABELS: Record<Condition, string> = {
  neu: 'Neuware',
  neu_reduziert: 'Reduzierte Neuware',
  outlet: 'Outlet-Ware',
  bware: 'B-Ware',
  generalueberholt: 'Generalüberholt',
  gebraucht: 'Gebraucht',
  defekt: 'Defekt',
  unklar: 'Zustand unklar',
};

export type Availability = 'verfuegbar' | 'ausverkauft' | 'vorbestellbar' | 'unbekannt';

export type TrustLevel = 'vertrauenswuerdig' | 'wahrscheinlich' | 'nicht_pruefbar' | 'verdaechtig' | 'unbekannt';

export const TRUST_LABELS: Record<TrustLevel, string> = {
  vertrauenswuerdig: 'Vertrauenswürdiger Händler',
  wahrscheinlich: 'Wahrscheinlich vertrauenswürdig',
  nicht_pruefbar: 'Nicht ausreichend überprüfbar',
  verdaechtig: 'Verdächtiger Händler',
  unbekannt: 'Noch nicht bewertet',
};

/** Nur diese Stufen dürfen in den Preisvergleich und in Benachrichtigungen eingehen. */
export const TRUSTED_LEVELS: TrustLevel[] = ['vertrauenswuerdig', 'wahrscheinlich'];

export type Series = 'offiziell' | 'alternativ';

/**
 * Ergebnisstatus einer einzelnen Angebotsprüfung. Jeder Status ist eine eigene,
 * für die Benutzeroberfläche unterscheidbare Situation.
 */
export type OfferStatus =
  | 'bestaetigt'                 // Produkt erfolgreich gefunden, Gesamtpreis vollständig bestimmt
  | 'ausverkauft'
  | 'seite_nicht_verfuegbar'
  | 'groesse_nicht_verfuegbar'
  | 'farbe_nicht_verfuegbar'
  | 'keine_lieferung_de'
  | 'preis_unklar'
  | 'versand_unbekannt'
  | 'einfuhrkosten_unbekannt'
  | 'haendler_nicht_pruefbar'
  | 'haendler_verdaechtig'
  | 'haendler_gesperrt'
  | 'uebereinstimmung_unsicher'
  | 'kein_treffer'
  | 'zustand_nicht_erlaubt'
  | 'nicht_erreichbar'
  | 'blockiert'
  | 'api_limit'
  | 'fehler';

export const OFFER_STATUS_LABELS: Record<OfferStatus, string> = {
  bestaetigt: 'Preis bestätigt',
  ausverkauft: 'Ausverkauft',
  seite_nicht_verfuegbar: 'Produktseite nicht mehr verfügbar',
  groesse_nicht_verfuegbar: 'Gewünschte Größe nicht verfügbar',
  farbe_nicht_verfuegbar: 'Gewünschte Farbe nicht verfügbar',
  keine_lieferung_de: 'Keine Lieferung nach Deutschland',
  preis_unklar: 'Preis nicht eindeutig bestimmbar',
  versand_unbekannt: 'Versandkosten unbekannt',
  einfuhrkosten_unbekannt: 'Einfuhrkosten unbekannt',
  haendler_nicht_pruefbar: 'Händler nicht ausreichend überprüfbar',
  haendler_verdaechtig: 'Händler verdächtig',
  haendler_gesperrt: 'Händler auf Sperrliste',
  uebereinstimmung_unsicher: 'Produktübereinstimmung nicht ausreichend sicher',
  kein_treffer: 'Kein passendes Produkt',
  zustand_nicht_erlaubt: 'Artikelzustand nicht erlaubt',
  nicht_erreichbar: 'Website vorübergehend nicht erreichbar',
  blockiert: 'Automatisierte Abfrage nicht erlaubt oder blockiert',
  api_limit: 'API-Limit erreicht',
  fehler: 'Technischer Fehler',
};

export interface PriceComponents {
  item_cents: number;          // Produktpreis in EUR-Cent (inkl. enthaltener MwSt.)
  shipping_cents: number | null; // null = unbekannt
  tax_cents: number | null;    // zusätzlich anfallende Steuern (z. B. Einfuhrumsatzsteuer); null = unbekannt
  duty_cents: number | null;   // Zoll; null = unbekannt
  fees_cents: number | null;   // sonstige Pflichtgebühren; null = unbekannt
  vat_included: boolean | null;
  notes: string[];
}

export interface FxInfo {
  currency: string;
  rate: string;      // 1 EUR = rate Fremdwährung
  date: string;
  source: string;
}

export interface MatchResult {
  score: number;                 // 0..100
  level: 'sicher' | 'unsicher' | 'kein_treffer';
  reasons: { points: number; text: string }[];
  hard_reject?: string;          // Ausschlussgrund
}

export interface TrustResult {
  level: TrustLevel;
  score: number | null;
  reasons: { points: number; text: string }[];
  source: 'automatisch' | 'manuell' | 'liste' | 'kuratiert';
}

export interface EvaluatedOffer {
  url: string;
  domain: string;
  merchant_name: string;
  series: Series;
  source: string;                // z. B. 'offizielle_seite', 'bekannt', 'suche:tavily', 'manuell'
  status: OfferStatus;
  status_detail?: string;
  condition: Condition;
  condition_note?: string;
  availability: Availability;
  original_currency: string;
  original_price_minor: number | null;    // Produktpreis in Originalwährung (kleinste Einheit)
  original_total_minor: number | null;
  fx: FxInfo | null;
  components: PriceComponents | null;
  total_cents: number | null;            // null = nicht vollständig berechenbar
  complete: boolean;                      // alle Pflichtkosten bekannt
  match: MatchResult;
  trust: TrustResult;
  merchant_country?: string;
  checked_at: string;
  special_conditions?: string[];          // z. B. Mitgliedspreis -> nicht im regulären Vergleich
  extracted?: { name?: string; color?: string; size?: string; gtin?: string; mpn?: string; sku?: string };
}

export interface ProductRecord {
  id: string;
  status: ProductStatus;
  official_url: string;
  name: string;
  brand: string | null;
  model: string | null;
  description: string | null;
  mpn: string | null;
  sku: string | null;
  gtin: string | null;
  category: string;
  image_url: string | null;
  official_price_cents: number | null;
  official_regular_price_cents: number | null;
  official_currency: string | null;
  alt_names: string[];
  extra_links: string[];
  notes: string | null;
  allowed_conditions: Condition[];
  notify: boolean;
  current_variant_id: string | null;
  created_at: string;
  updated_at: string;
  archived_at: string | null;
  is_test: boolean;
}

export interface VariantRecord {
  id: string;
  product_id: string;
  size: string | null;
  size_system: string | null;
  color: string | null;
  color_code: string | null;
  material: string | null;
  fit: string | null;
  gtin: string | null;
  mpn: string | null;
  attributes: Record<string, string>;
  label: string;
  created_at: string;
  retired_at: string | null;
}

export interface DailyPriceRow {
  product_id: string;
  variant_id: string;
  day: string;
  series: Series;
  observed_at: string;
  merchant_name: string;
  merchant_domain: string;
  offer_url: string;
  condition: Condition;
  condition_note: string | null;
  availability: Availability;
  item_cents: number;
  shipping_cents: number;
  tax_cents: number;
  duty_cents: number;
  fees_cents: number;
  total_cents: number;
  original_currency: string;
  original_total_minor: number;
  fx_rate: string | null;
  fx_date: string | null;
  fx_source: string | null;
  verification: string;
  match_info: string;
  trust_info: string;
  run_id: string | null;
  is_test: number;
}

export const CATEGORIES: Record<string, string> = {
  kleidung: 'Kleidung',
  schuhe: 'Schuhe',
  designer: 'Designerartikel',
  accessoires: 'Accessoires',
  elektronik: 'Elektronik',
  haushalt: 'Haushalt',
  garten: 'Garten',
  sonstiges: 'Sonstiges',
};
