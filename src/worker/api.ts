// REST-API für die Web-App (nur nach Anmeldung erreichbar).
import type { Env } from './env';
import { DEFAULT_SETTINGS, getSettings, logEvent, rowToProduct, rowToVariant, saveSettings, type Settings } from './db';
import { err, HttpError, json, nowIso, parseJsonCol, readJson, uid } from './util';
import { extractProduct } from '../shared/extract';
import { checkPublicUrl, canonicalizeUrl } from '../shared/urlsafety';
import { registrableDomain } from '../shared/trust';
import { CATEGORIES, DEFAULT_ALLOWED_CONDITIONS, type Condition } from '../shared/types';
import { isValidHhmm, isValidTimeZone, localDay, nextScheduledRun } from '../shared/time';
import { requestRun } from './scheduler';
import { createMacKey } from './auth';
import { NO_PRICE_ERROR } from './ingest';
import { deliver } from './notify';
import { mapAvailability } from '../shared/conditions';

const ALL_CONDITIONS: Condition[] = ['neu', 'neu_reduziert', 'outlet', 'bware', 'generalueberholt', 'gebraucht', 'defekt', 'unklar'];
const MAX_ACTIVE_PRODUCTS = 20;

// ---------- Validierung ----------
function str(v: unknown, max: number, required = false): string | null {
  if (v === undefined || v === null || v === '') { if (required) throw new HttpError(400, 'Pflichtfeld fehlt'); return null; }
  if (typeof v !== 'string' && typeof v !== 'number') throw new HttpError(400, 'Ungültiger Wert');
  const s = String(v).replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, '').trim();
  if (!s) { if (required) throw new HttpError(400, 'Pflichtfeld fehlt'); return null; }
  return s.slice(0, max);
}
function strList(v: unknown, maxItems: number, maxLen: number): string[] {
  if (!Array.isArray(v)) return [];
  return v.map((x) => str(x, maxLen)).filter((x): x is string => !!x).slice(0, maxItems);
}
function cents(v: unknown): number | null {
  if (v === null || v === undefined || v === '') return null;
  const n = Number(v);
  if (!Number.isInteger(n) || n <= 0 || n > 1e10) throw new HttpError(400, 'Ungültiger Betrag');
  return n;
}
function urlList(v: unknown): string[] {
  return strList(v, 20, 2048).map((u) => { const c = checkPublicUrl(u); if (!c.ok) throw new HttpError(400, `Ungültiger Link: ${c.reason}`); return canonicalizeUrl(c.url.toString()); });
}
function conditions(v: unknown): Condition[] {
  if (!Array.isArray(v)) return DEFAULT_ALLOWED_CONDITIONS;
  const list = v.filter((c): c is Condition => ALL_CONDITIONS.includes(c as Condition));
  return list.length ? list : DEFAULT_ALLOWED_CONDITIONS;
}

// ---------- Produktseite analysieren ----------
async function safeFetchHtml(input: string): Promise<{ url: string; html: string }> {
  let url = input;
  for (let hop = 0; hop < 5; hop++) {
    const c = checkPublicUrl(url);
    if (!c.ok) throw new HttpError(400, c.reason);
    const res = await fetch(c.url.toString(), {
      redirect: 'manual',
      headers: { 'User-Agent': 'Mozilla/5.0 (compatible; PreisTrackerBot/1.0; private Preisbeobachtung)', Accept: 'text/html,application/xhtml+xml', 'Accept-Language': 'de-DE,de;q=0.9,en;q=0.7' },
      signal: AbortSignal.timeout(15000),
    });
    if (res.status >= 300 && res.status < 400) {
      const loc = res.headers.get('location');
      if (!loc) throw new HttpError(502, 'Weiterleitung ohne Ziel');
      url = new URL(loc, c.url).toString();
      continue;
    }
    if (res.status === 403 || res.status === 429 || res.status === 401) throw new HttpError(422, `Der Shop blockiert automatische Abrufe (HTTP ${res.status}). Bitte Produktdaten manuell eintragen.`);
    if (res.status === 404 || res.status === 410) throw new HttpError(422, 'Produktseite nicht gefunden');
    if (!res.ok) throw new HttpError(422, `Shop nicht erreichbar (HTTP ${res.status})`);
    const len = Number(res.headers.get('content-length') ?? '0');
    if (len > 3_000_000) throw new HttpError(422, 'Seite zu groß');
    let html = await res.text();
    if (html.length > 3_000_000) html = html.slice(0, 3_000_000);
    return { url: c.url.toString(), html };
  }
  throw new HttpError(422, 'Zu viele Weiterleitungen');
}

async function analyze(req: Request): Promise<Response> {
  const b = await readJson<{ url: string }>(req, 10000);
  const c = checkPublicUrl(String(b.url ?? ''));
  if (!c.ok) return err(400, c.reason);
  const { url, html } = await safeFetchHtml(c.url.toString());
  const ex = extractProduct(html, url);
  const offer = ex.offers.find((o) => o.price_minor) ?? ex.variants.flatMap((v) => v.offers).find((o) => o.price_minor) ?? null;
  const sizes = [...new Set(ex.variants.map((v) => v.size).filter(Boolean))].slice(0, 60);
  const colors = [...new Set(ex.variants.map((v) => v.color).filter(Boolean))].slice(0, 60);
  return json({
    url: canonicalizeUrl(url), source: ex.source,
    found: ex.source !== 'none',
    product: {
      name: ex.name, brand: ex.brand, model: ex.model, description: ex.description, mpn: ex.mpn, sku: ex.sku, gtin: ex.gtin,
      color: ex.color, size: ex.size, material: ex.material, image_url: ex.image, category_hint: ex.category,
      price_cents: offer && (offer.currency ?? 'EUR') === 'EUR' ? offer.price_minor : null,
      regular_price_cents: offer && (offer.currency ?? 'EUR') === 'EUR' ? offer.regular_price_minor : null,
      currency: offer?.currency ?? null, price_minor: offer?.price_minor ?? null,
      availability: offer ? mapAvailability(offer.availability_raw) : 'unbekannt',
    },
    variants: ex.variants.slice(0, 100).map((v) => ({ name: v.name, size: v.size, color: v.color, gtin: v.gtin, mpn: v.mpn, sku: v.sku, material: v.material, price_minor: v.offers[0]?.price_minor ?? null, currency: v.offers[0]?.currency ?? null, availability: mapAvailability(v.offers[0]?.availability_raw ?? null) })),
    sizes, colors,
  });
}

