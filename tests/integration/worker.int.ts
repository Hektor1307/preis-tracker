// Integrationstest: startet den echten Worker lokal (wrangler dev, lokale D1-Datenbank)
// und prüft Speicherung, Tiefstpreis-Logik, Benachrichtigungen, Schutzmechanismen.
// Alle Produkte und Preise sind KÜNSTLICHE Testdaten (Marke TESTMARKE, Domains *.example).
// Aufruf: npm run test:integration
import { spawn, execSync } from 'node:child_process';
import { mkdtempSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createRequire } from 'node:module';

const PORT = 8799;
const BASE = `http://127.0.0.1:${PORT}`;
const PASSWORD = 'integrationstest-passwort';
const ENGINE = 'integrationstest-engine-token-0123456789abcdef';
const persist = mkdtempSync(join(tmpdir(), 'pt-int-'));
let failures = 0; let passed = 0;

function check(name: string, cond: boolean, detail?: unknown) {
  if (cond) { passed++; console.log(`  ✓ ${name}`); } else { failures++; console.log(`  ✗ ${name}`, detail ?? ''); }
}

writeFileSync('.dev.vars', [`APP_PASSWORD=${PASSWORD}`, `SESSION_SECRET=integrationstest-session-secret-abcdefghijkl`, `ENGINE_TOKEN=${ENGINE}`, 'VAPID_PUBLIC_KEY=', 'VAPID_PRIVATE_KEY='].join('\n'));
execSync(`npx wrangler d1 migrations apply preis-tracker --local --persist-to ${persist}`, { stdio: 'inherit', env: { ...process.env, CI: '1' } });
const dev = spawn('npx', ['wrangler', 'dev', '--local', '--port', String(PORT), '--ip', '127.0.0.1', '--persist-to', persist, '--test-scheduled', '--show-interactive-dev-session=false'], { stdio: ['ignore', 'pipe', 'pipe'], env: { ...process.env, CI: '1' }, detached: true });
let devLog = '';
dev.stdout.on('data', (d) => { devLog += d; });
dev.stderr.on('data', (d) => { devLog += d; });

let cookie = '';
async function call(path: string, opts: { method?: string; body?: unknown; auth?: 'user' | 'engine' | 'none'; token?: string; headers?: Record<string, string> } = {}) {
  const h: Record<string, string> = { 'Content-Type': 'application/json' };
  const auth = opts.auth ?? 'user';
  if (auth === 'user') { h.Cookie = cookie; h['X-Preis-Tracker'] = '1'; h.Origin = BASE; }
  if (auth === 'engine') h.Authorization = `Bearer ${opts.token ?? ENGINE}`;
  Object.assign(h, opts.headers);
  const r = await fetch(BASE + path, { method: opts.method ?? 'GET', headers: h, body: opts.body === undefined ? undefined : JSON.stringify(opts.body) });
  const text = await r.text();
  let json: any = null; try { json = JSON.parse(text); } catch { /* */ }
  return { status: r.status, json, headers: r.headers };
}

function offer(p: { url: string; domain: string; merchant: string; total: number; series?: 'offiziell' | 'alternativ'; trust?: string; condition?: string; status?: string; match?: string; availability?: string }) {
  return {
    url: p.url, domain: p.domain, merchant_name: p.merchant, series: p.series ?? 'alternativ', source: 'test', status: p.status ?? 'bestaetigt',
    condition: p.condition ?? 'neu', availability: p.availability ?? 'verfuegbar', original_currency: 'EUR', original_price_minor: p.total - 495, original_total_minor: p.total, fx: null,
    components: { item_cents: p.total - 495, shipping_cents: 495, tax_cents: 0, duty_cents: 0, fees_cents: 0, vat_included: true, notes: [] },
    total_cents: p.total, complete: true, match: { score: 95, level: p.match ?? 'sicher', reasons: [{ points: 50, text: 'GTIN stimmt überein' }] },
    trust: { level: p.trust ?? 'vertrauenswuerdig', score: 85, reasons: [{ points: 20, text: 'Impressum vorhanden' }], source: 'automatisch' }, checked_at: '',
  };
}

