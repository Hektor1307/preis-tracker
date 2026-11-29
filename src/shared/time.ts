// Zeit- und Datumsfunktionen. Kalendertage werden immer in der eingestellten Zeitzone
// (Standard Europe/Berlin) gebildet; Sommer-/Winterzeit wird über Intl korrekt berücksichtigt.

export const DEFAULT_TZ = 'Europe/Berlin';

function parts(date: Date, tz: string) {
  const f = new Intl.DateTimeFormat('en-CA', {
    timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit',
    hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23',
  });
  const o: Record<string, string> = {};
  for (const p of f.formatToParts(date)) o[p.type] = p.value;
  return { year: +o.year, month: +o.month, day: +o.day, hour: +o.hour, minute: +o.minute, second: +o.second };
}

/** Kalendertag (YYYY-MM-DD) in der angegebenen Zeitzone. */
export function localDay(date: Date = new Date(), tz = DEFAULT_TZ): string {
  const p = parts(date, tz);
  return `${p.year}-${String(p.month).padStart(2, '0')}-${String(p.day).padStart(2, '0')}`;
}

export function localMinutes(date: Date, tz = DEFAULT_TZ): number {
  const p = parts(date, tz);
  return p.hour * 60 + p.minute;
}

/** Wandelt eine lokale Uhrzeit an einem lokalen Tag in einen UTC-Zeitpunkt um (DST-sicher). */
export function zonedToUtc(day: string, hhmm: string, tz = DEFAULT_TZ): Date {
  const [y, mo, d] = day.split('-').map(Number);
  const [h, mi] = hhmm.split(':').map(Number);
  let guess = Date.UTC(y, mo - 1, d, h, mi);
  for (let i = 0; i < 3; i++) {
    const p = parts(new Date(guess), tz);
    const asUtc = Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute);
    const diff = asUtc - Date.UTC(y, mo - 1, d, h, mi);
    if (diff === 0) break;
    guess -= diff;
  }
  return new Date(guess);
}

export function addDays(day: string, n: number): string {
  const [y, m, d] = day.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d + n));
  return dt.toISOString().slice(0, 10);
}

/** Nächster geplanter Prüfzeitpunkt. */
export function nextScheduledRun(now: Date, hhmm: string, tz = DEFAULT_TZ, todayDone = false): Date {
  const today = localDay(now, tz);
  const t = zonedToUtc(today, hhmm, tz);
  if (t.getTime() > now.getTime() && !todayDone) return t;
  if (!todayDone && t.getTime() <= now.getTime()) return now; // fällig
  return zonedToUtc(addDays(today, 1), hhmm, tz);
}

/** Ist die tägliche Prüfung heute fällig (Uhrzeit erreicht)? */
export function isDue(now: Date, hhmm: string, tz = DEFAULT_TZ): boolean {
  const [h, m] = hhmm.split(':').map(Number);
  return localMinutes(now, tz) >= h * 60 + m;
}

export function formatDateDe(iso: string | null | undefined, withTime = false, tz = DEFAULT_TZ): string {
  if (!iso) return '–';
  const d = iso.length === 10 ? new Date(`${iso}T12:00:00Z`) : new Date(iso);
  if (Number.isNaN(d.getTime())) return '–';
  return new Intl.DateTimeFormat('de-DE', {
    timeZone: tz, day: '2-digit', month: '2-digit', year: 'numeric',
    ...(withTime ? { hour: '2-digit', minute: '2-digit' } : {}),
  }).format(d);
}

export function isValidHhmm(s: string): boolean {
  return /^([01]\d|2[0-3]):[0-5]\d$/.test(s);
}

export function isValidTimeZone(tz: string): boolean {
  try { new Intl.DateTimeFormat('de-DE', { timeZone: tz }); return true; } catch { return false; }
}
