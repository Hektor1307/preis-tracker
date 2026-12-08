// Einstiegspunkt des Cloudflare Workers: Web-App ausliefern, API, Zeitsteuerung.
import type { Env } from './env';
import { checkEngineToken, checkPassword, clearSessionCookie, createSessionCookie, isAuthenticated, loginRateLimited, recordFailedLogin } from './auth';
import { handleApi } from './api';
import { handleEngine } from './ingest';
import { runScheduler } from './scheduler';
import { logEvent } from './db';
import { err, HttpError, json, readJson } from './util';

async function route(req: Request, env: Env, ctx: ExecutionContext): Promise<Response> {
  const url = new URL(req.url);
  const path = url.pathname;
  if (!path.startsWith('/api/')) return env.ASSETS.fetch(req);

  if (path === '/api/health') return json({ ok: true, time: new Date().toISOString() });

  // Recherche-Engine (Token-geschützt)
  if (path.startsWith('/api/engine/')) {
    if (req.method !== 'POST') return err(405, 'Methode nicht erlaubt');
    const runner = await checkEngineToken(req, env);
    if (!runner) return err(401, 'Nicht autorisiert');
    return handleEngine(req, env, path, ctx, runner);
  }

  // Schutz vor Cross-Site-Anfragen: zustandsändernde Aufrufe nur mit eigenem Header vom selben Ursprung
  if (req.method !== 'GET' && req.method !== 'HEAD') {
    const origin = req.headers.get('origin');
    if (req.headers.get('x-preis-tracker') !== '1' || (origin && origin !== url.origin)) return err(403, 'Anfrage abgelehnt');
  }

  if (path === '/api/login' && req.method === 'POST') {
    const ip = req.headers.get('cf-connecting-ip') ?? 'unbekannt';
    if (await loginRateLimited(env, ip)) return err(429, 'Zu viele Fehlversuche. Bitte in 15 Minuten erneut versuchen.');
    const b = await readJson<{ password: string }>(req, 2000);
    if (!(await checkPassword(env, String(b.password ?? '')))) {
      await recordFailedLogin(env, ip);
      await new Promise((r) => setTimeout(r, 400));
      return err(401, 'Passwort falsch');
    }
    return json({ ok: true }, 200, { 'Set-Cookie': await createSessionCookie(env) });
  }
  if (path === '/api/logout' && req.method === 'POST') return json({ ok: true }, 200, { 'Set-Cookie': clearSessionCookie() });
  if (path === '/api/session') return json({ authenticated: await isAuthenticated(req, env), configured: !!env.APP_PASSWORD && !!env.SESSION_SECRET });

  if (!(await isAuthenticated(req, env))) return err(401, 'Bitte anmelden');
  return handleApi(req, env, url);
}

export default {
  async fetch(req: Request, env: Env, ctx: ExecutionContext): Promise<Response> {
    try {
      return await route(req, env, ctx);
    } catch (e) {
      if (e instanceof HttpError) return err(e.status, e.message);
      console.error(e);
      ctx.waitUntil(logEvent(env, 'fehler', 'api', `Unerwarteter Fehler: ${String(e).slice(0, 300)}`, { path: new URL(req.url).pathname }));
      return err(500, 'Interner Fehler');
    }
  },
  async scheduled(_event: ScheduledController, env: Env, ctx: ExecutionContext): Promise<void> {
    ctx.waitUntil((async () => {
      try {
        const r = await runScheduler(env);
        console.log('Zeitplan:', r);
      } catch (e) {
        await logEvent(env, 'fehler', 'zeitplan', `Zeitsteuerung fehlgeschlagen: ${String(e).slice(0, 300)}`);
      }
    })());
  },
};
