// Höflicher HTTP-Abruf für die Recherche-Engine.
// - respektiert robots.txt
// - max. 1 Anfrage pro Sekunde und Domain, begrenzte Parallelität
// - Zeitlimit, Größenlimit, sichere Weiterleitungen (SSRF-Schutz)
// - umgeht KEINE Sperren oder CAPTCHAs

import { checkPublicUrl } from '../shared/urlsafety';
import { isAllowedByRobots, parseRobots, type RobotsRules } from './robots';
import type { ChromeSession } from './browser';

export const USER_AGENT = 'Mozilla/5.0 (compatible; PreisTrackerBot/1.0; private Preisbeobachtung)';
const ROBOTS_AGENT = 'PreisTrackerBot';

export type FetchOutcome =
  | { ok: true; status: number; url: string; body: string; contentType: string }
  | { ok: false; kind: 'robots' | 'blocked' | 'not_found' | 'unreachable' | 'invalid_url' | 'too_large' | 'error'; status?: number; detail: string; url: string };

const robotsCache = new Map<string, Promise<RobotsRules | null>>();
const lastHit = new Map<string, number>();
let active = 0;
const queue: (() => void)[] = [];
let MAX_PARALLEL = 4;
const PER_HOST_DELAY_MS = 1100;
const MAX_BYTES = 3_000_000;

// Mac-Modus: Seiten werden in Chrome geladen statt per einfachem HTTP-Abruf (robots.txt wird weiterhin beachtet).
let browser: ChromeSession | null = null;
export function useBrowser(session: ChromeSession | null): void {
  browser = session;
  MAX_PARALLEL = session ? 2 : 4; // im Browser höchstens 2 Tabs gleichzeitig
}

async function acquire(): Promise<void> {
  if (active < MAX_PARALLEL) { active++; return; }
  await new Promise<void>((r) => queue.push(r));
  active++;
}
function release(): void { active--; const n = queue.shift(); if (n) n(); }

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function politeWait(host: string): Promise<void> {
  const last = lastHit.get(host) ?? 0;
  const wait = last + PER_HOST_DELAY_MS - Date.now();
  lastHit.set(host, Math.max(Date.now(), last + PER_HOST_DELAY_MS));
  if (wait > 0) await sleep(wait);
}

async function rawFetch(url: string, timeoutMs: number, accept: string): Promise<Response> {
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    return await fetch(url, {
      redirect: 'manual',
      signal: ctrl.signal,
      // Shop-Systeme wie Shopify wählen Land und Währung sonst nach dem Standort des Servers (USA).
      // Diese Angaben fordern die Ansicht für Kunden in Deutschland an, wie sie ein Besucher aus Deutschland sieht.
      headers: { 'User-Agent': USER_AGENT, Accept: accept, 'Accept-Language': 'de-DE,de;q=0.9,en;q=0.7', Cookie: 'localization=DE; cart_currency=EUR' },
    });
  } finally { clearTimeout(t); }
}

export class BodyTimeout extends Error {}

/** Liest den Seiteninhalt – mit Zeitlimit, damit ein Shop, der die Übertragung nicht beendet, die Prüfung nicht minutenlang aufhält. */
export async function readLimited(res: Response, timeoutMs = 20000): Promise<string | null> {
  const reader = res.body?.getReader();
  if (!reader) return '';
  const deadline = Date.now() + timeoutMs;
  const chunks: Uint8Array[] = [];
  let size = 0;
  for (;;) {
    let timer: ReturnType<typeof setTimeout> | undefined;
    const timeout = new Promise<never>((_, rej) => { timer = setTimeout(() => rej(new BodyTimeout()), Math.max(0, deadline - Date.now())); });
    let step: ReadableStreamReadResult<Uint8Array>;
    try { step = await Promise.race([reader.read(), timeout]); }
    catch (e) { reader.cancel().catch(() => undefined); throw e; }
    finally { clearTimeout(timer); }
    const { done, value } = step;
    if (done) break;
    size += value.byteLength;
    if (size > MAX_BYTES) { await reader.cancel(); return null; }
    chunks.push(value);
  }
  const buf = new Uint8Array(size);
  let o = 0;
  for (const c of chunks) { buf.set(c, o); o += c.byteLength; }
  const ct = res.headers.get('content-type') ?? '';
  const cs = /charset=([\w-]+)/i.exec(ct)?.[1] ?? 'utf-8';
  try { return new TextDecoder(cs).decode(buf); } catch { return new TextDecoder('utf-8').decode(buf); }
}

async function getRobots(origin: string): Promise<RobotsRules | null> {
  let p = robotsCache.get(origin);
  if (!p) {
    p = (async () => {
      try {
        const res = await rawFetch(`${origin}/robots.txt`, 8000, 'text/plain');
        if (res.status >= 400 && res.status < 500) return null; // kein robots.txt => erlaubt
        if (!res.ok) return parseRobots('User-agent: *\nDisallow: /'); // Serverfehler => vorsichtshalber nicht abrufen
        const txt = (await readLimited(res, 8000)) ?? '';
        return parseRobots(txt);
      } catch { return null; }
    })();
    robotsCache.set(origin, p);
  }
  return p;
}

