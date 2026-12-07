import { useState } from 'preact/hooks';
import { api } from '../api';
import { useOverview, type Enriched } from '../data';
import { Heatmap } from '../components/heatmap';
import { ConditionBadge, ErrorBox, ExtLink, Loading, Thumb } from '../components/ui';
import { date, dateTime, euro, pct, relTime, signedEuro } from '../format';

export function RunStatus({ status, onRun }: { status: any; onRun?: () => void }) {
  if (!status) return null;
  const last = status.last_run;
  const running = status.running;
  const okSources = (last?.sources ?? []) as any[];
  return (
    <div class="card">
      <div class="row" style="margin-bottom:10px"><h2 style="margin:0">Systemstatus</h2><span class="spacer" />{onRun && <button class="small" onClick={onRun} disabled={!!running}>{running ? 'Prüfung läuft …' : 'Alle Produkte jetzt prüfen'}</button>}</div>
      {status.run_mode !== 'mac' && !status.config.github_dispatch && <div class="alert warn">Die automatische Prüfung ist noch nicht vollständig eingerichtet (GitHub-Zugang fehlt). Siehe DEPLOYMENT.md, Schritt „GitHub-Token“.</div>}
      {running && <div class="alert"><span class="spinner" /> Prüfung {running.status === 'angefordert' ? (status.run_mode === 'mac' ? 'angefordert – startet, sobald Ihr Mac benutzt wird (höchstens 15 Minuten)' : 'angefordert – startet in der Regel innerhalb von 1–2 Minuten') : `läuft seit ${relTime(running.started_at)}`}.</div>}
      {status.missed_days.length > 0 && (status.run_mode === 'mac'
        ? <div class="alert">An {status.missed_days.length} Tag(en) gab es keine Prüfung (z. B. weil der Mac nicht benutzt wurde): {status.missed_days.map(date).join(', ')}.</div>
        : <div class="alert warn">An {status.missed_days.length} Tag(en) gab es keine erfolgreiche automatische Prüfung: {status.missed_days.map(date).join(', ')}. Für vergangene Tage können keine Preise nachträglich ermittelt werden.</div>)}
      <dl class="kv">
        <dt>Letzte Prüfung</dt><dd>{last ? <>{dateTime(last.finished_at ?? last.started_at ?? last.requested_at)} · <RunBadge s={last.status} error={last.error} />{last.error && last.error !== NO_PRICE_ERROR ? <div class="tiny">{last.error}</div> : null}{last.error === NO_PRICE_ERROR ? <div class="tiny">Die Prüfung lief, aber kein Shop zeigte einen echten, bestätigten Preis (z. B. weil der Shop den Abruf blockiert).</div> : null}</> : 'noch keine'}</dd>
        <dt>Letzte mit Preis</dt><dd>{status.last_success ? dateTime(status.last_success.finished_at) : 'noch keine'}</dd>
        <dt>Nächste geplante</dt><dd>{nextRunText(status)}{status.run_mode === 'mac' ? '' : ` (täglich ${status.check_time} Uhr)`}</dd>
        {status.run_mode === 'mac' && <><dt>Mac zuletzt gemeldet</dt><dd>{status.mac?.last_seen ? relTime(status.mac.last_seen) : 'noch nie'}</dd></>}
        {last && <><dt>Produkte</dt><dd>{last.products_priced ?? 0} mit echtem Preis, {Math.max(0, (last.products_ok ?? 0) - (last.products_priced ?? 0))} ohne Preis, {last.products_failed} mit technischem Fehler</dd></>}
      </dl>
      {okSources.length > 0 && (
        <details style="margin-top:10px"><summary>Datenquellen der letzten Prüfung</summary>
          <ul class="reasons">{okSources.map((s) => <li><strong>{s.name}</strong>: {s.status === 'ok' ? 'in Ordnung' : s.status === 'deaktiviert' ? 'nicht eingerichtet' : s.status === 'limit' ? 'Kontingent erreicht' : 'Fehler'}{s.calls ? ` (${s.calls} Aufrufe)` : ''}{s.detail ? ` – ${s.detail}` : ''}</li>)}</ul>
        </details>
      )}
    </div>
  );
}

