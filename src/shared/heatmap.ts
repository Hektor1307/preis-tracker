// Farbskala der Preis-Heatmap. Wird immer PRO PRODUKT und PRO PREISREIHE berechnet.

export interface ColorStop { pos: number; rgb: [number, number, number]; name: string }

/** Dunkelgrün (Tiefstpreis) → Hellgrün → Gelb → Orange → Rot (Höchstpreis). */
export const HEAT_STOPS: ColorStop[] = [
  { pos: 0, rgb: [21, 128, 61], name: 'dunkelgrün' },
  { pos: 0.25, rgb: [134, 239, 172], name: 'hellgrün' },
  { pos: 0.5, rgb: [253, 224, 71], name: 'gelb' },
  { pos: 0.75, rgb: [251, 146, 60], name: 'orange' },
  { pos: 1, rgb: [220, 38, 38], name: 'rot' },
];

export const NEUTRAL_COLOR = 'rgb(148, 163, 184)';

export interface HeatScale {
  min: number | null;
  max: number | null;
  /** true, wenn alle bestätigten Preise identisch sind */
  flat: boolean;
  count: number;
}

/** Berechnet Minimum/Maximum aus allen bestätigten (positiven) Werten. Fehlende Werte werden ignoriert. */
export function computeScale(values: (number | null | undefined)[]): HeatScale {
  let min: number | null = null;
  let max: number | null = null;
  let count = 0;
  for (const v of values) {
    if (v === null || v === undefined || !Number.isFinite(v) || v <= 0) continue;
    count++;
    if (min === null || v < min) min = v;
    if (max === null || v > max) max = v;
  }
  return { min, max, flat: count > 0 && min === max, count };
}

/** Relative Lage 0..1 eines Preises zwischen Tiefst- und Höchstpreis. null = keine Farbe. */
export function heatPosition(value: number | null | undefined, scale: HeatScale): number | null {
  if (value === null || value === undefined || value <= 0 || scale.min === null || scale.max === null) return null;
  if (scale.flat) return null;
  const p = (value - scale.min) / (scale.max - scale.min);
  return Math.min(1, Math.max(0, p));
}

/** Kontinuierliche Interpolation zwischen den Farbstufen. */
export function interpolateColor(pos: number): [number, number, number] {
  const p = Math.min(1, Math.max(0, pos));
  for (let i = 0; i < HEAT_STOPS.length - 1; i++) {
    const a = HEAT_STOPS[i];
    const b = HEAT_STOPS[i + 1];
    if (p >= a.pos && p <= b.pos) {
      const t = (p - a.pos) / (b.pos - a.pos);
      return [0, 1, 2].map((k) => Math.round(a.rgb[k] + (b.rgb[k] - a.rgb[k]) * t)) as [number, number, number];
    }
  }
  return HEAT_STOPS[HEAT_STOPS.length - 1].rgb;
}

export interface HeatCell {
  color: string;
  textColor: string;
  /** Symbol für Farbsehschwäche: ▼ Tiefstpreis, ▲ Höchstpreis, = unverändert */
  marker: '' | '▼' | '▲' | '=';
  label: string;
  position: number | null;
}

export function heatCell(value: number | null | undefined, scale: HeatScale): HeatCell {
  if (value === null || value === undefined || value <= 0) {
    return { color: 'transparent', textColor: 'inherit', marker: '', label: 'Kein bestätigter Preis', position: null };
  }
  if (scale.flat) {
    return { color: NEUTRAL_COLOR, textColor: '#0f172a', marker: '=', label: 'Bislang unverändert', position: null };
  }
  const pos = heatPosition(value, scale)!;
  const [r, g, b] = interpolateColor(pos);
  const luminance = (0.299 * r + 0.587 * g + 0.114 * b) / 255;
  const isMin = value === scale.min;
  const isMax = value === scale.max;
  return {
    color: `rgb(${r}, ${g}, ${b})`,
    textColor: luminance > 0.55 ? '#0f172a' : '#ffffff',
    marker: isMin ? '▼' : isMax ? '▲' : '',
    label: isMin ? 'Historischer Tiefstpreis' : isMax ? 'Historischer Höchstpreis' : pos <= 0.35 ? 'Günstig' : pos <= 0.65 ? 'Mittleres Preisniveau' : 'Vergleichsweise hoch',
    position: pos,
  };
}