async function main() {
  for (let i = 0; i < 60; i++) { try { const r = await fetch(`${BASE}/api/health`); if (r.ok) break; } catch { /* */ } await new Promise((r) => setTimeout(r, 1000)); }

  console.log('Zugriffsschutz');
  check('API ohne Anmeldung abgelehnt (401)', (await call('/api/overview', { auth: 'none' })).status === 401);
  check('Engine mit falschem Token abgelehnt (401)', (await call('/api/engine/claim', { method: 'POST', auth: 'engine', token: 'falsch-falsch-falsch-falsch-falsch', body: { trigger: 'manuell' } })).status === 401);
  check('Schreibzugriff ohne Schutz-Header abgelehnt (403)', (await call('/api/login', { method: 'POST', auth: 'none', body: { password: PASSWORD } })).status === 403);
  check('Falsches Passwort abgelehnt (401)', (await call('/api/login', { method: 'POST', auth: 'user', body: { password: 'falsch' } })).status === 401);
  const login = await call('/api/login', { method: 'POST', auth: 'user', body: { password: PASSWORD } });
  cookie = (login.headers.get('set-cookie') ?? '').split(';')[0];
  check('Anmeldung mit richtigem Passwort', login.status === 200 && cookie.startsWith('__Host-pt_session='), login.status);
  const sc = login.headers.get('set-cookie') ?? '';
  check('Sitzungs-Cookie ist HttpOnly, Secure, SameSite', /HttpOnly/i.test(sc) && /Secure/i.test(sc) && /SameSite=(Strict|Lax)/i.test(sc), sc);
  check('Fremder Ursprung abgelehnt (403)', (await call('/api/settings', { method: 'PUT', body: {}, headers: { Origin: 'https://angreifer.example' } })).status === 403);
  check('SSRF: interne Adresse als Produkt-URL abgelehnt', (await call('/api/products', { method: 'POST', body: { official_url: 'http://127.0.0.1/admin', name: 'X' } })).status === 400);

  console.log('Produkte');
  const a = await call('/api/products', { method: 'POST', body: { official_url: 'https://testmarke.example/de-de/guertel', name: 'TESTMARKE Ledergürtel', brand: 'TESTMARKE', gtin: '4006381333931', variant: { size: '90', color: 'Schwarz' } } });
  check('Produkt A angelegt', a.status === 201, a.json);
  const b = await call('/api/products', { method: 'POST', body: { official_url: 'https://testmarke.example/de-de/tasche', name: 'TESTMARKE Tasche', brand: 'TESTMARKE' } });
  const pa = a.json.id; const pb = b.json.id;
  check('Produkt B archiviert', (await call(`/api/products/${pb}/status`, { method: 'POST', body: { status: 'archived' } })).status === 200);
  const detail = await call(`/api/products/${pa}`);
  const vid = detail.json.product.current_variant_id;
  check('XSS: Name wird als Text gespeichert (keine HTML-Auswertung serverseitig nötig)', detail.json.product.name === 'TESTMARKE Ledergürtel');

  console.log('Prüflauf');
  const claim = await call('/api/engine/claim', { method: 'POST', auth: 'engine', body: { trigger: 'manuell' } });
  check('Lauf gestartet', !!claim.json?.run_id, claim.json);
  check('Archiviertes Produkt wird nicht geprüft', claim.json.products.length === 1 && claim.json.products[0].product.id === pa, claim.json.products?.map((x: any) => x.product.name));
  const claim2 = await call('/api/engine/claim', { method: 'POST', auth: 'engine', body: { trigger: 'manuell' } });
  check('Kein zweiter gleichzeitiger Lauf', !!claim2.json?.skip, claim2.json);
  check('Manueller Start über App bei laufendem Lauf abgelehnt (409)', (await call('/api/runs', { method: 'POST' })).status === 409);
  const run = claim.json.run_id;

  const post = (day: string, official: any, offers: any[], complete = true) => call('/api/engine/result', { method: 'POST', auth: 'engine', body: { run_id: run, product_id: pa, variant_id: vid, checked_at: `${day}T07:15:00Z`, official, offers, sources: [{ id: 'tavily', name: 'Tavily', status: 'ok', calls: 1, errors: 0 }], search_complete: complete, messages: [], known_offer_updates: [] } });
  const off = (t: number) => offer({ url: 'https://testmarke.example/de-de/guertel', domain: 'testmarke.example', merchant: 'TESTMARKE', total: t, series: 'offiziell' });
  const alt = (t: number, extra: Partial<Parameters<typeof offer>[0]> = {}) => offer({ url: 'https://haendler-a.example/p/1', domain: 'haendler-a.example', merchant: 'Händler A', total: t, ...extra });

  let r = await post('2026-11-20', off(12900), []);
  check('Tag 1: erster Preis ist Ausgangswert, keine Mitteilung', r.status === 200 && r.json.notifications === 0 && !r.json.new_low, r.json);
  r = await post('2026-11-21', off(12900), [alt(9900)]);
  check('Tag 2: günstigerer Händler = neuer Tiefstpreis, 1 Mitteilung', r.json.new_low === true && r.json.notifications === 1, r.json);
  r = await post('2026-11-21', off(12900), [alt(10500)]);
  check('Tag 2 erneut (höher): keine Mitteilung', r.json.notifications === 0, r.json);
  r = await post('2026-11-21', off(12900), [alt(9900)]);
  check('Tag 2 erneut (gleich): keine doppelte Mitteilung', r.json.notifications === 0, r.json);
  r = await post('2026-11-22', off(12900), [alt(9899)]);
  check('Tag 3: 1 Cent günstiger = neuer Tiefstpreis', r.json.new_low === true && r.json.notifications === 1, r.json);
  r = await post('2026-11-22', off(12900), [alt(5000, { trust: 'verdaechtig', url: 'https://billig.example/x', domain: 'billig.example', merchant: 'Billig' })]);
  check('Verdächtiger Händler: kein Preis, keine Mitteilung', r.json.notifications === 0, r.json);
  r = await post('2026-11-22', off(12900), [alt(4000, { condition: 'gebraucht', url: 'https://b.example/x', domain: 'b.example', merchant: 'B' })]);
  check('Gebrauchtware: ausgeschlossen', r.json.notifications === 0, r.json);
  r = await post('2026-11-22', off(12900), [alt(4000, { availability: 'ausverkauft', url: 'https://c.example/x', domain: 'c.example', merchant: 'C' })]);
  check('Ausverkauft: ausgeschlossen', r.json.notifications === 0, r.json);
  r = await post('2026-11-22', off(12900), [alt(4000, { match: 'unsicher', url: 'https://d.example/x', domain: 'd.example', merchant: 'D' })]);
  check('Unsicherer Treffer: ausgeschlossen', r.json.notifications === 0, r.json);
  r = await post('2026-11-22', off(12900), [{ ...alt(4000, { url: 'https://e.example/x', domain: 'e.example', merchant: 'E' }), total_cents: 0 }]);
  check('Preis 0: wird nicht gespeichert', r.json.notifications === 0, r.json);
  // Tag 23: keine Daten (Lücke)
  r = await post('2026-11-24', null, [], false);
  check('Tag 5: Suche unvollständig, nichts gespeichert', r.status === 200 && r.json.notifications === 0, r.json);

  const ov = await call('/api/overview');
  const rows = ov.json.series[pa] as any[];
  const days = rows.map((x) => x[0]);
  check('Historie: genau 3 Tage gespeichert, Lücke bleibt leer', JSON.stringify(days) === JSON.stringify(['2026-11-20', '2026-11-21', '2026-11-22']), days);
  check('Tag 2 behält niedrigeren Tagespreis (99,00 €)', rows[1][2] === 9900, rows[1]);
  check('Tag 3 alternativ 98,99 €', rows[2][2] === 9899, rows[2]);
  check('Kein Preis 0 und keine ausgeschlossenen Preise gespeichert', rows.every((x) => (x[1] === null || x[1] > 0) && (x[2] === null || x[2] >= 9899)), rows);
  const notifs = (await call('/api/notifications')).json as any[];
  check('Genau 2 Tiefstpreis-Mitteilungen', notifs.filter((n) => n.kind === 'tiefstpreis').length === 2, notifs.map((n) => n.title));
  check('Mitteilungstext „Neuer Tiefstpreis: …“ mit Link zur Produktseite', notifs[0]?.title?.startsWith('Neuer Tiefstpreis') && notifs[0]?.url === `/produkt/${pa}`, notifs[0]);
  check('Ungelesen-Zähler', ov.json.unread_notifications === 2, ov.json.unread_notifications);

  if (process.env.UI_SMOKE !== '0') await uiSmoke(pa);

  console.log('Benachrichtigungen pro Produkt abschaltbar');
  await call(`/api/products/${pa}`, { method: 'PUT', body: { ...detail.json.product, notify: false, variant: { size: '90', color: 'Schwarz' } } });
  const d2 = await call(`/api/products/${pa}`);
  const vid2 = d2.json.product.current_variant_id;
  check('Bearbeiten ohne Variantenänderung behält Variante', vid2 === vid, { vid, vid2 });
  r = await post('2026-11-25', off(12900), [alt(9000)]);
  check('Neuer Tiefstpreis bei abgeschalteter Mitteilung: keine Mitteilung', r.json.notifications === 0, r.json);

  console.log('Abschluss');
  check('Lauf abschließen', (await call('/api/engine/finish', { method: 'POST', auth: 'engine', body: { run_id: run, status: 'erfolgreich', error: null, sources: [], products_priced: 1 } })).status === 200);
  const st = (await call('/api/status')).json;
  check('Status zeigt letzten Lauf erfolgreich', st.last_run?.status === 'erfolgreich', st.last_run);
  check('Lauf zählt Produkte mit echtem Preis', st.recent_runs?.[0]?.products_priced === 1, st.recent_runs?.[0]);
  check('Status erkennt fehlende GitHub-Einrichtung', st.config.github_dispatch === false);
  const sched = await fetch(`${BASE}/__scheduled?cron=7+*+*+*+*`);
  check('Zeitplan-Auslöser läuft ohne Absturz', sched.ok, sched.status);
  const exp = await call('/api/backup?table=daily_prices&offset=0');
  check('Datensicherung exportiert alle 7 Tagespreise (4 Tage × Reihen)', exp.json.rows.length === 7, exp.json.rows?.length);
  check('Variantenwechsel startet neue Historie', await (async () => {
    await call(`/api/products/${pa}`, { method: 'PUT', body: { ...d2.json.product, variant: { size: '95', color: 'Schwarz' } } });
    const d3 = await call(`/api/products/${pa}`);
    return d3.json.product.current_variant_id !== vid && d3.json.history.length === 0;
  })());
  check('Produkt löschen', (await call(`/api/products/${pb}`, { method: 'DELETE' })).status === 200);

  console.log('Prüfung auf dem Mac');
  check('Mac ohne Schlüssel abgelehnt (401)', (await call('/api/engine/claim', { method: 'POST', auth: 'engine', token: 'mac_ungueltiger-schluessel-0123456789', body: { trigger: 'mac' } })).status === 401);
  const mk = await call('/api/mac/schluessel', { method: 'POST' });
  check('Mac-Schlüssel wird erzeugt', mk.status === 200 && /^mac_/.test(mk.json?.key) && !!mk.json?.app_url, mk.status);
  const macKey = mk.json.key as string;
  check('Einstellungen verraten den Schlüssel nicht', !JSON.stringify((await call('/api/settings')).json).includes('mac_key'));
  // Heute gab es oben bereits einen manuellen Lauf, aber noch keine tägliche Prüfung → der Mac bekommt sie.
  const mc = await call('/api/engine/claim', { method: 'POST', auth: 'engine', token: macKey, body: { trigger: 'mac', runner: 'mac' } });
  check('Mac bekommt die tägliche Prüfung', !!mc.json?.run_id && Array.isArray(mc.json?.products), mc.json);
  const st2 = (await call('/api/status')).json;
  check('Nach der ersten Meldung läuft die Prüfung auf dem Mac', st2.run_mode === 'mac' && !!st2.mac?.last_seen, { run_mode: st2.run_mode, mac: st2.mac });
  check('Lauf ist als Mac-Lauf markiert', st2.running?.runner === 'mac' && st2.running?.trigger === 'mac_taeglich', st2.running);
  check('Mac-Lauf: „Kein Preis gefunden“ abschließen', (await call('/api/engine/finish', { method: 'POST', auth: 'engine', token: macKey, body: { run_id: mc.json.run_id, status: 'fehlgeschlagen', error: 'Kein Shop mit echtem Preis gefunden', sources: [], products_priced: 0 } })).status === 200);
  const mc2 = await call('/api/engine/claim', { method: 'POST', auth: 'engine', token: macKey, body: { trigger: 'mac', runner: 'mac' } });
  check('Höchstens eine tägliche Prüfung pro Tag', !!mc2.json?.skip, mc2.json);
  const st3 = (await call('/api/status')).json;
  check('Status: heutige Prüfung erledigt', st3.today_done === true, st3.today_done);
  const sched2 = await fetch(`${BASE}/__scheduled?cron=7+*+*+*+*`);
  check('Zeitplan startet im Mac-Modus nichts in der Cloud', sched2.ok && !(await call('/api/status')).json.running);
  const man = await call('/api/runs', { method: 'POST' });
  check('„Jetzt prüfen“ wartet auf den Mac', man.status === 202 && man.json?.detail === 'wartet auf den Mac', man.json);
  const mc3 = await call('/api/engine/claim', { method: 'POST', auth: 'engine', token: macKey, body: { trigger: 'mac', runner: 'mac' } });
  check('Mac holt die angeforderte Prüfung ab', mc3.json?.run_id === man.json?.run_id, mc3.json);
  await call('/api/engine/finish', { method: 'POST', auth: 'engine', token: macKey, body: { run_id: mc3.json.run_id, status: 'erfolgreich', error: null, sources: [], products_priced: 1 } });
  check('Suche ohne Suchschlüssel sauber abgelehnt', (await call('/api/engine/search', { method: 'POST', auth: 'engine', token: macKey, body: { provider: 'tavily', query: 'test' } })).status === 400);
  const mk2 = await call('/api/mac/schluessel', { method: 'POST' });
  check('Neuer Schlüssel macht den alten ungültig', (await call('/api/engine/claim', { method: 'POST', auth: 'engine', token: macKey, body: { trigger: 'mac' } })).status === 401 && mk2.status === 200);
  check('GitHub-Zugang funktioniert weiterhin', (await call('/api/engine/heartbeat', { method: 'POST', auth: 'engine', body: { run_id: 'x', note: '' } })).status === 404);
}