// ---------- Produkte ----------
interface ProductInput {
  official_url: string; name: string; brand?: string; model?: string; description?: string; mpn?: string; sku?: string; gtin?: string;
  category?: string; image_url?: string; official_price_cents?: number | null; official_regular_price_cents?: number | null; official_currency?: string;
  alt_names?: string[]; extra_links?: string[]; notes?: string; allowed_conditions?: Condition[]; notify?: boolean;
  variant?: { size?: string; size_system?: string; color?: string; color_code?: string; material?: string; fit?: string; gtin?: string; mpn?: string; attributes?: Record<string, string> };
}

function variantFields(v: ProductInput['variant']) {
  const attrs: Record<string, string> = {};
  if (v?.attributes && typeof v.attributes === 'object') {
    for (const [k, val] of Object.entries(v.attributes).slice(0, 20)) { const kk = str(k, 40); const vv = str(val, 120); if (kk && vv) attrs[kk] = vv; }
  }
  const f = {
    size: str(v?.size, 40), size_system: str(v?.size_system, 30), color: str(v?.color, 60), color_code: str(v?.color_code, 40),
    material: str(v?.material, 80), fit: str(v?.fit, 40), gtin: str(v?.gtin, 20)?.replace(/\D/g, '') || null, mpn: str(v?.mpn, 60), attributes: attrs,
  };
  const label = [f.color, f.color_code && `(${f.color_code})`, f.size && `Größe ${f.size}${f.size_system ? ` ${f.size_system}` : ''}`, f.material, f.fit, ...Object.entries(attrs).map(([k, val]) => `${k}: ${val}`)].filter(Boolean).join(' · ') || 'Standard';
  return { ...f, label };
}

function sameVariant(a: Record<string, unknown> | null, b: ReturnType<typeof variantFields>): boolean {
  if (!a) return false;
  return (['size', 'size_system', 'color', 'color_code', 'material', 'fit', 'gtin', 'mpn'] as const).every((k) => (a[k] ?? null) === (b[k] ?? null))
    && JSON.stringify(parseJsonCol(a.attributes, {})) === JSON.stringify(b.attributes);
}

async function createProduct(req: Request, env: Env): Promise<Response> {
  const b = await readJson<ProductInput>(req, 100000);
  const active = await env.DB.prepare("SELECT COUNT(*) AS n FROM products WHERE status = 'active' AND is_test = 0").first<{ n: number }>();
  if ((active?.n ?? 0) >= MAX_ACTIVE_PRODUCTS) return err(409, `Es können höchstens ${MAX_ACTIVE_PRODUCTS} Produkte gleichzeitig aktiv überwacht werden. Bitte pausieren oder archivieren Sie zuerst ein Produkt.`);
  const c = checkPublicUrl(String(b.official_url ?? ''));
  if (!c.ok) return err(400, c.reason);
  const id = uid('p_');
  const vid = uid('v_');
  const now = nowIso();
  const v = variantFields(b.variant);
  const settings = await getSettings(env);
  const category = b.category && b.category in CATEGORIES ? b.category : 'sonstiges';
  const extra = urlList(b.extra_links);
  const stmts = [
    env.DB.prepare(`INSERT INTO products (id, status, official_url, name, brand, model, description, mpn, sku, gtin, category, image_url, official_price_cents, official_regular_price_cents,
        official_currency, alt_names, extra_links, notes, allowed_conditions, notify, current_variant_id, created_at, updated_at)
      VALUES (?, 'active', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`)
      .bind(id, canonicalizeUrl(c.url.toString()), str(b.name, 200, true), str(b.brand, 80), str(b.model, 120), str(b.description, 2000), str(b.mpn, 60), str(b.sku, 60),
        str(b.gtin, 20)?.replace(/\D/g, '') || null, category, imageUrl(b.image_url), cents(b.official_price_cents), cents(b.official_regular_price_cents), str(b.official_currency, 3),
        JSON.stringify(strList(b.alt_names, 10, 200)), JSON.stringify(extra), str(b.notes, 4000),
        JSON.stringify(b.allowed_conditions ? conditions(b.allowed_conditions) : settings.default_allowed_conditions), b.notify === false ? 0 : 1, vid, now, now),
    env.DB.prepare('INSERT INTO variants (id, product_id, size, size_system, color, color_code, material, fit, gtin, mpn, attributes, label, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)')
      .bind(vid, id, v.size, v.size_system, v.color, v.color_code, v.material, v.fit, v.gtin, v.mpn, JSON.stringify(v.attributes), v.label, now),
    ...extra.map((u) => env.DB.prepare('INSERT OR IGNORE INTO known_offers (id, product_id, url, domain, source, created_at) VALUES (?, ?, ?, ?, ?, ?)')
      .bind(uid('ko_'), id, u, registrableDomain(new URL(u).hostname), 'manuell', now)),
  ];
  await env.DB.batch(stmts);
  await logEvent(env, 'info', 'produkte', `Produkt hinzugefügt: ${b.name}`);
  return json({ id }, 201);
}