export function nextRunText(status: any): string {
  if (status.running) return 'läuft gerade';
  if (status.run_mode === 'mac') return status.today_done ? 'morgen, sobald Ihr Mac benutzt wird' : 'heute, sobald Ihr Mac benutzt wird';
  return new Date(status.next_run).getTime() <= new Date(status.now).getTime() + 60000 ? 'fällig – startet in Kürze' : dateTime(status.next_run);
}

const NO_PRICE_ERROR = 'Kein Shop mit echtem Preis gefunden';

export function RunBadge({ s, error }: { s: string; error?: string | null }) {
  if (s === 'fehlgeschlagen' && error === NO_PRICE_ERROR) return <span class="badge warn">Kein Preis gefunden</span>;
  const map: Record<string, [string, string]> = { erfolgreich: ['good', 'Abgeschlossen'], teilweise: ['warn', 'Teilweise abgeschlossen'], fehlgeschlagen: ['bad', 'Fehlgeschlagen'], abgebrochen: ['bad', 'Abgebrochen'], laeuft: ['info', 'Läuft'], angefordert: ['info', 'Angefordert'] };
  const [k, l] = map[s] ?? ['', s];
  return <span class={`badge ${k}`}>{l}</span>;
}

export function DealList({ products, limit }: { products: Enriched[]; limit?: number }) {
  const deals = products
    .filter((p) => p.stats.current !== null && ((p.stats.savingVsOfficial ?? 0) > 0 || (p.stats.days > 1 && p.stats.current === p.stats.low)))
    .sort((a, b) => (b.stats.savingVsOfficialPct ?? 0) - (a.stats.savingVsOfficialPct ?? 0))
    .slice(0, limit ?? 100);
  if (!deals.length) return <div class="muted small">Derzeit keine besonders günstigen Angebote.</div>;
  return (
    <div>
      {deals.map((p) => (
        <div class="list-item" style="padding-left:0;padding-right:0">
          <Thumb src={p.image_url} alt="" />
          <div style="flex:1;min-width:0">
            <a href={`/produkt/${p.id}`} style="font-weight:600;color:inherit">{p.name}</a>
            <div class="tiny">{p.stats.currentMerchant ?? '–'} · Stand {date(p.stats.currentDay)}</div>
            <div class="row" style="gap:6px;margin-top:2px"><ConditionBadge c={p.stats.currentCondition} />{p.stats.current === p.stats.low && <span class="badge good">▼ Tiefstpreis</span>}</div>
          </div>
          <div style="text-align:right">
            <div class="num"><strong>{euro(p.stats.current)}</strong></div>
            {p.stats.official !== null && <div class="tiny num">statt {euro(p.stats.official)}</div>}
            {(p.stats.savingVsOfficial ?? 0) > 0 && <div class="tiny num" style="color:var(--good)">−{euro(p.stats.savingVsOfficial)} ({pct(p.stats.savingVsOfficialPct)})</div>}
          </div>
        </div>
      ))}
    </div>
  );
}

