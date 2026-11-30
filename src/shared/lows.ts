// Kernlogik für Tagespreise und Tiefstpreis-Erkennung (rein, ohne Datenbank – gut testbar).

import type { Condition, EvaluatedOffer, TrustLevel } from './types';
import { TRUSTED_LEVELS } from './types';

export interface EligibilityInput {
  offer: EvaluatedOffer;
  allowedConditions: Condition[];
  listStatus?: 'none' | 'allow' | 'block';
}

/**
 * Darf dieses Angebot als bestätigter Preis in die Historie / den Vergleich eingehen?
 * Gibt einen Grund zurück, falls nicht.
 */
/** Alles bekannt außer den Versandkosten (Preis gilt „zzgl. Versand“). */
export function shippingOnlyUnknown(offer: Pick<EvaluatedOffer, 'components'>): boolean {
  const c = offer.components;
  return !!c && c.shipping_cents === null && c.tax_cents !== null && c.duty_cents !== null && c.fees_cents !== null;
}

export function eligibility({ offer, allowedConditions, listStatus = 'none' }: EligibilityInput): { ok: boolean; reason?: string } {
  if (listStatus === 'block') return { ok: false, reason: 'Händler auf Ihrer Sperrliste' };
  if (offer.status !== 'bestaetigt') return { ok: false, reason: `Status: ${offer.status}` };
  if (offer.total_cents === null || !Number.isInteger(offer.total_cents) || offer.total_cents <= 0) return { ok: false, reason: 'Kein vollständiger Gesamtpreis' };
  if (!offer.complete && !shippingOnlyUnknown(offer)) return { ok: false, reason: 'Gesamtpreis unvollständig berechnet' };
  if (offer.availability !== 'verfuegbar') return { ok: false, reason: 'Nicht verfügbar' };
  if (offer.match.level !== 'sicher') return { ok: false, reason: 'Produktübereinstimmung nicht sicher' };
  if (!allowedConditions.includes(offer.condition)) return { ok: false, reason: 'Artikelzustand nicht erlaubt' };
  if (offer.special_conditions && offer.special_conditions.length > 0) return { ok: false, reason: 'Nur unter besonderen Bedingungen' };
  const trust: TrustLevel = offer.trust.level;
  if (listStatus !== 'allow' && !TRUSTED_LEVELS.includes(trust)) return { ok: false, reason: 'Händler nicht ausreichend vertrauenswürdig' };
  return { ok: true };
}

/** Wählt aus berechtigten Angeboten das günstigste (bei Gleichstand: Neuware vor B-Ware, dann zuerst gefunden). */
export function pickBest(offers: EvaluatedOffer[]): EvaluatedOffer | null {
  const rank: Record<string, number> = { neu: 0, neu_reduziert: 0, outlet: 1, bware: 2 };
  let best: EvaluatedOffer | null = null;
  for (const o of offers) {
    if (o.total_cents === null) continue;
    if (!best || o.total_cents < best.total_cents! ||
      (o.total_cents === best.total_cents && (rank[o.condition] ?? 3) < (rank[best.condition] ?? 3))) best = o;
  }
  return best;
}

/**
 * Darf ein neuer Tagespreis den vorhandenen Eintrag desselben Tages ersetzen?
 * Ein niedrigerer gespeicherter Tagespreis wird nie durch einen höheren überschrieben.
 */
export function shouldReplaceDaily(existingTotal: number | null, newTotal: number): boolean {
  if (existingTotal === null) return true;
  return newTotal < existingTotal;
}

export type LowDecision =
  | { kind: 'baseline' }                         // erster bestätigter Preis – keine Benachrichtigung
  | { kind: 'new_low'; previousLow: number; saving: number }
  | { kind: 'none'; previousLow: number };

/**
 * Prüft, ob ein bestätigter Gesamtpreis einen neuen historischen Tiefstpreis darstellt.
 * previousLow = niedrigster bisher gespeicherter bestätigter Gesamtpreis (beide Preisreihen, gleiche Variante),
 * VOR dem Speichern des neuen Wertes ermittelt. Vergleich strikt in ganzen Cent.
 */
export function decideLow(previousLow: number | null, newTotal: number): LowDecision {
  if (!Number.isInteger(newTotal) || newTotal <= 0) throw new Error('Ungültiger Preis');
  if (previousLow === null) return { kind: 'baseline' };
  if (newTotal < previousLow) return { kind: 'new_low', previousLow, saving: previousLow - newTotal };
  return { kind: 'none', previousLow };
}

/** Eindeutiger Schlüssel gegen doppelte Benachrichtigungen. */
export function lowDedupeKey(productId: string, variantId: string, totalCents: number): string {
  return `tiefstpreis:${productId}:${variantId}:${totalCents}`;
}

export interface DayPoint { day: string; offiziell: number | null; alternativ: number | null }

/** Günstigster bestätigter Tagespreis = Minimum beider Reihen; fehlende Werte sind keine 0. */
export function bestOfDay(p: { offiziell: number | null; alternativ: number | null }): { value: number | null; limited: boolean } {
  const vals = [p.offiziell, p.alternativ].filter((v): v is number => typeof v === 'number' && v > 0);
  if (vals.length === 0) return { value: null, limited: true };
  return { value: Math.min(...vals), limited: vals.length === 1 };
}