function imageUrl(v: unknown): string | null {
  const s = str(v, 2048);
  if (!s) return null;
  try { const u = new URL(s); return u.protocol === 'https:' || u.protocol === 'http:' ? u.toString() : null; } catch { return null; }
}

async function updateProduct(req: Request, env: Env, id: string): Promise<Response> {
  const b = await readJson<ProductInput>(req, 100000);
  const cur = await env.DB.prepare('SELECT * FROM products WHERE id = ?').bind(id).first<Record<string, unknown>>();
  if (!cur) return err(404, 'Produkt nicht gefunden');
  const c = checkPublicUrl(String(b.official_url ?? cur.official_url));
  if (!c.ok) return err(400, c.reason);
  const now = nowIso();
  const stmts: D1PreparedStatement[] = [];
  let variantId = cur.current_variant_id as string;
  let variantChanged = false;
  if (b.variant) {
    const v = variantFields(b.variant);
    const curV = variantId ? await env.DB.prepare('SELECT * FROM variants WHERE id = ?').bind(variantId).first<Record<string, unknown>>() : null;
    if (!sameVariant(curV, v)) {
      // Preisrelevante Variante geändert: neue Variantenhistorie anlegen, alte bleibt erhalten.
      // Existiert die Variante bereits (früher genutzt), wird sie wieder aktiviert.
      const existing = await env.DB.prepare('SELECT * FROM variants WHERE product_id = ?').bind(id).all<Record<string, unknown>>();
      const reuse = (existing.results ?? []).find((r) => sameVariant(r, v));
      if (variantId) stmts.push(env.DB.prepare('UPDATE variants SET retired_at = ? WHERE id = ?').bind(now, variantId));
      if (reuse) { variantId = reuse.id as string; stmts.push(env.DB.prepare('UPDATE variants SET retired_at = NULL WHERE id = ?').bind(variantId)); }
      else {
        variantId = uid('v_');
        stmts.push(env.DB.prepare('INSERT INTO variants (id, product_id, size, size_system, color, color_code, material, fit, gtin, mpn, attributes, label, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)')
          .bind(variantId, id, v.size, v.size_system, v.color, v.color_code, v.material, v.fit, v.gtin, v.mpn, JSON.stringify(v.attributes), v.label, now));
      }
      variantChanged = true;
    }
  }
  const category = b.category && b.category in CATEGORIES ? b.category : (cur.category as string);
  const extra = b.extra_links ? urlList(b.extra_links) : parseJsonCol<string[]>(cur.extra_links, []);
  stmts.push(env.DB.prepare(`UPDATE products SET official_url = ?, name = ?, brand = ?, model = ?, description = ?, mpn = ?, sku = ?, gtin = ?, category = ?, image_url = ?,
      official_price_cents = ?, official_regular_price_cents = ?, official_currency = ?, alt_names = ?, extra_links = ?, notes = ?, allowed_conditions = ?, notify = ?,
      current_variant_id = ?, updated_at = ? WHERE id = ?`)
    .bind(canonicalizeUrl(c.url.toString()), str(b.name ?? cur.name, 200, true), str(b.brand, 80), str(b.model, 120), str(b.description, 2000), str(b.mpn, 60), str(b.sku, 60),
      str(b.gtin, 20)?.replace(/\D/g, '') || null, category, imageUrl(b.image_url), cents(b.official_price_cents), cents(b.official_regular_price_cents), str(b.official_currency, 3),
      JSON.stringify(strList(b.alt_names, 10, 200)), JSON.stringify(extra), str(b.notes, 4000), JSON.stringify(conditions(b.allowed_conditions)),
      b.notify === false ? 0 : 1, variantId, now, id));
  for (const u of extra) stmts.push(env.DB.prepare('INSERT OR IGNORE INTO known_offers (id, product_id, url, domain, source, created_at) VALUES (?, ?, ?, ?, ?, ?)').bind(uid('ko_'), id, u, registrableDomain(new URL(u).hostname), 'manuell', now));
  await env.DB.batch(stmts);
  return json({ ok: true, variant_changed: variantChanged, variant_id: variantId });
}

async function setStatus(req: Request, env: Env, id: string): Promise<Response> {
  const b = await readJson<{ status: string }>(req);
  if (!['active', 'paused', 'archived'].includes(b.status)) return err(400, 'Ungültiger Status');
  if (b.status === 'active') {
    const active = await env.DB.prepare("SELECT COUNT(*) AS n FROM products WHERE status = 'active' AND is_test = 0 AND id != ?").bind(id).first<{ n: number }>();
    if ((active?.n ?? 0) >= MAX_ACTIVE_PRODUCTS) return err(409, `Höchstens ${MAX_ACTIVE_PRODUCTS} aktive Produkte möglich.`);
  }
  const r = await env.DB.prepare('UPDATE products SET status = ?, archived_at = CASE WHEN ? = \'archived\' THEN ? ELSE NULL END, updated_at = ? WHERE id = ?').bind(b.status, b.status, nowIso(), nowIso(), id).run();
  if (!r.meta.changes) return err(404, 'Produkt nicht gefunden');
  return json({ ok: true });
}

async function deleteProduct(env: Env, id: string): Promise<Response> {
  await env.DB.batch([
    env.DB.prepare('DELETE FROM daily_prices WHERE product_id = ?').bind(id),
    env.DB.prepare('DELETE FROM latest_prices WHERE product_id = ?').bind(id),
    env.DB.prepare('DELETE FROM checks WHERE product_id = ?').bind(id),
    env.DB.prepare('DELETE FROM known_offers WHERE product_id = ?').bind(id),
    env.DB.prepare('DELETE FROM variants WHERE product_id = ?').bind(id),
    env.DB.prepare('DELETE FROM products WHERE id = ?').bind(id),
  ]);
  return json({ ok: true });
}

