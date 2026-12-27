// Schnittstelle für die Recherche-Engine (GitHub Actions). Geschützt durch ENGINE_TOKEN.
import type { Env } from './env';
import { getSettings, logEvent, rowToProduct, rowToVariant } from './db';
import { err, HttpError, json, nowIso, parseJsonCol, readJson, uid } from './util';
import { decideLow, eligibility, lowDedupeKey, pickBest } from '../shared/lows';
import { isDue, localDay } from '../shared/time';
import { formatEuro } from '../shared/money';
import { CONDITION_LABELS, type EvaluatedOffer, type Series } from '../shared/types';
import { sendNotification } from './notify';

const STALE_MINUTES = 45;

export const NO_PRICE_ERROR = 'Kein Shop mit echtem Preis gefunden';
const MAC_ATTEMPTS_PER_DAY = 3;
/** Auslöser, die als „die tägliche Prüfung“ zählen */
export const DAILY_TRIGGERS = "('zeitplan','nachholen','zeitplan_github','mac_taeglich')";

export async function handleEngine(req: Request, env: Env, path: string, ctx: ExecutionContext, runner: 'github' | 'mac' = 'github'): Promise<Response> {
  switch (path) {
    case '/api/engine/claim': return runner === 'mac' ? claimMac(req, env) : claim(req, env);
    case '/api/engine/search': return search(req, env);
    case '/api/engine/heartbeat': return heartbeat(req, env);
    case '/api/engine/merchants': return merchants(req, env);
    case '/api/engine/fx': return fx(req, env);
    case '/api/engine/result': return result(req, env, ctx);
    case '/api/engine/usage': return usage(req, env);
    case '/api/engine/finish': return finish(req, env);
    default: return err(404, 'Unbekannter Endpunkt');
  }
}

/**
 * Der Mac meldet sich (alle 15 Minuten, solange er benutzt wird). Er bekommt Arbeit, wenn
 * - eine Prüfung von Hand angefordert wurde („Jetzt prüfen“), oder
 * - heute noch keine tägliche Prüfung stattgefunden hat.
 * Tage, an denen der Mac nicht benutzt wird, werden NICHT nachgeholt.
 */
async function claimMac(req: Request, env: Env): Promise<Response> {
  const settings = await getSettings(env);
  const now = new Date();
  const today = localDay(now, settings.timezone);
  const stmts = [env.DB.prepare("INSERT INTO settings (key, value) VALUES ('mac_last_seen', ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value").bind(JSON.stringify(nowIso()))];
  if (settings.run_mode !== 'mac') {
    // Sobald sich der Mac zum ersten Mal meldet, übernimmt er die tägliche Prüfung (keine feste Uhrzeit mehr).
    stmts.push(env.DB.prepare("INSERT INTO settings (key, value) VALUES ('run_mode', '\"mac\"') ON CONFLICT(key) DO UPDATE SET value = excluded.value"));
    await logEvent(env, 'info', 'zeitplan', 'Ihr Mac hat sich verbunden. Die tägliche Prüfung läuft ab jetzt auf dem Mac (einmal am Tag, sobald er benutzt wird).');
  }
  await env.DB.batch(stmts);

  const staleBefore = new Date(now.getTime() - STALE_MINUTES * 60000).toISOString();
  const active = await env.DB.prepare("SELECT id FROM runs WHERE status = 'laeuft' AND heartbeat_at > ?").bind(staleBefore).first();
  if (active) return json({ skip: 'Ein anderer Prüflauf ist bereits aktiv' });

  let runId: string | null = null;
  const pending = await env.DB.prepare("SELECT id FROM runs WHERE status = 'angefordert' AND runner = 'mac' ORDER BY requested_at LIMIT 1").first<{ id: string }>();
  if (pending) {
    const upd = await env.DB.prepare("UPDATE runs SET status = 'laeuft', started_at = ?, heartbeat_at = ? WHERE id = ? AND status = 'angefordert'").bind(nowIso(), nowIso(), pending.id).run();
    if (upd.meta.changes) runId = pending.id;
  }
  if (!runId) {
    const rows = await env.DB.prepare(`SELECT trigger, status, error FROM runs WHERE run_day = ? AND trigger IN ${DAILY_TRIGGERS}`).bind(today).all<{ trigger: string; status: string; error: string | null }>();
    const list = rows.results ?? [];
    // Eine Prüfung, die durchgelaufen ist (auch „Kein Preis gefunden“), zählt als heutige Prüfung.
    if (list.some((r) => r.status === 'erfolgreich' || r.status === 'teilweise' || (r.status === 'fehlgeschlagen' && r.error === NO_PRICE_ERROR))) return json({ skip: 'Die heutige Prüfung ist bereits erledigt' });
    if (list.some((r) => r.status === 'laeuft' || r.status === 'angefordert')) return json({ skip: 'Die heutige Prüfung läuft bereits' });
    if (list.filter((r) => r.trigger === 'mac_taeglich').length >= MAC_ATTEMPTS_PER_DAY) return json({ skip: `Heute bereits ${MAC_ATTEMPTS_PER_DAY} Versuche – nächster Versuch morgen` });
    runId = uid('run_');
    await env.DB.prepare("INSERT INTO runs (id, run_day, trigger, status, requested_at, started_at, heartbeat_at, runner) VALUES (?, ?, 'mac_taeglich', 'laeuft', ?, ?, ?, 'mac')")
      .bind(runId, today, nowIso(), nowIso(), nowIso()).run();
  }
  return startRun(env, runId, null, settings);
}

