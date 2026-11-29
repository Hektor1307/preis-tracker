// Wechselkurse: offizielle Euro-Referenzkurse der Europäischen Zentralbank (täglich, kostenlos).
import type { FxInfo } from '../shared/types';

const ECB_URL = 'https://www.ecb.europa.eu/stats/eurofxref/eurofxref-daily.xml';

export interface FxTable { date: string; rates: Record<string, string>; source: string }

export function parseEcbXml(xml: string): FxTable {
  const date = /time=['"](\d{4}-\d{2}-\d{2})['"]/.exec(xml)?.[1];
  if (!date) throw new Error('EZB-Kursdatei ohne Datum');
  const rates: Record<string, string> = {};
  for (const m of xml.matchAll(/currency=['"]([A-Z]{3})['"]\s+rate=['"]([\d.]+)['"]/g)) rates[m[1]] = m[2];
  if (Object.keys(rates).length < 10) throw new Error('EZB-Kursdatei unvollständig');
  return { date, rates, source: 'Europäische Zentralbank (Euro-Referenzkurse)' };
}

export async function loadEcbRates(): Promise<FxTable> {
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), 20000);
  try {
    const res = await fetch(ECB_URL, { signal: ctrl.signal });
    if (!res.ok) throw new Error(`EZB HTTP ${res.status}`);
    return parseEcbXml(await res.text());
  } finally { clearTimeout(t); }
}

export function fxFor(table: FxTable | null, currency: string): FxInfo | null {
  const c = currency.toUpperCase();
  if (c === 'EUR') return null;
  if (!table || !table.rates[c]) return null;
  return { currency: c, rate: table.rates[c], date: table.date, source: table.source };
}