// ---------- Übersicht (Dashboard, Heatmap, Produktliste) ----------
async function overview(env: Env, url: URL): Promise<Response> {
  const includeArchived = url.searchParams.get('archiv') === '1';
  const prods = await env.DB.prepare(`SELECT p.*, v.label AS variant_label, v.size AS v_size, v.color AS v_color FROM products p LEFT JOIN variants v ON v.id = p.current_variant_id
      WHERE p.is_test = 0 AND ${includeArchived ? "p.status = 'archived'" : "p.status != 'archived'"} ORDER BY p.created_at`).all<Record<string, unknown>>();
  const products = (prods.results ?? []).map((r) => ({ ...rowToProduct(r), variant_label: r.variant_label ?? null, variant_size: r.v_size ?? null, variant_color: r.v_color ?? null }));
  // Kompakte Preisreihen: [Tag, offiziell, alternativ, Händler(alt), Zustand(alt), Zustand(off)]
  const rows = await env.DB.prepare(`SELECT d.product_id, d.day, d.series, d.total_cents, d.merchant_name, d.condition, d.shipping_known FROM daily_prices d
      JOIN products p ON p.id = d.product_id AND d.variant_id = p.current_variant_id WHERE d.is_test = 0 ORDER BY d.day`).all<{ product_id: string; day: string; series: string; total_cents: number; merchant_name: string; condition: string; shipping_known: number }>();
  const series: Record<string, Record<string, { o: number | null; a: number | null; om: string | null; am: string | null; oc: string | null; ac: string | null; os: number; as: number }>> = {};
  for (const r of rows.results ?? []) {
    const p = (series[r.product_id] ??= {});
    const d = (p[r.day] ??= { o: null, a: null, om: null, am: null, oc: null, ac: null, os: 1, as: 1 });
    if (r.series === 'offiziell') { d.o = r.total_cents; d.om = r.merchant_name; d.oc = r.condition; d.os = r.shipping_known ?? 1; } else { d.a = r.total_cents; d.am = r.merchant_name; d.ac = r.condition; d.as = r.shipping_known ?? 1; }
  }
  const latestChecks = await env.DB.prepare(`SELECT c.product_id, c.checked_at, c.official_status, c.alternative_status, c.search_complete, c.messages FROM checks c
      JOIN (SELECT product_id, MAX(checked_at) AS m FROM checks GROUP BY product_id) x ON x.product_id = c.product_id AND x.m = c.checked_at`).all<Record<string, unknown>>();
  const latest = await env.DB.prepare('SELECT l.product_id, l.series, l.observed_at, l.data FROM latest_prices l JOIN products p ON p.id = l.product_id AND l.variant_id = p.current_variant_id').all<Record<string, unknown>>();
  const latestMap: Record<string, Record<string, unknown>> = {};
  for (const l of latest.results ?? []) { const d = parseJsonCol<Record<string, unknown>>(l.data, {}); (latestMap[l.product_id as string] ??= {})[l.series as string] = { ...d, observed_at: l.observed_at }; }
  const status = await systemStatus(env);
  const unread = await env.DB.prepare('SELECT COUNT(*) AS n FROM notifications WHERE read_at IS NULL').first<{ n: number }>();
  const lowNotifs = await env.DB.prepare("SELECT product_id, created_at, data FROM notifications WHERE kind = 'tiefstpreis' ORDER BY created_at DESC LIMIT 30").all<Record<string, unknown>>();
  return json({
    products,
    series: Object.fromEntries(Object.entries(series).map(([pid, days]) => [pid, Object.entries(days).map(([day, d]) => [day, d.o, d.a, d.am, d.ac, d.oc, d.om, d.os === 0 ? 1 : 0, d.as === 0 ? 1 : 0])])),
    checks: Object.fromEntries((latestChecks.results ?? []).map((c) => [c.product_id, { ...c, messages: parseJsonCol(c.messages, []) }])),
    latest: latestMap,
    status,
    unread_notifications: unread?.n ?? 0,
    recent_lows: (lowNotifs.results ?? []).map((n) => ({ product_id: n.product_id, created_at: n.created_at, ...parseJsonCol<Record<string, unknown>>(n.data, {}) })),
  });
}

async function productDetail(env: Env, id: string): Promise<Response> {
  const p = await env.DB.prepare('SELECT * FROM products WHERE id = ?').bind(id).first<Record<string, unknown>>();
  if (!p) return err(404, 'Produkt nicht gefunden');
  const product = rowToProduct(p);
  const variants = (await env.DB.prepare('SELECT * FROM variants WHERE product_id = ? ORDER BY created_at').bind(id).all<Record<string, unknown>>()).results?.map(rowToVariant) ?? [];
  const history = await env.DB.prepare('SELECT * FROM daily_prices WHERE product_id = ? AND variant_id = ? AND is_test = 0 ORDER BY day, series').bind(id, product.current_variant_id ?? '').all<Record<string, unknown>>();
  const counts = await env.DB.prepare('SELECT variant_id, COUNT(*) AS n, MIN(day) AS first, MAX(day) AS last FROM daily_prices WHERE product_id = ? GROUP BY variant_id').bind(id).all<Record<string, unknown>>();
  const check = await env.DB.prepare('SELECT * FROM checks WHERE product_id = ? ORDER BY checked_at DESC LIMIT 1').bind(id).first<Record<string, unknown>>();
  const lastOk = await env.DB.prepare('SELECT MAX(observed_at) AS t FROM daily_prices WHERE product_id = ? AND variant_id = ?').bind(id, product.current_variant_id ?? '').first<{ t: string | null }>();
  const known = await env.DB.prepare('SELECT * FROM known_offers WHERE product_id = ? ORDER BY confirmed_by_user DESC, last_seen_at DESC').bind(id).all<Record<string, unknown>>();
  const latest = await env.DB.prepare('SELECT series, observed_at, data FROM latest_prices WHERE product_id = ? AND variant_id = ?').bind(id, product.current_variant_id ?? '').all<Record<string, unknown>>();
  return json({
    product, variants, variant_counts: counts.results ?? [],
    history: (history.results ?? []).map((h) => ({ ...h, match_info: parseJsonCol(h.match_info, null), trust_info: parseJsonCol(h.trust_info, null) })),
    last_check: check ? { ...check, offers: parseJsonCol(check.offers, []), sources: parseJsonCol(check.sources, []), messages: parseJsonCol(check.messages, []) } : null,
    last_success_at: lastOk?.t ?? null,
    known_offers: known.results ?? [],
    latest: Object.fromEntries((latest.results ?? []).map((l) => [l.series, { ...parseJsonCol<Record<string, unknown>>(l.data, {}), observed_at: l.observed_at }])),
  });
}