const BLOCK_MARKERS = /captcha|cf-chl|challenge-platform|access denied|zugriff verweigert|are you a robot|bot detection|px-captcha|datadome|perimeterx|akamai.*reference|request unsuccessful|incapsula/i;

export interface FetchOptions {
  timeoutMs?: number; accept?: string; retries?: number; skipRobots?: boolean;
  /** Mac-Modus: 'produkt' = Chrome auch, wenn die Seite keine Produktdaten hat; 'nur_bei_fehler' = Chrome nur, wenn der einfache Abruf scheitert (z. B. Impressum) */
  chrome?: 'produkt' | 'nur_bei_fehler';
}

// Höchstens so viele Chrome-Ladevorgänge pro Produkt – Chrome ist langsam, die Prüfung soll in vertretbarer Zeit fertig werden
const MAX_CHROME_PER_PRODUCT = 5;
let chromeBudget = MAX_CHROME_PER_PRODUCT;
const chromeBlockedHosts = new Set<string>();
export function resetChromeBudget(): void { chromeBudget = MAX_CHROME_PER_PRODUCT; }

/** Hat die Seite maschinenlesbare Produktdaten? (grobe Vorprüfung) */
export function hasStructuredData(body: string): boolean {
  return /application\/ld\+json|itemprop=["']?(price|offers)|property=["']?(og:price|product:price)/i.test(body);
}

/**
 * Seitenabruf. Im Mac-Modus zuerst der einfache Abruf (jetzt von Ihrem Heimanschluss aus); nur wenn der
 * keine Produktdaten liefert oder abgelehnt wird, wird die Seite zusätzlich in Chrome geladen.
 */
export async function politeFetch(inputUrl: string, opts: FetchOptions = {}): Promise<FetchOutcome> {
  // Im Mac-Modus nur ein Wiederholungsversuch: Chrome ist ohnehin die Ausweichmöglichkeit
  const plain = await httpFetch(inputUrl, browser ? { ...opts, retries: Math.min(opts.retries ?? 2, 1) } : opts);
  if (!browser) return plain;
  if (plain.ok && (hasStructuredData(plain.body) || opts.chrome === 'nur_bei_fehler')) return plain;
  if (!plain.ok && (plain.kind === 'robots' || plain.kind === 'invalid_url' || plain.kind === 'not_found' || plain.kind === 'too_large')) return plain;
  const chk = checkPublicUrl(plain.ok ? plain.url : inputUrl);
  if (!chk.ok) return plain;
  const host = new URL(chk.url).hostname;
  if (chromeBudget <= 0 || chromeBlockedHosts.has(host)) return plain;
  chromeBudget--;
  const viaChrome = await browserFetch(browser, chk.url, opts.timeoutMs ?? 20000);
  if (viaChrome.ok) return viaChrome;
  // Hat Chrome bei diesem Shop nichts bekommen, im selben Lauf nicht noch einmal versuchen
  chromeBlockedHosts.add(host);
  return plain.ok ? plain : viaChrome;
}

async function httpFetch(inputUrl: string, opts: FetchOptions = {}): Promise<FetchOutcome> {
  const timeoutMs = opts.timeoutMs ?? 20000;
  const accept = opts.accept ?? 'text/html,application/xhtml+xml;q=0.9,*/*;q=0.5';
  const retries = opts.retries ?? 2;
  let url = inputUrl;
  for (let hop = 0; hop < 6; hop++) {
    const chk = checkPublicUrl(url);
    if (!chk.ok) return { ok: false, kind: 'invalid_url', detail: chk.reason, url };
    const u = chk.url;
    if (!opts.skipRobots) {
      const rules = await getRobots(u.origin);
      if (rules && !isAllowedByRobots(rules, ROBOTS_AGENT, u.pathname + u.search)) {
        return { ok: false, kind: 'robots', detail: 'Abruf laut robots.txt nicht erlaubt', url };
      }
    }
    let res: Response | null = null;
    let lastErr = '';
    for (let attempt = 0; attempt <= retries; attempt++) {
      await acquire();
      try {
        await politeWait(u.host);
        res = await rawFetch(u.toString(), timeoutMs, accept);
      } catch (e) {
        const msg = e instanceof Error ? e.message : String(e);
        lastErr = /abort/i.test(msg) ? `keine Antwort innerhalb von ${Math.round(timeoutMs / 1000)} Sekunden` : /fetch failed|ENOTFOUND|ECONNREFUSED|ECONNRESET/i.test(msg) ? 'Verbindung fehlgeschlagen' : msg;
        res = null;
      } finally { release(); }
      if (res && res.status < 500 && res.status !== 429) break;
      if (attempt < retries) await sleep(1500 * 2 ** attempt + Math.random() * 500);
    }
    if (!res) return { ok: false, kind: 'unreachable', detail: `Nicht erreichbar (${lastErr || 'Zeitüberschreitung'})`, url };
    if (res.status >= 300 && res.status < 400) {
      const loc = res.headers.get('location');
      if (!loc) return { ok: false, kind: 'error', status: res.status, detail: 'Weiterleitung ohne Ziel', url };
      url = new URL(loc, u).toString();
      continue;
    }
    if (res.status === 404 || res.status === 410) return { ok: false, kind: 'not_found', status: res.status, detail: `Seite nicht gefunden (HTTP ${res.status})`, url };
    if (res.status === 401 || res.status === 403 || res.status === 429 || res.status === 451) {
      return { ok: false, kind: 'blocked', status: res.status, detail: `Zugriff vom Händler abgelehnt (HTTP ${res.status})`, url };
    }
    if (res.status >= 500) return { ok: false, kind: 'unreachable', status: res.status, detail: `Serverfehler beim Händler (HTTP ${res.status})`, url };
    let body: string | null;
    try { body = await readLimited(res, timeoutMs); }
    catch (e) {
      if (e instanceof BodyTimeout) return { ok: false, kind: 'unreachable', detail: `Seite nicht vollständig geladen (Zeitüberschreitung nach ${Math.round(timeoutMs / 1000)} Sekunden)`, url };
      return { ok: false, kind: 'unreachable', detail: 'Verbindung beim Laden abgebrochen', url };
    }
    if (body === null) return { ok: false, kind: 'too_large', detail: 'Seite zu groß', url };
    if (body.length < 20000 && BLOCK_MARKERS.test(body) && !/application\/ld\+json/i.test(body)) {
      return { ok: false, kind: 'blocked', status: res.status, detail: 'Bot-Schutz/CAPTCHA erkannt – wird nicht umgangen', url };
    }
    return { ok: true, status: res.status, url: u.toString(), body, contentType: res.headers.get('content-type') ?? '' };
  }
  return { ok: false, kind: 'error', detail: 'Zu viele Weiterleitungen', url };
}

async function browserFetch(b: ChromeSession, u: URL, timeoutMs: number): Promise<FetchOutcome> {
  const url = u.toString();
  let page;
  await acquire();
  try {
    await politeWait(u.host);
    page = await b.load(url, Math.max(timeoutMs, 30000));
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    return { ok: false, kind: 'unreachable', detail: `Nicht erreichbar (${msg})`, url };
  } finally { release(); }
  // Zielseite nach Weiterleitungen erneut prüfen (keine Seiten aus dem Heimnetz weitergeben)
  const fin = checkPublicUrl(page.url);
  if (!fin.ok) return { ok: false, kind: 'invalid_url', detail: `Weiterleitung auf unzulässige Adresse: ${fin.reason}`, url };
  const st = page.status;
  if (st === 404 || st === 410) return { ok: false, kind: 'not_found', status: st, detail: `Seite nicht gefunden (HTTP ${st})`, url };
  if (st === 401 || st === 403 || st === 429 || st === 451) return { ok: false, kind: 'blocked', status: st, detail: `Zugriff vom Händler abgelehnt (HTTP ${st})`, url };
  if (st >= 500) return { ok: false, kind: 'unreachable', status: st, detail: `Serverfehler beim Händler (HTTP ${st})`, url };
  if (page.html.length > MAX_BYTES * 2) return { ok: false, kind: 'too_large', detail: 'Seite zu groß', url };
  if (page.html.length < 20000 && BLOCK_MARKERS.test(page.html) && !/application\/ld\+json/i.test(page.html)) {
    return { ok: false, kind: 'blocked', status: st, detail: 'Bot-Schutz/CAPTCHA erkannt – wird nicht umgangen', url };
  }
  // Leere Zwischenseite (kein Titel, kein Text): typisch für Bot-Schutz, der automatisch gesteuertes Chrome erkennt
  if (page.html.length < 8000 && !page.title && !page.text) {
    return { ok: false, kind: 'blocked', status: st, detail: 'Shop zeigt in Chrome nur eine leere Schutzseite – wird nicht umgangen', url };
  }
  return { ok: true, status: st, url: fin.url.toString(), body: page.html, contentType: 'text/html' };
}

export async function fetchJson<T>(url: string, init: RequestInit & { timeoutMs?: number } = {}): Promise<T> {
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), init.timeoutMs ?? 25000);
  try {
    const res = await fetch(url, { ...init, signal: ctrl.signal });
    const text = await res.text();
    if (!res.ok) {
      const err = new Error(`HTTP ${res.status}: ${text.slice(0, 300)}`) as Error & { status?: number };
      err.status = res.status;
      throw err;
    }
    return JSON.parse(text) as T;
  } finally { clearTimeout(t); }
}