export function Dashboard() {
  const { data, products, error, loading, reload } = useOverview();
  const [msg, setMsg] = useState<string | null>(null);
  if (loading && !data) return <Loading />;
  if (!data) return <ErrorBox error={error} />;
  const active = products.filter((p) => p.status === 'active');
  const today = data.status.today;
  const lowsToday = data.recent_lows.filter((l) => l.day === today).length;
  const drops = active.filter((p) => (p.stats.changeVsPrev ?? 0) < 0);
  const rises = active.filter((p) => (p.stats.changeVsPrev ?? 0) > 0);
  const unavailable = active.filter((p) => p.check && ['ausverkauft', 'groesse_nicht_verfuegbar', 'farbe_nicht_verfuegbar', 'seite_nicht_verfuegbar'].includes(p.check.official_status) && p.check.alternative_status !== 'bestaetigt');
  const last = data.status.last_run;

  async function runAll() {
    try { await api('/api/runs', { method: 'POST' }); setMsg('Prüfung gestartet. Die Ergebnisse erscheinen in einigen Minuten.'); reload(); } catch (e) { setMsg((e as Error).message); }
  }

  return (
    <div>
      <div class="page-head"><div><h1>Dashboard</h1><div class="muted small">Stand: {dateTime(data.status.now)}</div></div><span class="spacer" /><a class="btn primary only-m" href="/produkte/neu">＋ Produkt</a></div>
      {msg && <div class="alert">{msg}</div>}
      <div class="kpis">
        <div class="kpi"><div class="label">Aktive Produkte</div><div class="value">{active.length}<span class="small muted"> / 20</span></div></div>
        <div class="kpi"><div class="label">Neue Tiefstpreise heute</div><div class="value" style={{ color: lowsToday ? 'var(--good)' : undefined }}>{lowsToday}</div><div class="sub">{data.recent_lows.length} insgesamt</div></div>
        <div class="kpi"><div class="label">Preissenkungen</div><div class="value">{drops.length}</div><div class="sub">{rises.length} Erhöhungen</div></div>
        <div class="kpi"><div class="label">Nicht verfügbar</div><div class="value">{unavailable.length}</div></div>
        <div class="kpi"><div class="label">Letzte Prüfung</div><div class="value" style="font-size:1rem">{last ? relTime(last.finished_at ?? last.started_at) : '–'}</div><div class="sub">{last ? <RunBadge s={last.status} error={last.error} /> : 'noch keine'}</div></div>
        <div class="kpi"><div class="label">Nächste Prüfung</div><div class="value" style="font-size:1rem">{nextRunText(data.status)}</div></div>
        <div class="kpi"><div class="label">Mit echtem Preis (letzter Lauf)</div><div class="value">{last ? `${last.products_priced ?? 0} / ${last.products_total ?? 0}` : '–'}</div><div class="sub">{last ? `${last.products_failed} mit technischem Fehler` : ''}</div></div>
      </div>

      <div class="card flush" style="margin-bottom:16px;padding:14px">
        <div class="row" style="margin-bottom:8px"><h2 style="margin:0">Preis-Heatmap</h2><span class="spacer" /><a href="/heatmap" class="small">Vollansicht →</a></div>
        <Heatmap products={active} days={14} compact />
      </div>

      <div class="grid2">
        <div class="card"><div class="row"><h2>Aktuelle Angebote</h2><span class="spacer" /><a href="/angebote" class="small">Alle →</a></div><DealList products={active} limit={6} /></div>
        <div class="card">
          <h2>Neue Tiefstpreise</h2>
          {data.recent_lows.length === 0 && <div class="muted small">Noch keine neuen Tiefstpreise. Der erste bestätigte Preis eines Produkts gilt als Ausgangswert.</div>}
          {data.recent_lows.slice(0, 8).map((l) => {
            const p = products.find((x) => x.id === l.product_id);
            return (
              <div class="offer-row">
                <div><a href={`/produkt/${l.product_id}`}>{p?.name ?? 'Produkt'}</a><div class="tiny">{date(l.day)} · {l.merchant} · <ExtLink href={l.offer_url} historic>Angebot</ExtLink></div></div>
                <div style="text-align:right"><div class="num"><strong>{euro(l.total_cents)}</strong></div><div class="tiny num" style="color:var(--good)">−{euro(l.saving)}</div></div>
              </div>
            );
          })}
        </div>
        <div class="card">
          <h2>Preisveränderungen</h2>
          {[...drops, ...rises].length === 0 && <div class="muted small">Keine Veränderungen zum Vortag.</div>}
          {[...drops, ...rises].sort((a, b) => Math.abs(b.stats.changeVsPrev ?? 0) - Math.abs(a.stats.changeVsPrev ?? 0)).slice(0, 8).map((p) => (
            <div class="offer-row"><div><a href={`/produkt/${p.id}`}>{p.name}</a><div class="tiny">jetzt {euro(p.stats.current)}</div></div>
              <div class="num" style={{ color: (p.stats.changeVsPrev ?? 0) < 0 ? 'var(--good)' : 'var(--bad)' }}>{(p.stats.changeVsPrev ?? 0) < 0 ? '▼' : '▲'} {signedEuro(p.stats.changeVsPrev)}</div></div>
          ))}
        </div>
        <RunStatus status={data.status} onRun={runAll} />
      </div>
    </div>
  );
}