/** Suche stellvertretend für den Mac ausführen (die Suchschlüssel bleiben in der Cloud). */
async function search(req: Request, env: Env): Promise<Response> {
  const b = await readJson<{ provider: string; query: string; country?: string; max_results?: number }>(req, 5000);
  const query = String(b.query ?? '').slice(0, 300);
  const max = Math.min(20, Math.max(1, Number(b.max_results) || 10));
  if (!query) return err(400, 'Suchbegriff fehlt');
  let res: Response;
  if (b.provider === 'tavily' && env.TAVILY_API_KEY) {
    res = await fetch('https://api.tavily.com/search', {
      method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${env.TAVILY_API_KEY}` },
      body: JSON.stringify({ query, search_depth: 'basic', max_results: max, include_answer: false, include_raw_content: false, topic: 'general' }),
    });
  } else if (b.provider === 'exa' && env.EXA_API_KEY) {
    res = await fetch('https://api.exa.ai/search', {
      method: 'POST', headers: { 'Content-Type': 'application/json', 'x-api-key': env.EXA_API_KEY },
      body: JSON.stringify({ query, numResults: max, type: 'auto' }),
    });
  } else if (b.provider === 'serpapi' && env.SERPAPI_API_KEY) {
    return serpShopping(env.SERPAPI_API_KEY, query, max);
  } else return err(400, 'Suchdienst nicht eingerichtet');
  if (res.status === 429 || res.status === 432 || res.status === 433 || res.status === 402) return err(429, 'Kontingent erreicht');
  if (!res.ok) return err(502, `Suchdienst antwortete mit HTTP ${res.status}`);
  const data = await res.json<{ results?: { url: string; title?: string | null; content?: string; text?: string }[] }>();
  const hits = (data.results ?? []).slice(0, max).map((r) => ({ url: String(r.url), title: String(r.title ?? ''), snippet: String(r.content ?? r.text ?? '').slice(0, 400), provider: b.provider }));
  return json({ hits });
}

/**
 * Google Shopping über SerpApi (offizieller, kostenloser Zugang mit 250 Abfragen/Monat).
 * Eine Suche kostet bis zu 3 Abfragen: Trefferliste + Händlerliste der zwei besten Treffer.
 * Geliefert werden nur Händler-Links – der Preis wird danach auf der Händlerseite selbst geprüft.
 */
async function serpShopping(key: string, query: string, max: number): Promise<Response> {
  const call = async (params: Record<string, string>) => {
    const u = new URL('https://serpapi.com/search.json');
    for (const [k, v] of Object.entries({ ...params, api_key: key })) u.searchParams.set(k, v);
    const r = await fetch(u.toString());
    if (r.status === 429 || r.status === 402) throw Object.assign(new Error('Kontingent erreicht'), { quota: true });
    if (!r.ok) throw new Error(`SerpApi antwortete mit HTTP ${r.status}`);
    return r.json<any>();
  };
  try {
    const list = await call({ engine: 'google_shopping', q: query, gl: 'de', hl: 'de', google_domain: 'google.de', location: 'Germany' });
    if (list.error && /run out|limit/i.test(String(list.error))) return err(429, 'Kontingent erreicht');
    const items: any[] = Array.isArray(list.shopping_results) ? list.shopping_results : [];
    const hits: { url: string; title: string; snippet: string; provider: string }[] = [];
    const add = (link: unknown, title: unknown, store: unknown, price: unknown) => {
      const url = merchantLink(link);
      if (!url || hits.some((h) => h.url === url)) return;
      hits.push({ url, title: String(title ?? '').slice(0, 200), snippet: `Google Shopping: ${String(store ?? '')} ${String(price ?? '')}`.trim().slice(0, 400), provider: 'serpapi' });
    };
    for (const it of items.slice(0, 2)) {
      if (!it?.immersive_product_page_token) continue;
      const det = await call({ engine: 'google_immersive_product', page_token: String(it.immersive_product_page_token), more_stores: 'true' });
      for (const s of det?.product_results?.stores ?? []) add(s?.link, s?.title ?? it.title, s?.name, s?.price);
    }
    return json({ hits: hits.slice(0, max) });
  } catch (e) {
    if ((e as { quota?: boolean }).quota) return err(429, 'Kontingent erreicht');
    return err(502, String((e as Error).message ?? e).slice(0, 200));
  }
}

/** Händler-Link aus einem Google-Ergebnis: Google-Weiterleitungen auflösen, Google-eigene Seiten verwerfen. */
export function merchantLink(link: unknown): string | null {
  if (typeof link !== 'string') return null;
  let u: URL;
  try { u = new URL(link); } catch { return null; }
  if (/(^|\.)google\.[a-z.]+$/i.test(u.hostname)) {
    const q = u.searchParams.get('url') ?? u.searchParams.get('q') ?? u.searchParams.get('adurl');
    if (!q) return null;
    try { u = new URL(q); } catch { return null; }
    if (/(^|\.)google\.[a-z.]+$/i.test(u.hostname)) return null;
  }
  if (u.protocol !== 'https:' && u.protocol !== 'http:') return null;
  return u.toString();
}

export function searchProviders(env: Env) {
  const out: { id: string; name: string; monthly_quota: number }[] = [];
  if (env.TAVILY_API_KEY) out.push({ id: 'tavily', name: 'Tavily', monthly_quota: 1000 });
  if (env.EXA_API_KEY) out.push({ id: 'exa', name: 'Exa', monthly_quota: 1000 });
  if (env.SERPAPI_API_KEY) out.push({ id: 'serpapi', name: 'Google Shopping (SerpApi)', monthly_quota: 80 });
  return out;
}

async function claim(req: Request, env: Env): Promise<Response> {
  const body = await readJson<{ run_id?: string; trigger: string; product_id?: string; github_run_url?: string }>(req);
  const settings = await getSettings(env);
  const now = new Date();
  const today = localDay(now, settings.timezone);
  const staleBefore = new Date(now.getTime() - STALE_MINUTES * 60000).toISOString();
  let runId = body.run_id;

  // Laufende identische Aufgaben verhindern
  const active = await env.DB.prepare("SELECT id FROM runs WHERE status = 'laeuft' AND heartbeat_at > ? AND id != ?").bind(staleBefore, runId ?? '').first<{ id: string }>();
  if (active) {
    if (runId) await env.DB.prepare("UPDATE runs SET status = 'abgebrochen', error = 'Ein anderer Lauf war bereits aktiv', finished_at = ? WHERE id = ? AND status = 'angefordert'").bind(nowIso(), runId).run();
    return json({ skip: 'Ein anderer Prüflauf ist bereits aktiv' });
  }

  if (runId) {
    const upd = await env.DB.prepare("UPDATE runs SET status = 'laeuft', started_at = ?, heartbeat_at = ?, github_run_url = COALESCE(?, github_run_url) WHERE id = ? AND status = 'angefordert'")
      .bind(nowIso(), nowIso(), body.github_run_url ?? null, runId).run();
    if (!upd.meta.changes) return json({ skip: 'Lauf existiert nicht oder wurde bereits gestartet' });
  } else {
    // Start ohne Anforderung (GitHub-Zeitplan als Reserve oder manueller Start in GitHub)
    const scheduled = body.trigger === 'zeitplan_github';
    if (scheduled) {
      if (settings.run_mode === 'mac') return json({ skip: 'Die tägliche Prüfung läuft auf Ihrem Mac' });
      if (!isDue(now, settings.check_time, settings.timezone)) return json({ skip: 'Die tägliche Prüfzeit ist noch nicht erreicht' });
      const done = await env.DB.prepare("SELECT id FROM runs WHERE run_day = ? AND trigger IN ('zeitplan','nachholen','zeitplan_github','mac_taeglich') AND status IN ('erfolgreich','teilweise','laeuft','angefordert')").bind(today).first();
      if (done) return json({ skip: 'Die heutige Prüfung wurde bereits durchgeführt oder läuft' });
    }
    runId = uid('run_');
    await env.DB.prepare("INSERT INTO runs (id, run_day, trigger, scope_product_id, status, requested_at, started_at, heartbeat_at, github_run_url) VALUES (?, ?, ?, ?, 'laeuft', ?, ?, ?, ?)")
      .bind(runId, today, scheduled ? 'zeitplan_github' : 'manuell', body.product_id ?? null, nowIso(), nowIso(), nowIso(), body.github_run_url ?? null).run();
  }

  return startRun(env, runId!, body.product_id ?? null, settings);
}

async function startRun(env: Env, runId: string, productId: string | null, settings: Awaited<ReturnType<typeof getSettings>>): Promise<Response> {
  const run = await env.DB.prepare('SELECT * FROM runs WHERE id = ?').bind(runId).first<Record<string, unknown>>();
  const scope = (run?.scope_product_id as string) ?? productId ?? null;
  // Archivierte und pausierte Produkte werden nicht automatisch geprüft
  const prodRows = scope
    ? await env.DB.prepare("SELECT * FROM products WHERE id = ? AND status != 'archived'").bind(scope).all<Record<string, unknown>>()
    : await env.DB.prepare("SELECT * FROM products WHERE status = 'active' ORDER BY created_at").all<Record<string, unknown>>();
  const products = (prodRows.results ?? []).map(rowToProduct);
  const out = [];
  for (const p of products) {
    const v = p.current_variant_id ? await env.DB.prepare('SELECT * FROM variants WHERE id = ?').bind(p.current_variant_id).first<Record<string, unknown>>() : null;
    const known = await env.DB.prepare('SELECT id, url, domain, source, confirmed_by_user, fail_count FROM known_offers WHERE product_id = ? AND disabled = 0 ORDER BY confirmed_by_user DESC, last_seen_at DESC LIMIT 12').bind(p.id).all<Record<string, unknown>>();
    const ref = await env.DB.prepare("SELECT item_cents FROM daily_prices WHERE product_id = ? AND variant_id = ? AND series = 'offiziell' AND is_test = 0 ORDER BY day DESC LIMIT 1").bind(p.id, p.current_variant_id ?? '').first<{ item_cents: number }>();
    out.push({
      product: p, variant: v ? rowToVariant(v) : null,
      known_offers: (known.results ?? []).map((k) => ({ ...k, confirmed_by_user: !!k.confirmed_by_user })),
      official_reference_cents: ref?.item_cents ?? p.official_price_cents,
    });
  }
  await env.DB.prepare('UPDATE runs SET products_total = ? WHERE id = ?').bind(out.length, runId).run();
  const mRows = await env.DB.prepare('SELECT * FROM merchants').all<Record<string, unknown>>();
  const merchants = (mRows.results ?? []).map((m) => ({
    domain: m.domain, name: m.name, country: m.country, trust_level: m.trust_level, trust_score: m.trust_score,
    trust_reasons: parseJsonCol(m.trust_reasons, []), manual_override: m.manual_override ?? null, list_status: m.list_status,
    ships_to_de: m.ships_to_de, duties_included: !!m.duties_included, shipping_rule: parseJsonCol(m.shipping_rule, null),
    signals: parseJsonCol(m.signals, null), checked_at: m.checked_at ?? null,
  }));
  const month = new Date().toISOString().slice(0, 7);
  const u = await env.DB.prepare('SELECT provider, calls FROM api_usage WHERE month = ?').bind(month).all<{ provider: string; calls: number }>();
  const usage: Record<string, number> = {};
  for (const r of u.results ?? []) usage[r.provider] = r.calls;
  const today = localDay(new Date(), settings.timezone);
  const dayIndex = Math.floor(Date.parse(`${today}T00:00:00Z`) / 86400000);
  await logEvent(env, 'info', 'engine', `Prüflauf gestartet (${out.length} Produkte${run?.runner === 'mac' ? ', auf dem Mac' : ''})`, { run_id: runId });
  return json({
    run_id: runId, products: out, merchants, usage, day_index: dayIndex, search_providers: searchProviders(env),
    settings: { country: settings.country, postal_code: settings.postal_code, search_budget_pct: settings.search_budget_pct, max_new_candidates: settings.max_new_candidates, timezone: settings.timezone },
  });
}

async function heartbeat(req: Request, env: Env): Promise<Response> {
  const b = await readJson<{ run_id: string; note: string }>(req);
  const r = await env.DB.prepare('SELECT status FROM runs WHERE id = ?').bind(b.run_id).first<{ status: string }>();
  if (!r) return err(404, 'Lauf unbekannt');
  if (r.status !== 'laeuft') return json({ ok: false, cancelled: true });
  await env.DB.prepare('UPDATE runs SET heartbeat_at = ? WHERE id = ?').bind(nowIso(), b.run_id).run();
  return json({ ok: true });
}

async function merchants(req: Request, env: Env): Promise<Response> {
  const b = await readJson<{ merchants: { domain: string; name: string | null; country: string | null; trust_level: string; trust_score: number | null; trust_reasons: unknown; signals: unknown }[] }>(req);
  const stmts = b.merchants.slice(0, 50).map((m) => env.DB.prepare(`
    INSERT INTO merchants (domain, name, country, trust_level, trust_score, trust_reasons, signals, checked_at, created_at, updated_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(domain) DO UPDATE SET name = COALESCE(merchants.name, excluded.name), country = COALESCE(merchants.country, excluded.country),
      trust_level = excluded.trust_level, trust_score = excluded.trust_score, trust_reasons = excluded.trust_reasons,
      signals = excluded.signals, checked_at = excluded.checked_at, updated_at = excluded.updated_at`)
    .bind(String(m.domain).toLowerCase().slice(0, 253), m.name?.slice(0, 120) ?? null, m.country?.slice(0, 2) ?? null,
      ['vertrauenswuerdig', 'wahrscheinlich', 'nicht_pruefbar', 'verdaechtig'].includes(m.trust_level) ? m.trust_level : 'unbekannt',
      m.trust_score, JSON.stringify(m.trust_reasons ?? []).slice(0, 8000), JSON.stringify(m.signals ?? null).slice(0, 8000), nowIso(), nowIso(), nowIso()));
  if (stmts.length) await env.DB.batch(stmts);
  return json({ ok: true });
}

async function fx(req: Request, env: Env): Promise<Response> {
  const b = await readJson<{ date: string; rates: Record<string, string>; source: string }>(req);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(b.date)) return err(400, 'Datum ungültig');
  const stmts = Object.entries(b.rates).filter(([c, r]) => /^[A-Z]{3}$/.test(c) && /^\d+(\.\d+)?$/.test(r)).map(([c, r]) =>
    env.DB.prepare('INSERT OR REPLACE INTO fx_rates (day, currency, rate, source) VALUES (?, ?, ?, ?)').bind(b.date, c, r, b.source.slice(0, 100)));
  if (stmts.length) await env.DB.batch(stmts);
  return json({ ok: true });
}

async function usage(req: Request, env: Env): Promise<Response> {
  const b = await readJson<{ month: string; provider: string; calls: number; errors: number }>(req);
  await env.DB.prepare('INSERT INTO api_usage (month, provider, calls, errors) VALUES (?, ?, ?, ?) ON CONFLICT(month, provider) DO UPDATE SET calls = calls + excluded.calls, errors = errors + excluded.errors')
    .bind(b.month, b.provider.slice(0, 30), Math.max(0, b.calls | 0), Math.max(0, b.errors | 0)).run();
  return json({ ok: true });
}

async function finish(req: Request, env: Env): Promise<Response> {
  const b = await readJson<{ run_id: string; status: string; error: string | null; sources: unknown; products_priced?: number }>(req);
  const st = ['erfolgreich', 'teilweise', 'fehlgeschlagen'].includes(b.status) ? b.status : 'fehlgeschlagen';
  const priced = Math.max(0, Math.min(1000, Number(b.products_priced) | 0));
  await env.DB.prepare("UPDATE runs SET status = ?, error = ?, sources = ?, products_priced = ?, finished_at = ? WHERE id = ? AND status = 'laeuft'")
    .bind(st, typeof b.error === 'string' ? b.error.slice(0, 500) : null, JSON.stringify(b.sources ?? []).slice(0, 20000), priced, nowIso(), b.run_id).run();
  await logEvent(env, st === 'erfolgreich' ? 'info' : 'warnung', 'engine', `Prüflauf beendet: ${st}`, { run_id: b.run_id, error: b.error });
  return json({ ok: true });
}

/** Säubert ein von der Engine geliefertes Angebot (Grundvalidierung, keine Vertrauensannahme). */
function sanitizeOffer(o: EvaluatedOffer | null, series: Series): EvaluatedOffer | null {
  if (!o || typeof o !== 'object') return null;
  if (typeof o.url !== 'string' || !/^https?:\/\//.test(o.url)) return null;
  const tc = o.total_cents;
  if (tc !== null && (!Number.isInteger(tc) || tc <= 0 || tc > 10_000_000_00)) o.total_cents = null;
  // Ohne nachvollziehbare Preisbestandteile wird kein Preis gespeichert
  if (!o.components || !Number.isInteger(o.components.item_cents) || o.components.item_cents <= 0) { o.total_cents = null; o.complete = false; }
  return { ...o, series, merchant_name: String(o.merchant_name ?? o.domain).slice(0, 120), domain: String(o.domain).slice(0, 253) };
}

export interface ResultPayload {
  run_id: string; product_id: string; variant_id: string; checked_at: string;
  official: EvaluatedOffer | null; offers: EvaluatedOffer[]; sources: unknown[]; search_complete: boolean; messages: string[];
  known_offer_updates: { url: string; domain: string; source: string; status: string; score: number }[];
}

export async function processResult(env: Env, b: ResultPayload, opts: { isTest?: boolean; appOrigin?: string } = {}): Promise<{ notifications: number; delivered: number; new_low: boolean }> {
  const settings = await getSettings(env);
  const pRow = await env.DB.prepare('SELECT * FROM products WHERE id = ?').bind(b.product_id).first<Record<string, unknown>>();
  if (!pRow) throw new HttpError(404, 'Produkt unbekannt');
  const product = rowToProduct(pRow);
  const variantId = b.variant_id || product.current_variant_id || '';
  if (product.current_variant_id && variantId !== product.current_variant_id) {
    // Variante wurde zwischenzeitlich geändert – Ergebnis gehört zur alten Variante und wird verworfen
    throw new HttpError(409, 'Variante hat sich geändert');
  }
  const checkedAt = new Date(b.checked_at);
  const checkedIso = Number.isNaN(checkedAt.getTime()) ? nowIso() : checkedAt.toISOString();
  const day = localDay(new Date(checkedIso), settings.timezone);
  const isTest = opts.isTest || product.is_test ? 1 : 0;

  const official = sanitizeOffer(b.official, 'offiziell');
  const offers = (Array.isArray(b.offers) ? b.offers : []).slice(0, 60).map((o) => sanitizeOffer(o, 'alternativ')).filter((o): o is EvaluatedOffer => !!o);

  const mRows = await env.DB.prepare('SELECT domain, list_status FROM merchants').all<{ domain: string; list_status: 'none' | 'allow' | 'block' }>();
  const listStatus = new Map((mRows.results ?? []).map((m) => [m.domain, m.list_status]));

  const offEligible = official && eligibility({ offer: official, allowedConditions: product.allowed_conditions, listStatus: listStatus.get(official.domain) ?? 'none' }).ok ? official : null;
  const altEligible = pickBest(offers.filter((o) => eligibility({ offer: o, allowedConditions: product.allowed_conditions, listStatus: listStatus.get(o.domain) ?? 'none' }).ok));

  // Bisheriger Tiefstpreis VOR dem Speichern (beide Preisreihen, gleiche Variante, keine Testdaten mischen)
  const prev = await env.DB.prepare('SELECT MIN(total_cents) AS low FROM daily_prices WHERE product_id = ? AND variant_id = ? AND is_test = ?').bind(product.id, variantId, isTest).first<{ low: number | null }>();
  const previousLow = prev?.low ?? null;

  const stmts: D1PreparedStatement[] = [];
  stmts.push(env.DB.prepare(`INSERT INTO checks (id, run_id, product_id, variant_id, checked_at, official_status, alternative_status, search_complete, sources, offers, messages)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(run_id, product_id) DO UPDATE SET checked_at = excluded.checked_at, official_status = excluded.official_status, alternative_status = excluded.alternative_status,
        search_complete = excluded.search_complete, sources = excluded.sources, offers = excluded.offers, messages = excluded.messages`)
    .bind(uid('chk_'), b.run_id, product.id, variantId, checkedIso, official?.status ?? 'fehler',
      altEligible ? 'bestaetigt' : offers.length ? 'keine_gueltigen' : (b.search_complete ? 'keine_angebote' : 'suche_unvollstaendig'),
      b.search_complete ? 1 : 0, JSON.stringify(b.sources ?? []).slice(0, 20000),
      JSON.stringify(offers.map(compactOffer)).slice(0, 200000), JSON.stringify((b.messages ?? []).slice(0, 30)).slice(0, 8000)));

  const upsertDaily = (o: EvaluatedOffer, series: Series) => {
    const c = o.components!;
    return env.DB.prepare(`INSERT INTO daily_prices (product_id, variant_id, day, series, observed_at, merchant_name, merchant_domain, offer_url, condition, condition_note,
        availability, item_cents, shipping_cents, tax_cents, duty_cents, fees_cents, total_cents, original_currency, original_total_minor, fx_rate, fx_date, fx_source,
        verification, match_info, trust_info, run_id, is_test, shipping_known)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'bestaetigt', ?, ?, ?, ?, ?)
      ON CONFLICT(product_id, variant_id, day, series) DO UPDATE SET
        observed_at = excluded.observed_at, merchant_name = excluded.merchant_name, merchant_domain = excluded.merchant_domain, offer_url = excluded.offer_url,
        condition = excluded.condition, condition_note = excluded.condition_note, availability = excluded.availability, item_cents = excluded.item_cents,
        shipping_cents = excluded.shipping_cents, tax_cents = excluded.tax_cents, duty_cents = excluded.duty_cents, fees_cents = excluded.fees_cents,
        total_cents = excluded.total_cents, original_currency = excluded.original_currency, original_total_minor = excluded.original_total_minor,
        fx_rate = excluded.fx_rate, fx_date = excluded.fx_date, fx_source = excluded.fx_source, match_info = excluded.match_info, trust_info = excluded.trust_info,
        run_id = excluded.run_id, shipping_known = excluded.shipping_known
      WHERE excluded.total_cents < daily_prices.total_cents`)
      .bind(product.id, variantId, day, series, o.checked_at || checkedIso, o.merchant_name, o.domain, o.url, o.condition, o.condition_note ?? null,
        o.availability, c.item_cents, c.shipping_cents ?? 0, c.tax_cents ?? 0, c.duty_cents ?? 0, c.fees_cents ?? 0, o.total_cents!, o.original_currency,
        o.original_total_minor ?? o.total_cents!, o.fx?.rate ?? null, o.fx?.date ?? null, o.fx?.source ?? null,
        JSON.stringify(o.match).slice(0, 4000), JSON.stringify(o.trust).slice(0, 4000), b.run_id, isTest, c.shipping_cents === null ? 0 : 1);
  };
  const latest = (o: EvaluatedOffer, series: Series) => env.DB.prepare('INSERT INTO latest_prices (product_id, variant_id, series, observed_at, data) VALUES (?, ?, ?, ?, ?) ON CONFLICT(product_id, variant_id, series) DO UPDATE SET observed_at = excluded.observed_at, data = excluded.data')
    .bind(product.id, variantId, series, o.checked_at || checkedIso, JSON.stringify(compactOffer(o)));
  if (offEligible) { stmts.push(upsertDaily(offEligible, 'offiziell'), latest(offEligible, 'offiziell')); }
  if (altEligible) { stmts.push(upsertDaily(altEligible, 'alternativ'), latest(altEligible, 'alternativ')); }

  // Bekannte Angebote pflegen: gute neue Treffer merken, wiederholt fehlerhafte deaktivieren
  const FAIL = ['nicht_erreichbar', 'blockiert', 'seite_nicht_verfuegbar', 'kein_treffer', 'fehler'];
  for (const k of (b.known_offer_updates ?? []).slice(0, 40)) {
    if (typeof k.url !== 'string' || !/^https?:\/\//.test(k.url)) continue;
    const failed = FAIL.includes(k.status);
    if (k.source.startsWith('suche:') && (failed || k.score < 45)) continue; // schlechte Suchtreffer nicht merken
    stmts.push(env.DB.prepare(`INSERT INTO known_offers (id, product_id, url, domain, source, last_status, last_match_score, last_seen_at, fail_count, created_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        ON CONFLICT(product_id, url) DO UPDATE SET last_status = excluded.last_status, last_match_score = excluded.last_match_score, last_seen_at = excluded.last_seen_at,
          fail_count = CASE WHEN ? THEN known_offers.fail_count + 1 ELSE 0 END,
          disabled = CASE WHEN ? AND known_offers.fail_count + 1 >= 7 AND known_offers.source != 'manuell' AND known_offers.confirmed_by_user = 0 THEN 1 ELSE known_offers.disabled END`)
      .bind(uid('ko_'), product.id, k.url.slice(0, 2048), String(k.domain).slice(0, 253), k.source.slice(0, 40), k.status, k.score | 0, checkedIso, failed ? 1 : 0, checkedIso, failed ? 1 : 0, failed ? 1 : 0));
  }
  // Produktdaten ergänzen (nur leere Felder) und Laufzähler
  if (official?.extracted) {
    stmts.push(env.DB.prepare('UPDATE products SET gtin = COALESCE(gtin, ?), mpn = COALESCE(mpn, ?), updated_at = updated_at WHERE id = ?')
      .bind(official.extracted.gtin ?? null, official.extracted.mpn ?? null, product.id));
  }
  const productOk = !!official && !['fehler'].includes(official.status) || offers.length > 0;
  stmts.push(env.DB.prepare(`UPDATE runs SET products_ok = products_ok + ?, products_failed = products_failed + ?, heartbeat_at = ? WHERE id = ?`)
    .bind(productOk ? 1 : 0, productOk ? 0 : 1, nowIso(), b.run_id));
  await env.DB.batch(stmts);

  // Tiefstpreis-Erkennung
  const best = pickBest([offEligible, altEligible].filter((o): o is EvaluatedOffer => !!o));
  let notifications = 0;
  let delivered = 0;
  let newLow = false;
  if (best && best.total_cents) {
    const d = decideLow(previousLow, best.total_cents);
    if (d.kind === 'new_low') {
      newLow = true;
      if (product.notify && settings.notifications_enabled) {
        const title = `Neuer Tiefstpreis: ${product.brand ? `${product.brand} ` : ''}${product.name}`.slice(0, 120);
        const body = [
          best.components?.shipping_cents === null
            ? `Jetzt ${formatEuro(best.total_cents)} bei ${best.merchant_name} inklusive Steuern, zzgl. Versand (Versandkosten nicht angegeben).`
            : `Jetzt ${formatEuro(best.total_cents)} bei ${best.merchant_name} inklusive Versand und Steuern.`,
          `Bisheriger Tiefstpreis: ${formatEuro(d.previousLow)}.`,
          `Zusätzliche Ersparnis: ${formatEuro(d.saving)}.`,
          `Artikelzustand: ${CONDITION_LABELS[best.condition]}.`,
        ].join('\n');
        const sent = await sendNotification(env, {
          kind: isTest ? 'test' : 'tiefstpreis', product_id: product.id, variant_id: variantId,
          dedupe_key: lowDedupeKey(product.id, variantId, best.total_cents) + (isTest ? ':test' : ''),
          title, body, url: `/produkt/${product.id}`,
          data: { total_cents: best.total_cents, previous_low: d.previousLow, saving: d.saving, merchant: best.merchant_name, offer_url: best.url, condition: best.condition, day },
        }, opts.appOrigin);
        notifications = sent.created ? 1 : 0;
        delivered = sent.delivered;
      }
    }
  }
  return { notifications, delivered, new_low: newLow };
}

async function result(req: Request, env: Env, _ctx: ExecutionContext): Promise<Response> {
  const b = await readJson<ResultPayload>(req, 3_000_000);
  const run = await env.DB.prepare('SELECT status FROM runs WHERE id = ?').bind(b.run_id).first<{ status: string }>();
  if (!run || run.status !== 'laeuft') return err(409, 'Lauf ist nicht aktiv');
  const r = await processResult(env, b, { appOrigin: new URL(req.url).origin });
  return json({ ok: true, ...r });
}

/** Für Anzeige und Speicherung verkleinerte Angebotsdarstellung. */
export function compactOffer(o: EvaluatedOffer) {
  return {
    url: o.url, domain: o.domain, merchant_name: o.merchant_name, source: o.source, status: o.status, status_detail: o.status_detail?.slice(0, 500),
    condition: o.condition, condition_note: o.condition_note, availability: o.availability, original_currency: o.original_currency,
    original_price_minor: o.original_price_minor, original_total_minor: o.original_total_minor, fx: o.fx, components: o.components,
    total_cents: o.total_cents, complete: o.complete, match: o.match, trust: o.trust, merchant_country: o.merchant_country,
    checked_at: o.checked_at, special_conditions: o.special_conditions, extracted: o.extracted, series: o.series,
  };
}
