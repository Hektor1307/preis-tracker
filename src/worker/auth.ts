// Authentifizierung für einen einzelnen Benutzer: Passwort (als Cloudflare-Secret) + signiertes Sitzungs-Cookie.
import type { Env } from './env';
import { b64urlDecode, b64urlEncode, enc, nowIso, sha256, timingSafeEqual } from './util';

const COOKIE = '__Host-pt_session';
const SESSION_DAYS = 90;

/** Schlüssel hängt auch vom Passwort ab: Eine Passwortänderung meldet alle Geräte ab. */
async function sessionKey(env: Env): Promise<CryptoKey> {
  const material = await crypto.subtle.digest('SHA-256', enc.encode(`${env.SESSION_SECRET}\u0000${env.APP_PASSWORD ?? ''}`));
  return crypto.subtle.importKey('raw', material, { name: 'HMAC', hash: 'SHA-256' }, false, ['sign', 'verify']);
}

export async function createSessionCookie(env: Env): Promise<string> {
  const payload = b64urlEncode(enc.encode(JSON.stringify({ exp: Date.now() + SESSION_DAYS * 86400000, v: 1 })));
  const sig = b64urlEncode(await crypto.subtle.sign('HMAC', await sessionKey(env), enc.encode(payload)));
  return `${COOKIE}=${payload}.${sig}; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=${SESSION_DAYS * 86400}`;
}

export function clearSessionCookie(): string {
  return `${COOKIE}=; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=0`;
}

export async function isAuthenticated(req: Request, env: Env): Promise<boolean> {
  if (!env.SESSION_SECRET) return false;
  const cookie = req.headers.get('cookie') ?? '';
  const m = new RegExp(`${COOKIE}=([A-Za-z0-9_-]+)\\.([A-Za-z0-9_-]+)`).exec(cookie);
  if (!m) return false;
  const ok = await crypto.subtle.verify('HMAC', await sessionKey(env), b64urlDecode(m[2]), enc.encode(m[1]));
  if (!ok) return false;
  try {
    const data = JSON.parse(new TextDecoder().decode(b64urlDecode(m[1]))) as { exp: number };
    return typeof data.exp === 'number' && data.exp > Date.now();
  } catch { return false; }
}

export async function checkPassword(env: Env, password: string): Promise<boolean> {
  if (!env.APP_PASSWORD || env.APP_PASSWORD.length < 8) return false;
  return timingSafeEqual(await sha256(password), await sha256(env.APP_PASSWORD));
}

/** Prüft den Zugang der Recherche-Engine: GitHub (ENGINE_TOKEN) oder der Mac (eigener Mac-Schlüssel). */
export async function checkEngineToken(req: Request, env: Env): Promise<'github' | 'mac' | null> {
  const h = req.headers.get('authorization') ?? '';
  const t = h.startsWith('Bearer ') ? h.slice(7) : '';
  if (!t || t.length < 24) return null;
  const th = await sha256(t);
  if (env.ENGINE_TOKEN && env.ENGINE_TOKEN.length >= 24 && timingSafeEqual(th, await sha256(env.ENGINE_TOKEN))) return 'github';
  const row = await env.DB.prepare("SELECT value FROM settings WHERE key = 'mac_key_hash'").first<{ value: string }>();
  if (row?.value && timingSafeEqual(th, b64urlDecode(JSON.parse(row.value) as string))) return 'mac';
  return null;
}

/** Erzeugt einen neuen Mac-Schlüssel. Ein vorher erzeugter Schlüssel wird damit ungültig. */
export async function createMacKey(env: Env): Promise<string> {
  const bytes = crypto.getRandomValues(new Uint8Array(32));
  const key = 'mac_' + b64urlEncode(bytes);
  await env.DB.prepare("INSERT INTO settings (key, value) VALUES ('mac_key_hash', ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value").bind(JSON.stringify(b64urlEncode(await sha256(key)))).run();
  return key;
}

/** Einfache Begrenzung von Fehlversuchen: max. 10 in 15 Minuten pro IP. */
export async function loginRateLimited(env: Env, ip: string): Promise<boolean> {
  const since = new Date(Date.now() - 15 * 60000).toISOString();
  const r = await env.DB.prepare('SELECT COUNT(*) AS n FROM login_attempts WHERE ip = ? AND at > ?').bind(ip, since).first<{ n: number }>();
  return (r?.n ?? 0) >= 10;
}

export async function recordFailedLogin(env: Env, ip: string): Promise<void> {
  await env.DB.prepare('INSERT INTO login_attempts (ip, at) VALUES (?, ?)').bind(ip, nowIso()).run();
}
