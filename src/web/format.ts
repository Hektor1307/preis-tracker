import { formatEuro, formatPercent } from '../shared/money';
import { formatDateDe } from '../shared/time';
import { CONDITION_LABELS, OFFER_STATUS_LABELS, TRUST_LABELS, CATEGORIES, type Condition, type OfferStatus, type TrustLevel } from '../shared/types';

export const euro = formatEuro;
export const pct = formatPercent;
export const date = (d: string | null | undefined) => formatDateDe(d);
export const dateTime = (d: string | null | undefined) => formatDateDe(d, true);
export const shortDay = (d: string) => { const [, m, dd] = d.split('-'); return `${dd}.${m}.`; };
export const weekday = (d: string) => new Intl.DateTimeFormat('de-DE', { weekday: 'short', timeZone: 'UTC' }).format(new Date(`${d}T12:00:00Z`));
export const condLabel = (c: string | null | undefined) => (c ? CONDITION_LABELS[c as Condition] ?? c : '–');
export const statusLabel = (s: string | null | undefined) => (s ? OFFER_STATUS_LABELS[s as OfferStatus] ?? s : '–');
export const trustLabel = (t: string | null | undefined) => (t ? TRUST_LABELS[t as TrustLevel] ?? t : '–');
export const catLabel = (c: string) => CATEGORIES[c] ?? c;

export function signedEuro(c: number | null | undefined): string {
  if (c === null || c === undefined) return '–';
  if (c === 0) return '±0,00 €';
  return (c > 0 ? '+' : '−') + euro(Math.abs(c));
}

export function relTime(iso: string | null | undefined): string {
  if (!iso) return '–';
  const diff = Date.now() - new Date(iso).getTime();
  const m = Math.round(diff / 60000);
  if (m < 1) return 'gerade eben';
  if (m < 60) return `vor ${m} Min.`;
  const h = Math.round(m / 60);
  if (h < 24) return `vor ${h} Std.`;
  return dateTime(iso);
}

export function hostOf(url: string): string { try { return new URL(url).hostname.replace(/^www\./, ''); } catch { return url; } }