async function dayDetail(env: Env, id: string, day: string): Promise<Response> {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(day)) return err(400, 'Datum ungültig');
  const p = await env.DB.prepare('SELECT current_variant_id FROM products WHERE id = ?').bind(id).first<{ current_variant_id: string }>();
  if (!p) return err(404, 'Produkt nicht gefunden');
  const rows = await env.DB.prepare('SELECT * FROM daily_prices WHERE product_id = ? AND variant_id = ? AND day = ?').bind(id, p.current_variant_id, day).all<Record<string, unknown>>();
  return json({ day, rows: (rows.results ?? []).map((h) => ({ ...h, match_info: parseJsonCol(h.match_info, null), trust_info: parseJsonCol(h.trust_info, null) })) });
}

async function knownOffer(req: Request, env: Env, id: string): Promise<Response> {
  const b = await readJson<{ url: string; confirmed?: boolean; disabled?: boolean }>(req, 10000);
  const c = checkPublicUrl(String(b.url ?? ''));
  if (!c.ok) return err(400, c.reason);
  const u = canonicalizeUrl(c.url.toString());
  await env.DB.prepare(`INSERT INTO known_offers (id, product_id, url, domain, source, confirmed_by_user, disabled, created_at) VALUES (?, ?, ?, ?, 'manuell', ?, ?, ?)
      ON CONFLICT(product_id, url) DO UPDATE SET confirmed_by_user = excluded.confirmed_by_user, disabled = excluded.disabled, fail_count = 0`)
    .bind(uid('ko_'), id, u, registrableDomain(c.url.hostname), b.confirmed ? 1 : 0, b.disabled ? 1 : 0, nowIso()).run();
  return json({ ok: true });
}

// ---------- Systemstatus ----------
export async function systemStatus(env: Env) {
  const settings = await getSettings(env);
  const now = new Date();
  const today = localDay(now, settings.timezone);
  const lastRun = await env.DB.prepare("SELECT * FROM runs WHERE status NOT IN ('angefordert') ORDER BY requested_at DESC LIMIT 1").first<Record<string, unknown>>();
  const lastOk = await env.DB.prepare("SELECT * FROM runs WHERE status IN ('erfolgreich','teilweise') ORDER BY finished_at DESC LIMIT 1").first<Record<string, unknown>>();
  const running = await env.DB.prepare("SELECT * FROM runs WHERE status IN ('laeuft','angefordert') ORDER BY requested_at DESC LIMIT 1").first<Record<string, unknown>>();
  const todayDone = await env.DB.prepare("SELECT id FROM runs WHERE run_day = ? AND trigger IN ('zeitplan','nachholen','zeitplan_github','mac_taeglich') AND (status IN ('erfolgreich','teilweise') OR (status = 'fehlgeschlagen' AND error = ?))").bind(today, NO_PRICE_ERROR).first();
  const macRows = await env.DB.prepare("SELECT key, value FROM settings WHERE key IN ('mac_last_seen','mac_key_created')").all<{ key: string; value: string }>();
  const macInfo: Record<string, string | null> = { mac_last_seen: null, mac_key_created: null };
  for (const r of macRows.results ?? []) macInfo[r.key] = parseJsonCol(r.value, null);
  const recentRuns = await env.DB.prepare('SELECT id, run_day, trigger, status, requested_at, started_at, finished_at, products_total, products_ok, products_failed, products_priced, error, github_run_url, sources FROM runs ORDER BY requested_at DESC LIMIT 15').all<Record<string, unknown>>();
  const month = now.toISOString().slice(0, 7);
  const usage = await env.DB.prepare('SELECT provider, calls, errors FROM api_usage WHERE month = ?').bind(month).all<Record<string, unknown>>();
  const events = await env.DB.prepare("SELECT at, level, source, message FROM event_log WHERE level != 'info' ORDER BY at DESC LIMIT 20").all<Record<string, unknown>>();
  // Ausgefallene Tage der letzten 7 Tage erkennen
  const days = await env.DB.prepare("SELECT DISTINCT run_day FROM runs WHERE status IN ('erfolgreich','teilweise') AND run_day >= ?").bind(localDay(new Date(now.getTime() - 8 * 86400000), settings.timezone)).all<{ run_day: string }>();
  const okDays = new Set((days.results ?? []).map((d) => d.run_day));
  const firstProduct = await env.DB.prepare('SELECT MIN(created_at) AS t FROM products').first<{ t: string | null }>();
  const missed: string[] = [];
  for (let i = 1; i <= 7; i++) {
    const d = localDay(new Date(now.getTime() - i * 86400000), settings.timezone);
    if (firstProduct?.t && d >= localDay(new Date(firstProduct.t), settings.timezone) && !okDays.has(d)) missed.push(d);
  }
  return {
    now: now.toISOString(), today, check_time: settings.check_time, timezone: settings.timezone,
    next_run: nextScheduledRun(now, settings.check_time, settings.timezone, !!todayDone).toISOString(),
    today_done: !!todayDone,
    last_run: lastRun ? { ...lastRun, sources: parseJsonCol(lastRun.sources, []) } : null,
    last_success: lastOk ? { id: lastOk.id, finished_at: lastOk.finished_at, status: lastOk.status } : null,
    running: running ?? null,
    recent_runs: (recentRuns.results ?? []).map((r) => ({ ...r, sources: parseJsonCol(r.sources, []) })),
    usage: (usage.results ?? []), quotas: { tavily: 1000, exa: 1000, brave: 1000, ebay: 150000 }, budget_pct: settings.search_budget_pct,
    missed_days: missed,
    run_mode: settings.run_mode,
    mac: { last_seen: macInfo.mac_last_seen, key_created: macInfo.mac_key_created },
    problems: events.results ?? [],
    config: {
      github_dispatch: !!env.GITHUB_DISPATCH_TOKEN && !!env.GITHUB_REPO,
      push: !!env.VAPID_PUBLIC_KEY && !!env.VAPID_PRIVATE_KEY,
    },
  };
}

