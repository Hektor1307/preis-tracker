// Geldbeträge werden ausschließlich als ganzzahlige Cent-Werte verarbeitet.

/** Anzahl Nachkommastellen je Währung (ISO 4217). */
const MINOR_DIGITS: Record<string, number> = { JPY: 0, KRW: 0, HUF: 2, ISK: 0, CLP: 0, VND: 0, TWD: 2, BHD: 3, KWD: 3, OMR: 3, JOD: 3, TND: 3 };

export function minorDigits(currency: string): number {
  return MINOR_DIGITS[currency.toUpperCase()] ?? 2;
}

/**
 * Wandelt einen Preis-Wert (Zahl oder Text in deutschem/englischem Format) in die kleinste
 * Währungseinheit um. Gibt null zurück, wenn der Wert nicht eindeutig ist.
 * Beispiele: "1.299,00" -> 129900, "1,299.00" -> 129900, "379" -> 37900, 49.9 -> 4990
 */
export function parseAmountToMinor(value: unknown, currency = 'EUR'): number | null {
  const digits = minorDigits(currency);
  if (typeof value === 'number') {
    if (!Number.isFinite(value) || value <= 0) return null;
    return Math.round(value * 10 ** digits);
  }
  if (typeof value !== 'string') return null;
  let s = value.trim().replace(/ |\s/g, '');
  s = s.replace(/[€$£¥]|EUR|USD|GBP|CHF|JPY|SEK|DKK|NOK|PLN|CZK/gi, '');
  if (!s || !/^[0-9.,'’-]+$/.test(s)) return null;
  s = s.replace(/['’]/g, '');
  if (s.endsWith(',-') || s.endsWith('.-')) s = s.slice(0, -2);
  if (s.includes('-')) return null;
  const lastComma = s.lastIndexOf(',');
  const lastDot = s.lastIndexOf('.');
  let intPart: string;
  let fracPart = '';
  if (lastComma >= 0 && lastDot >= 0) {
    const decSep = lastComma > lastDot ? ',' : '.';
    const thouSep = decSep === ',' ? '.' : ',';
    const [i, f = ''] = s.split(decSep);
    intPart = i.split(thouSep).join('');
    fracPart = f;
    if (s.split(decSep).length > 2) return null;
  } else if (lastComma >= 0 || lastDot >= 0) {
    const sep = lastComma >= 0 ? ',' : '.';
    const parts = s.split(sep);
    if (parts.length > 2) {
      // Mehrere gleiche Trenner -> Tausendertrenner (z. B. 1.299.000)
      if (parts.slice(1).every((p) => p.length === 3)) intPart = parts.join('');
      else return null;
    } else if (parts[1].length === 3 && digits !== 3) {
      // "1.299" oder "1,299" -> mehrdeutig; als Tausender interpretieren nur wenn Ganzzahlteil 1-3 Stellen hat
      intPart = parts.join('');
    } else {
      intPart = parts[0];
      fracPart = parts[1];
    }
  } else {
    intPart = s;
  }
  if (!/^\d+$/.test(intPart || '0') || (fracPart && !/^\d+$/.test(fracPart))) return null;
  if (fracPart.length > digits) {
    // mehr Nachkommastellen als die Währung kennt: runden
    const n = Number(`${intPart || '0'}.${fracPart}`);
    return n > 0 ? Math.round(n * 10 ** digits) : null;
  }
  const minor = Number(intPart || '0') * 10 ** digits + Number((fracPart || '').padEnd(digits, '0') || '0');
  return minor > 0 ? minor : null;
}

/** Formatiert Cent-Beträge im deutschen Format, z. B. 37900 -> "379,00 €". null -> "–" */
export function formatEuro(cents: number | null | undefined): string {
  if (cents === null || cents === undefined || !Number.isFinite(cents)) return '–';
  return new Intl.NumberFormat('de-DE', { style: 'currency', currency: 'EUR' }).format(cents / 100);
}

export function formatMoney(minor: number | null | undefined, currency: string): string {
  if (minor === null || minor === undefined) return '–';
  const d = minorDigits(currency);
  try {
    return new Intl.NumberFormat('de-DE', { style: 'currency', currency }).format(minor / 10 ** d);
  } catch {
    return `${(minor / 10 ** d).toFixed(d)} ${currency}`;
  }
}

export function formatPercent(value: number | null | undefined, digits = 1): string {
  if (value === null || value === undefined || !Number.isFinite(value)) return '–';
  return new Intl.NumberFormat('de-DE', { style: 'percent', minimumFractionDigits: digits, maximumFractionDigits: digits }).format(value);
}

/**
 * Rechnet einen Betrag in Fremdwährung (kleinste Einheit) mit einem EZB-Kurs
 * (1 EUR = rate Fremdwährung) in Euro-Cent um. Exakte Dezimalrechnung über BigInt.
 */
export function convertToEurCents(minor: number, currency: string, rate: string): number {
  if (currency.toUpperCase() === 'EUR') return minor;
  const d = minorDigits(currency);
  const m = /^(\d+)(?:\.(\d+))?$/.exec(rate.trim());
  if (!m) throw new Error(`Ungültiger Wechselkurs: ${rate}`);
  const rateFrac = m[2] ?? '';
  const rateInt = BigInt(m[1] + rateFrac); // rate * 10^rateFrac.length
  const scale = 10n ** BigInt(rateFrac.length);
  // EUR-Cent = minor / 10^d / rate * 100 = minor * 100 * scale / (10^d * rateInt)
  const num = BigInt(minor) * 100n * scale;
  const den = 10n ** BigInt(d) * rateInt;
  if (den === 0n) throw new Error('Wechselkurs 0');
  // kaufmännisch runden
  return Number((num * 2n + den) / (2n * den));
}
