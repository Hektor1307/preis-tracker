// Zeitsteuerung: Der Cloudflare-Cron läuft stündlich. Ist die eingestellte Uhrzeit (Standard 08:00 Europe/Berlin)
// erreicht und heute noch kein erfolgreicher Lauf vorhanden, wird die Recherche bei GitHub Actions gestartet.
// Ausgefallene oder hängende Läufe werden erkannt und bis zu 4-mal am selben Tag nachgeholt.
import type { Env } from './env';
import { getSettings, logEvent } from './db';
import { isDue, localDay } from '../shared/time';
import { nowIso, uid } from './util';

const MAX_ATTEMPTS_PER_DAY = 4;

export async function dispatchWorkflow(env: Env, runId: string, productId: string | null, trigger: string): Promise<{ ok: boolean; detail: string }> {
  if (!env.GITHUB_DISPATCH_TOKEN || !env.GITHUB_REPO) return { ok: false, detail: 'GitHub-Zugang (GITHUB_DISPATCH_TOKEN/GITHUB_REPO) nicht eingerichtet' };
  const wf = env.GITHUB_WORKFLOW || 'recherche.yml';
  const res = await fetch(`https://api.github.com/repos/${env.GITHUB_REPO}/actions/workflows/${wf}/dispatches`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${env.GITHUB_DISPATCH_TOKEN}`,
      Accept: 'application/vnd.github+json',
      'X-GitHub-Api-Version': '2022-11-28',
      'User-Agent': 'preis-tracker-worker',
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({ ref: env.GITHUB_REF || 'main', inputs: { run_id: runId, product_id: productId ?? '', trigger, app_url: env.APP_URL ?? '' } }),
  });
  if (res.status === 204 || res.ok) return { ok: true, detail: 'gestartet' };
  const t = await res.text();
  return { ok: false, detail: `GitHub antwortete mit HTTP ${res.status}: ${t.slice(0, 200)}` };
}

/** Legt einen Lauf an und startet ihn bei GitHub. */
export async function requestRun(env: Env, trigger: 'zeitplan' | 'nachholen' | 'manuell' | 'manuell_produkt', productId: string | null): Promise<{ run_id: string; ok: boolean; detail: string }> {
  const settings = await getSettings(env);
  const runId = uid('run_');
  const runner = settings.run_mode === 'mac' ? 'mac' : 'github';
  await env.DB.prepare("INSERT INTO runs (id, run_day, trigger, scope_product_id, status, requested_at, runner) VALUES (?, ?, ?, ?, 'angefordert', ?, ?)")
    .bind(runId, localDay(new Date(), settings.timezone), trigger, productId, nowIso(), runner).run();
  // Mac-Modus: Der Mac holt die Anforderung ab, sobald er sich das nächste Mal meldet (spätestens nach 15 Minuten, wenn er benutzt wird).
  if (runner === 'mac') return { run_id: runId, ok: true, detail: 'wartet auf den Mac' };
  const d = await dispatchWorkflow(env, runId, productId, trigger);
  if (!d.ok) {
    await env.DB.prepare("UPDATE runs SET status = 'fehlgeschlagen', error = ?, finished_at = ? WHERE id = ?").bind(d.detail, nowIso(), runId).run();
    await logEvent(env, 'fehler', 'zeitplan', `Recherche konnte nicht gestartet werden: ${d.detail}`);
  }
  return { run_id: runId, ...d };
}

/** Markiert hängende Läufe als abgebrochen (keine Rückmeldung der Engine). */
export async function reapStaleRuns(env: Env): Promise<number> {
  const now = Date.now();
  const r1 = await env.DB.prepare("UPDATE runs SET status = 'abgebrochen', error = 'Lauf wurde nicht gestartet (GitHub Actions hat nicht reagiert)', finished_at = ? WHERE status = 'angefordert' AND runner != 'mac' AND requested_at < ?")
    .bind(nowIso(), new Date(now - 40 * 60000).toISOString()).run();
  const r0 = await env.DB.prepare("UPDATE runs SET status = 'abgebrochen', error = 'Der Mac wurde in dieser Zeit nicht benutzt – Anforderung verfallen', finished_at = ? WHERE status = 'angefordert' AND runner = 'mac' AND requested_at < ?")
    .bind(nowIso(), new Date(now - 6 * 3600000).toISOString()).run();
  const r2 = await env.DB.prepare("UPDATE runs SET status = 'abgebrochen', error = 'Keine Rückmeldung mehr von der Recherche (Zeitüberschreitung)', finished_at = ? WHERE status = 'laeuft' AND COALESCE(heartbeat_at, started_at, requested_at) < ?")
    .bind(nowIso(), new Date(now - 45 * 60000).toISOString()).run();
  return (r0.meta.changes ?? 0) + (r1.meta.changes ?? 0) + (r2.meta.changes ?? 0);
}

export async function runScheduler(env: Env, now = new Date()): Promise<string> {
  const settings = await getSettings(env);
  const reaped = await reapStaleRuns(env);
  if (reaped) await logEvent(env, 'warnung', 'zeitplan', `${reaped} hängende(r) Lauf/Läufe als abgebrochen markiert`);

  // Aufräumen: Prüfdetails 35 Tage, Protokoll 90 Tage aufbewahren (Tagespreise bleiben dauerhaft)
  if (now.getUTCHours() === 3) {
    await env.DB.batch([
      env.DB.prepare('DELETE FROM checks WHERE checked_at < ?').bind(new Date(now.getTime() - 35 * 86400000).toISOString()),
      env.DB.prepare('DELETE FROM event_log WHERE at < ?').bind(new Date(now.getTime() - 90 * 86400000).toISOString()),
      env.DB.prepare('DELETE FROM login_attempts WHERE at < ?').bind(new Date(now.getTime() - 86400000).toISOString()),
    ]);
  }

  // Mac-Modus: keine feste Uhrzeit, der Mac startet die Prüfung selbst, sobald er benutzt wird.
  if (settings.run_mode === 'mac') return 'Prüfung erfolgt auf dem Mac';
  if (!isDue(now, settings.check_time, settings.timezone)) return 'noch nicht fällig';
  const today = localDay(now, settings.timezone);
  const rows = await env.DB.prepare("SELECT status FROM runs WHERE run_day = ? AND trigger IN ('zeitplan','nachholen','zeitplan_github','mac_taeglich')").bind(today).all<{ status: string }>();
  const list = rows.results ?? [];
  if (list.some((r) => r.status === 'erfolgreich' || r.status === 'teilweise')) return 'heute bereits erledigt';
  if (list.some((r) => r.status === 'laeuft' || r.status === 'angefordert')) return 'läuft bereits';
  const active = await env.DB.prepare("SELECT id FROM runs WHERE status IN ('laeuft','angefordert')").first();
  if (active) return 'anderer Lauf aktiv';
  if (list.length >= MAX_ATTEMPTS_PER_DAY) {
    if (list.length === MAX_ATTEMPTS_PER_DAY) {
      await logEvent(env, 'fehler', 'zeitplan', `Die tägliche Prüfung ist heute ${MAX_ATTEMPTS_PER_DAY}-mal fehlgeschlagen. Nächster Versuch morgen.`);
      await env.DB.prepare("INSERT INTO runs (id, run_day, trigger, status, requested_at, finished_at, error) VALUES (?, ?, 'nachholen', 'fehlgeschlagen', ?, ?, 'Maximale Anzahl Versuche erreicht')").bind(uid('run_'), today, nowIso(), nowIso()).run();
    }
    return 'maximale Versuche erreicht';
  }
  const r = await requestRun(env, list.length === 0 ? 'zeitplan' : 'nachholen', null);
  return r.ok ? `gestartet (${r.run_id})` : `Start fehlgeschlagen: ${r.detail}`;
}