// Oberflächentest im echten Browser (Chromium): alle Seiten laden ohne Skriptfehler, Desktop und iPhone-Größe
async function uiSmoke(productId: string) {
  console.log('Oberfläche (Chromium)');
  let pw: any;
  try { pw = createRequire(import.meta.url)('playwright'); } catch { console.log('  – Playwright nicht verfügbar, Oberflächentest übersprungen'); return; }
  const browser = await pw.chromium.launch();
  const shots = process.env.SCREENSHOT_DIR;
  for (const [label, opts] of [['Desktop', { viewport: { width: 1360, height: 900 } }], ['iPhone', { ...pw.devices['iPhone 13'] }]] as const) {
    const ctx = await browser.newContext({ ...opts, locale: 'de-DE', timezoneId: 'Europe/Berlin' });
    const page = await ctx.newPage();
    const errors: string[] = [];
    page.on('pageerror', (e: Error) => errors.push(e.message));
    page.on('console', (m: any) => { if (m.type() === 'error' && !/Failed to load resource/.test(m.text())) errors.push(m.text()); });
    const UI = `http://localhost:${PORT}`;
    await page.goto(UI + '/');
    await page.fill('#pw', PASSWORD);
    await page.click('button.primary');
    await page.waitForSelector('.kpis', { timeout: 15000 });
    check(`${label}: Anmeldung über Oberfläche und Dashboard`, true);
    const routes: [string, string][] = [['/', '.kpis'], ['/produkte', 'h1'], ['/produkte/neu', 'h1'], [`/produkt/${productId}`, 'svg.chart'], [`/produkt/${productId}/bearbeiten`, 'h1'], ['/heatmap', 'table.heat'], ['/angebote', 'h1'], ['/benachrichtigungen', 'h1'], ['/archiv', 'h1'], ['/einstellungen', 'h1']];
    for (const [r, sel] of routes) {
      await page.goto(UI + r);
      const ok = await page.waitForSelector(sel, { timeout: 10000 }).then(() => true).catch(() => false);
      check(`${label}: Seite ${r} lädt`, ok);
      if (shots) await page.screenshot({ path: `${shots}/${label}${r.replace(/\//g, '_') || '_'}.png`, fullPage: false });
    }
    // Heatmap-Zelle antippen öffnet Tagesdetails
    await page.goto(UI + '/heatmap');
    await page.waitForSelector('td.cell:not(.empty)');
    await page.click('td.cell:not(.empty)');
    check(`${label}: Heatmap-Zelle öffnet Detaildialog`, await page.waitForSelector('.dialog', { timeout: 5000 }).then(() => true).catch(() => false));
    if (shots) await page.screenshot({ path: `${shots}/${label}_heatmap_dialog.png` });
    for (const tab of ['Mitteilungen', 'Händler', 'Export', 'System & Protokoll']) {
      await page.goto(UI + '/einstellungen');
      await page.click(`.seg button:has-text("${tab}")`);
      await page.waitForTimeout(400);
      if (shots) await page.screenshot({ path: `${shots}/${label}_einstellungen_${tab.replace(/\W+/g, '')}.png` });
    }
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
    check(`${label}: keine waagerechte Seitenverschiebung`, overflow <= 1, overflow);
    check(`${label}: keine Skriptfehler`, errors.length === 0, errors);
    await ctx.close();
  }
  await browser.close();
}

main().catch((e) => { failures++; console.error(e); }).finally(() => {
  try { process.kill(-dev.pid!, 'SIGTERM'); } catch { dev.kill('SIGTERM'); }
  rmSync('.dev.vars', { force: true });
  rmSync(persist, { recursive: true, force: true });
  console.log(`\n${passed} bestanden, ${failures} fehlgeschlagen`);
  if (failures) { console.log('--- Worker-Ausgabe (Ende) ---\n' + devLog.slice(-3000)); }
  process.exit(failures ? 1 : 0);
});