// ---------- Datensicherung ----------
const BACKUP_TABLES = ['settings', 'products', 'variants', 'merchants', 'known_offers', 'daily_prices', 'latest_prices', 'notifications', 'fx_rates', 'api_usage', 'runs'] as const;
const PK: Record<string, string> = { settings: 'key', products: 'id', variants: 'id', merchants: 'domain', known_offers: 'id', daily_prices: 'product_id, variant_id, day, series', latest_prices: 'product_id, variant_id, series', notifications: 'id', fx_rates: 'day, currency', api_usage: 'month, provider', runs: 'id' };

async function exportChunk(env: Env, url: URL): Promise<Response> {
  const table = url.searchParams.get('table') ?? '';
  if (!(BACKUP_TABLES as readonly string[]).includes(table)) return json({ tables: BACKUP_TABLES, format: 'preis-tracker-backup', version: 1 });
  const offset = Math.max(0, Number(url.searchParams.get('offset') ?? '0') | 0);
  const limit = 1000;
  const rows = await env.DB.prepare(`SELECT * FROM ${table} ORDER BY ${PK[table]} LIMIT ? OFFSET ?`).bind(limit, offset).all();
  return json({ table, offset, rows: rows.results ?? [], done: (rows.results?.length ?? 0) < limit });
}

const TABLE_COLUMNS: Record<string, string[] | null> = {};
async function columns(env: Env, table: string): Promise<string[]> {
  if (TABLE_COLUMNS[table]) return TABLE_COLUMNS[table]!;
  const info = await env.DB.prepare(`PRAGMA table_info(${table})`).all<{ name: string }>();
  TABLE_COLUMNS[table] = (info.results ?? []).map((c) => c.name);
  return TABLE_COLUMNS[table]!;
}

async function importChunk(req: Request, env: Env): Promise<Response> {
  const b = await readJson<{ action: 'begin' | 'rows' | 'finish'; table?: string; rows?: Record<string, unknown>[]; confirm?: string }>(req, 4_000_000);
  if (b.action === 'begin') {
    if (b.confirm !== 'ERSETZEN') return err(400, 'Bestätigung fehlt');
    // Löschen in Abhängigkeitsreihenfolge; Push-Abos und Protokoll bleiben erhalten
    await env.DB.batch(['checks', 'latest_prices', 'daily_prices', 'known_offers', 'notifications', 'variants', 'products', 'merchants', 'fx_rates', 'api_usage', 'runs', 'settings'].map((t) => env.DB.prepare(`DELETE FROM ${t}`)));
    await logEvent(env, 'warnung', 'sicherung', 'Datensicherung wird eingespielt – vorhandene Daten wurden ersetzt');
    return json({ ok: true });
  }
  if (b.action === 'rows') {
    const table = b.table ?? '';
    if (!(BACKUP_TABLES as readonly string[]).includes(table)) return err(400, 'Unbekannte Tabelle');
    const cols = await columns(env, table);
    const rows = (b.rows ?? []).slice(0, 1000);
    const stmts = rows.map((r) => {
      const keys = Object.keys(r).filter((k) => cols.includes(k));
      return env.DB.prepare(`INSERT OR REPLACE INTO ${table} (${keys.join(', ')}) VALUES (${keys.map(() => '?').join(', ')})`).bind(...keys.map((k) => { const v = r[k]; return v === undefined ? null : typeof v === 'object' && v !== null ? JSON.stringify(v) : v; }));
    });
    for (let i = 0; i < stmts.length; i += 100) await env.DB.batch(stmts.slice(i, i + 100));
    return json({ ok: true, imported: stmts.length });
  }
  await logEvent(env, 'info', 'sicherung', 'Datensicherung erfolgreich eingespielt');
  return json({ ok: true });
}

