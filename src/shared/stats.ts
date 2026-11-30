// Kennzahlen je Produkt aus der Tagespreis-Historie (fehlende Werte sind keine 0).
import { bestOfDay } from './lows';

/** Kompakte Zeile: [Tag, offiziell, alternativ, Händler alt, Zustand alt, Zustand offiziell, Händler offiziell] */
// [Tag, offiziell, alternativ, Händler(alt), Zustand(alt), Zustand(off), Händler(off), offiziell zzgl. Versand (1/0), alternativ zzgl. Versand (1/0)]
export type SeriesRow = [string, number | null, number | null, string | null, string | null, string | null, string | null, (0 | 1)?, (0 | 1)?];
export type SeriesKey = 'best' | 'offiziell' | 'alternativ';

export function valueOf(row: SeriesRow, key: SeriesKey): number | null {
  if (key === 'offiziell') return row[1];
  if (key === 'alternativ') return row[2];
  return bestOfDay({ offiziell: row[1], alternativ: row[2] }).value;
}

export interface ProductStats {
  days: number;
  current: number | null;
  currentDay: string | null;
  currentLimited: boolean;          // nur eine der beiden Preisreihen verfügbar
  currentFromAlt: boolean;
  currentMerchant: string | null;
  currentCondition: string | null;
  official: number | null;
  officialDay: string | null;
  alternative: number | null;
  alternativeDay: string | null;
  alternativeMerchant: string | null;
  low: number | null;
  lowDay: string | null;
  lowCondition: string | null;
  high: number | null;
  avg: number | null;
  first: number | null;
  firstDay: string | null;
  changeVsPrev: number | null;
  savingVsOfficial: number | null;
  savingVsOfficialPct: number | null;
  savingVsFirst: number | null;
  savingVsFirstPct: number | null;
  isNewLow: boolean;                // aktueller Wert ist neuer historischer Tiefstpreis (strikt niedriger als alle früheren)
}

export function productStats(rows: SeriesRow[] = []): ProductStats {
  const sorted = [...rows].sort((a, b) => a[0].localeCompare(b[0]));
  const best = sorted.map((r) => ({ day: r[0], ...bestOfDay({ offiziell: r[1], alternativ: r[2] }), row: r })).filter((x) => x.value !== null) as { day: string; value: number; limited: boolean; row: SeriesRow }[];
  const s: ProductStats = {
    days: best.length, current: null, currentDay: null, currentLimited: false, currentFromAlt: false, currentMerchant: null, currentCondition: null,
    official: null, officialDay: null, alternative: null, alternativeDay: null, alternativeMerchant: null,
    low: null, lowDay: null, lowCondition: null, high: null, avg: null, first: null, firstDay: null, changeVsPrev: null,
    savingVsOfficial: null, savingVsOfficialPct: null, savingVsFirst: null, savingVsFirstPct: null, isNewLow: false,
  };
  for (const r of sorted) {
    if (r[1] !== null) { s.official = r[1]; s.officialDay = r[0]; }
    if (r[2] !== null) { s.alternative = r[2]; s.alternativeDay = r[0]; s.alternativeMerchant = r[3]; }
  }
  if (best.length === 0) return s;
  const last = best[best.length - 1];
  s.current = last.value; s.currentDay = last.day; s.currentLimited = last.limited;
  s.currentFromAlt = last.row[2] !== null && last.row[2] === last.value && (last.row[1] === null || last.row[2] < last.row[1]);
  s.currentMerchant = s.currentFromAlt ? last.row[3] : last.row[6];
  s.currentCondition = s.currentFromAlt ? last.row[4] : last.row[5];
  let low = Infinity; let high = -Infinity; let sum = 0;
  for (const b of best) {
    if (b.value < low) { low = b.value; s.lowDay = b.day; s.lowCondition = b.row[2] === b.value && (b.row[1] === null || b.row[2] < b.row[1]) ? b.row[4] : b.row[5]; }
    if (b.value > high) high = b.value;
    sum += b.value;
  }
  s.low = low; s.high = high; s.avg = Math.round(sum / best.length);
  s.first = best[0].value; s.firstDay = best[0].day;
  if (best.length >= 2) {
    s.changeVsPrev = last.value - best[best.length - 2].value;
    const prevLow = Math.min(...best.slice(0, -1).map((b) => b.value));
    s.isNewLow = last.value < prevLow;
  }
  const lastOfficial = last.row[1];
  if (lastOfficial !== null) { s.savingVsOfficial = lastOfficial - last.value; s.savingVsOfficialPct = lastOfficial > 0 ? s.savingVsOfficial / lastOfficial : null; }
  s.savingVsFirst = s.first - last.value;
  s.savingVsFirstPct = s.first > 0 ? s.savingVsFirst / s.first : null;
  return s;
}
