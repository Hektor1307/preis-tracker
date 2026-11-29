// Zugriff auf die eigene API. Fehler werden als deutsche Meldungen weitergegeben.
export class ApiError extends Error { constructor(public status: number, message: string) { super(message); } }

let onUnauthorized: (() => void) | null = null;
export function setUnauthorizedHandler(fn: () => void) { onUnauthorized = fn; }

export async function api<T = any>(path: string, opts: { method?: string; body?: unknown } = {}): Promise<T> {
  let res: Response;
  try {
    res = await fetch(path, {
      method: opts.method ?? 'GET',
      credentials: 'same-origin',
      headers: { 'Content-Type': 'application/json', 'X-Preis-Tracker': '1' },
      body: opts.body === undefined ? undefined : JSON.stringify(opts.body),
    });
  } catch {
    throw new ApiError(0, 'Keine Verbindung zum Server. Bitte Internetverbindung prüfen.');
  }
  const text = await res.text();
  let data: any = null;
  try { data = text ? JSON.parse(text) : null; } catch { /* kein JSON */ }
  if (res.status === 401 && path !== '/api/login') onUnauthorized?.();
  if (!res.ok) throw new ApiError(res.status, data?.error ?? `Fehler (HTTP ${res.status})`);
  return data as T;
}