// ---------- Router ----------
export async function handleApi(req: Request, env: Env, url: URL): Promise<Response> {
  const path = url.pathname;
  const m = req.method;
  let mm: RegExpExecArray | null;

  if (path === '/api/overview' && m === 'GET') return overview(env, url);
  if (path === '/api/products/analyze' && m === 'POST') return analyze(req);
  if (path === '/api/products' && m === 'POST') return createProduct(req, env);
  if ((mm = /^\/api\/products\/([\w-]+)$/.exec(path))) {
    if (m === 'GET') return productDetail(env, mm[1]);
    if (m === 'PUT') return updateProduct(req, env, mm[1]);
    if (m === 'DELETE') return deleteProduct(env, mm[1]);
  }
  if ((mm = /^\/api\/products\/([\w-]+)\/status$/.exec(path)) && m === 'POST') return setStatus(req, env, mm[1]);
  if ((mm = /^\/api\/products\/([\w-]+)\/days\/([\d-]+)$/.exec(path)) && m === 'GET') return dayDetail(env, mm[1], mm[2]);
  if ((mm = /^\/api\/products\/([\w-]+)\/offers$/.exec(path)) && m === 'POST') return knownOffer(req, env, mm[1]);
  if ((mm = /^\/api\/products\/([\w-]+)\/check$/.exec(path)) && m === 'POST') {
    const r = await requestRun(env, 'manuell_produkt', mm[1]);
    return r.ok ? json(r, 202) : err(502, r.detail);
  }
  if (path === '/api/runs' && m === 'POST') {
    const running = await env.DB.prepare("SELECT id FROM runs WHERE status IN ('laeuft','angefordert')").first();
    if (running) return err(409, 'Es läuft bereits eine Prüfung');
    const r = await requestRun(env, 'manuell', null);
    return r.ok ? json(r, 202) : err(502, r.detail);
  }
  if ((mm = /^\/api\/runs\/([\w-]+)\/cancel$/.exec(path)) && m === 'POST') {
    await env.DB.prepare("UPDATE runs SET status = 'abgebrochen', error = 'Von Ihnen abgebrochen', finished_at = ? WHERE id = ? AND status IN ('laeuft','angefordert')").bind(nowIso(), mm[1]).run();
    return json({ ok: true });
  }
  if (path === '/api/status' && m === 'GET') return json(await systemStatus(env));
  if (path === '/api/checks' && m === 'GET') {
    const pid = url.searchParams.get('product_id');
    const rows = await env.DB.prepare('SELECT * FROM checks WHERE product_id = ? ORDER BY checked_at DESC LIMIT 10').bind(pid).all<Record<string, unknown>>();
    return json((rows.results ?? []).map((c) => ({ ...c, offers: parseJsonCol(c.offers, []), sources: parseJsonCol(c.sources, []), messages: parseJsonCol(c.messages, []) })));
  }
  if (path === '/api/log' && m === 'GET') {
    const rows = await env.DB.prepare('SELECT * FROM event_log ORDER BY at DESC LIMIT 200').all();
    return json(rows.results ?? []);
  }

  // Mac verbinden: neuen Mac-Schlüssel erzeugen (wird als Datei heruntergeladen, nie angezeigt)
  if (path === '/api/mac/schluessel' && m === 'POST') {
    const key = await createMacKey(env);
    await env.DB.prepare("INSERT INTO settings (key, value) VALUES ('mac_key_created', ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value").bind(JSON.stringify(nowIso())).run();
    await logEvent(env, 'info', 'mac', 'Neuer Mac-Schlüssel erzeugt (ein älterer Schlüssel ist damit ungültig)');
    return json({ app_url: env.APP_URL || url.origin, key, erstellt: nowIso() });
  }

  // Einstellungen
  if (path === '/api/settings' && m === 'GET') return json(await getSettings(env));
  if (path === '/api/settings' && m === 'PUT') {
    const b = await readJson<Partial<Settings>>(req, 20000);
    const patch: Partial<Settings> = {};
    if (b.check_time !== undefined) { if (!isValidHhmm(b.check_time)) return err(400, 'Uhrzeit ungültig (HH:MM)'); patch.check_time = b.check_time; }
    if (b.timezone !== undefined) { if (!isValidTimeZone(b.timezone)) return err(400, 'Zeitzone ungültig'); patch.timezone = b.timezone; }
    if (b.currency !== undefined) { if (b.currency !== 'EUR') return err(400, 'Derzeit wird nur Euro als Standardwährung unterstützt'); patch.currency = 'EUR'; }
    if (b.country !== undefined) { if (b.country !== 'DE') return err(400, 'Derzeit wird nur Deutschland als Lieferland unterstützt'); patch.country = 'DE'; }
    if (b.postal_code !== undefined) { if (b.postal_code && !/^\d{5}$/.test(b.postal_code)) return err(400, 'Postleitzahl ungültig'); patch.postal_code = b.postal_code || null; }
    if (b.default_allowed_conditions !== undefined) patch.default_allowed_conditions = conditions(b.default_allowed_conditions);
    if (b.notifications_enabled !== undefined) patch.notifications_enabled = !!b.notifications_enabled;
    if (b.search_budget_pct !== undefined) patch.search_budget_pct = Math.min(100, Math.max(10, Number(b.search_budget_pct) | 0));
    if (b.max_new_candidates !== undefined) patch.max_new_candidates = Math.min(10, Math.max(0, Number(b.max_new_candidates) | 0));
    if (b.theme !== undefined && ['auto', 'hell', 'dunkel'].includes(b.theme)) patch.theme = b.theme;
    if (b.run_mode !== undefined && ['cloud', 'mac'].includes(b.run_mode)) patch.run_mode = b.run_mode;
    await saveSettings(env, patch);
    return json({ ...DEFAULT_SETTINGS, ...(await getSettings(env)) });
  }

  // Händler
  if (path === '/api/merchants' && m === 'GET') {
    const rows = await env.DB.prepare('SELECT * FROM merchants ORDER BY list_status DESC, domain').all<Record<string, unknown>>();
    return json((rows.results ?? []).map((r) => ({ ...r, trust_reasons: parseJsonCol(r.trust_reasons, []), shipping_rule: parseJsonCol(r.shipping_rule, null), signals: undefined })));
  }
  if ((mm = /^\/api\/merchants\/([a-z0-9.-]+)$/.exec(path)) && m === 'PUT') {
    const b = await readJson<{ name?: string; country?: string; manual_override?: string | null; list_status?: string; ships_to_de?: string; duties_included?: boolean; shipping_rule?: { flat_cents: number; free_from_cents: number | null } | null }>(req, 20000);
    const domain = registrableDomain(mm[1]);
    const ov = b.manual_override && ['vertrauenswuerdig', 'wahrscheinlich', 'nicht_pruefbar', 'verdaechtig'].includes(b.manual_override) ? b.manual_override : null;
    const ls = b.list_status && ['none', 'allow', 'block'].includes(b.list_status) ? b.list_status : 'none';
    const sd = b.ships_to_de && ['ja', 'nein', 'unbekannt'].includes(b.ships_to_de) ? b.ships_to_de : 'unbekannt';
    let rule: string | null = null;
    if (b.shipping_rule) {
      const f = Number(b.shipping_rule.flat_cents); const fr = b.shipping_rule.free_from_cents === null ? null : Number(b.shipping_rule.free_from_cents);
      if (!Number.isInteger(f) || f < 0 || (fr !== null && (!Number.isInteger(fr) || fr < 0))) return err(400, 'Versandregel ungültig');
      rule = JSON.stringify({ flat_cents: f, free_from_cents: fr });
    }
    const country = b.country && /^[A-Z]{2}$/.test(b.country) ? b.country : null;
    await env.DB.prepare(`INSERT INTO merchants (domain, name, country, manual_override, list_status, ships_to_de, duties_included, shipping_rule, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        ON CONFLICT(domain) DO UPDATE SET name = COALESCE(excluded.name, merchants.name), country = COALESCE(excluded.country, merchants.country), manual_override = excluded.manual_override,
          list_status = excluded.list_status, ships_to_de = excluded.ships_to_de, duties_included = excluded.duties_included, shipping_rule = excluded.shipping_rule, updated_at = excluded.updated_at`)
      .bind(domain, str(b.name, 120), country, ov, ls, sd, b.duties_included ? 1 : 0, rule, nowIso(), nowIso()).run();
    return json({ ok: true });
  }

  // Benachrichtigungen
  if (path === '/api/notifications' && m === 'GET') {
    const rows = await env.DB.prepare('SELECT * FROM notifications ORDER BY created_at DESC LIMIT 300').all<Record<string, unknown>>();
    return json((rows.results ?? []).map((n) => ({ ...n, data: parseJsonCol(n.data, {}), delivery_log: parseJsonCol(n.delivery_log, []) })));
  }
  if (path === '/api/notifications/read' && m === 'POST') {
    await env.DB.prepare('UPDATE notifications SET read_at = ? WHERE read_at IS NULL').bind(nowIso()).run();
    return json({ ok: true });
  }

  // Push-Geräte
  if (path === '/api/push/vapid' && m === 'GET') return json({ publicKey: env.VAPID_PUBLIC_KEY || null });
  if (path === '/api/push/devices' && m === 'GET') {
    const rows = await env.DB.prepare('SELECT id, device_name, user_agent, created_at, last_success_at, last_error, fail_count, substr(endpoint, 1, 40) AS endpoint_hint FROM push_subscriptions ORDER BY created_at').all();
    return json(rows.results ?? []);
  }
  if (path === '/api/push/subscribe' && m === 'POST') {
    const b = await readJson<{ endpoint: string; keys: { p256dh: string; auth: string }; device_name?: string }>(req, 10000);
    const c = checkPublicUrl(String(b.endpoint ?? ''));
    if (!c.ok || c.url.protocol !== 'https:') return err(400, 'Ungültiger Push-Endpunkt');
    if (!/^[A-Za-z0-9_-]{80,100}$/.test(b.keys?.p256dh ?? '') || !/^[A-Za-z0-9_-]{16,30}$/.test(b.keys?.auth ?? '')) return err(400, 'Ungültige Schlüssel');
    await env.DB.prepare(`INSERT INTO push_subscriptions (id, endpoint, p256dh, auth, device_name, user_agent, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)
        ON CONFLICT(endpoint) DO UPDATE SET p256dh = excluded.p256dh, auth = excluded.auth, device_name = excluded.device_name, fail_count = 0, last_error = NULL`)
      .bind(uid('sub_'), b.endpoint, b.keys.p256dh, b.keys.auth, str(b.device_name, 60) ?? 'Gerät', str(req.headers.get('user-agent'), 300), nowIso()).run();
    return json({ ok: true });
  }
  if ((mm = /^\/api\/push\/devices\/([\w-]+)$/.exec(path)) && m === 'DELETE') {
    await env.DB.prepare('DELETE FROM push_subscriptions WHERE id = ?').bind(mm[1]).run();
    return json({ ok: true });
  }
  if (path === '/api/push/test' && m === 'POST') {
    const id = uid('ntf_');
    const n = { kind: 'test', title: 'Testbenachrichtigung', body: `Push-Benachrichtigungen funktionieren. Gesendet am ${new Intl.DateTimeFormat('de-DE', { dateStyle: 'medium', timeStyle: 'short', timeZone: 'Europe/Berlin' }).format(new Date())}.`, url: '/benachrichtigungen' };
    await env.DB.prepare('INSERT INTO notifications (id, kind, dedupe_key, title, body, url, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)').bind(id, n.kind, `test:${id}`, n.title, n.body, n.url, nowIso()).run();
    const delivered = await deliver(env, id, n, url.origin);
    return json({ ok: true, delivered });
  }

  // Datensicherung
  if (path === '/api/backup' && m === 'GET') return exportChunk(env, url);
  if (path === '/api/backup' && m === 'POST') return importChunk(req, env);

  return err(404, 'Unbekannter Endpunkt');
}
