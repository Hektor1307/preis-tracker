import { useEffect, useMemo, useState } from 'preact/hooks';
import { api } from '../api';
import { navigate } from '../router';
import { invalidateOverview } from '../data';
import { PriceChart, dayRange, type ChartSeries } from '../components/chart';
import { PriceBreakdown } from '../components/day-dialog';
import { Badge, ConditionBadge, ErrorBox, ExtLink, Loading, Seg, StatusBadge, Thumb, TrustBadge } from '../components/ui';
import { catLabel, condLabel, date, dateTime, euro, hostOf, pct, signedEuro, statusLabel } from '../format';
import { productStats, type SeriesRow } from '../../shared/stats';
import { formatMoney } from '../../shared/money';

const RANGES: [string, string][] = [['7', '7 Tage'], ['14', '14 Tage'], ['30', '30 Tage'], ['90', '90 Tage'], ['180', '180 Tage'], ['365', '1 Jahr'], ['alle', 'Gesamt']];

function OfferCard({ o, onConfirm }: { o: any; onConfirm?: (url: string) => void }) {
  const c = o.components;
  return (
    <div class="offer-row">
      <div style="min-width:0">
        <div class="row" style="gap:6px"><strong>{o.merchant_name}</strong><span class="tiny">{hostOf(o.url)}</span><TrustBadge level={o.trust?.level} /><ConditionBadge c={o.status === 'kein_treffer' ? null : o.condition} /></div>
        <div class="row" style="gap:6px;margin-top:4px"><StatusBadge s={o.status} />{o.match && o.status !== 'nicht_erreichbar' && o.status !== 'blockiert' && <Badge kind={o.match.level === 'sicher' ? 'good' : o.match.level === 'unsicher' ? 'warn' : 'bad'}>Übereinstimmung {o.match.score}/100</Badge>}<span class="tiny">Quelle: {o.source?.replace('suche:', 'Suche ')}</span></div>
        {o.status_detail && <div class="tiny" style="margin-top:4px">{o.status_detail}</div>}
        {o.condition_note && <div class="tiny">⚠︎ {o.condition_note}</div>}
        <details style="margin-top:4px"><summary>Begründung</summary>
          {o.match?.reasons?.length > 0 && <><div class="tiny" style="margin-top:6px"><strong>Produktübereinstimmung</strong></div><ul class="reasons">{o.match.reasons.map((r: any) => <li>{r.points ? `${r.points > 0 ? '+' : ''}${r.points}: ` : ''}{r.text}</li>)}</ul></>}
          {o.trust?.reasons?.length > 0 && <><div class="tiny" style="margin-top:6px"><strong>Händlerbewertung{o.trust.score !== null ? ` (${o.trust.score}/100)` : ''}</strong> – keine Garantie für die tatsächliche Seriosität</div><ul class="reasons">{o.trust.reasons.map((r: any) => <li>{r.points ? `${r.points > 0 ? '+' : ''}${r.points}: ` : ''}{r.text}</li>)}</ul></>}
          {c && <div style="margin-top:6px"><PriceBreakdown r={{ ...c, shipping_known: c.shipping_cents === null ? 0 : 1, total_cents: o.total_cents, original_currency: o.original_currency, original_total_minor: o.original_total_minor, fx_rate: o.fx?.rate, fx_source: o.fx?.source, fx_date: o.fx?.date }} /></div>}
        </details>
        <div class="row" style="gap:10px;margin-top:4px"><ExtLink href={o.url}>Zum Angebot</ExtLink>{onConfirm && o.match?.level === 'unsicher' && <button class="small" onClick={() => onConfirm(o.url)}>Ist exakt mein Produkt</button>}</div>
      </div>
      <div style="text-align:right">
        <div class="num"><strong>{o.total_cents !== null ? <>{euro(o.total_cents)}{c && c.shipping_cents === null ? <div class="tiny">zzgl. Versand</div> : null}</> : c ? <>{euro(c.item_cents)}<div class="tiny">+ unbekannte Kosten</div></> : '–'}</strong></div>
        {o.original_currency && o.original_currency !== 'EUR' && o.original_price_minor && <div class="tiny">{formatMoney(o.original_price_minor, o.original_currency)}</div>}
      </div>
    </div>
  );
}

export function ProductDetail({ id }: { id: string }) {
  const [d, setD] = useState<any>(null);
  const [error, setError] = useState<unknown>(null);
  const [range, setRange] = useState('30');
  const [show, setShow] = useState({ off: true, alt: true, best: true });
  const [msg, setMsg] = useState<string | null>(new URLSearchParams(location.search).get('neu') ? 'Produkt gespeichert. Die erste Preisprüfung kann jetzt gestartet werden – sonst erfolgt sie automatisch bei der nächsten täglichen Prüfung.' : null);
  const load = () => api(`/api/products/${id}`).then(setD).catch(setError);
  useEffect(() => { load(); }, [id]);

  const rows: SeriesRow[] = useMemo(() => {
    if (!d) return [];
    const by: Record<string, SeriesRow> = {};
    for (const h of d.history) {
      const r = (by[h.day] ??= [h.day, null, null, null, null, null, null]);
      if (h.series === 'offiziell') { r[1] = h.total_cents; r[5] = h.condition; r[6] = h.merchant_name; } else { r[2] = h.total_cents; r[3] = h.merchant_name; r[4] = h.condition; }
    }
    return Object.values(by).sort((a, b) => a[0].localeCompare(b[0]));
  }, [d]);
  const s = useMemo(() => productStats(rows), [rows]);

  if (error) return <ErrorBox error={error} />;
  if (!d) return <Loading />;
  const p = d.product;
  const v = d.variants.find((x: any) => x.id === p.current_variant_id);
  const days = dayRange(rows[0]?.[0] ?? null, range === 'alle' ? 'alle' : Number(range));
  const byDay = new Map(rows.map((r) => [r[0], r]));
  const series: ChartSeries[] = [];
  if (show.off) series.push({ key: 'off', label: 'Offizieller Gesamtpreis', color: '#6b7280', dash: '5 4', values: days.map((x) => byDay.get(x)?.[1] ?? null) });
  if (show.alt) series.push({ key: 'alt', label: 'Günstigster Händler', color: '#0a84ff', values: days.map((x) => byDay.get(x)?.[2] ?? null) });
  if (show.best) series.push({ key: 'best', label: 'Günstigster Tagespreis', color: '#15803d', values: days.map((x) => { const r = byDay.get(x); if (!r) return null; const vals = [r[1], r[2]].filter((y): y is number => y !== null); return vals.length ? Math.min(...vals) : null; }) });
  const check = d.last_check;
  const offers: any[] = check?.offers ?? [];
  const confirmed = offers.filter((o) => o.status === 'bestaetigt').sort((a, b) => a.total_cents - b.total_cents);
  const incomplete = offers.filter((o) => ['versand_unbekannt', 'einfuhrkosten_unbekannt', 'preis_unklar'].includes(o.status) && o.match?.level === 'sicher');
  const unconfirmed = offers.filter((o) => o.status === 'uebereinstimmung_unsicher' || (o.match?.level === 'unsicher' && !incomplete.includes(o) && !confirmed.includes(o)));
  const untrusted = offers.filter((o) => ['haendler_nicht_pruefbar', 'haendler_verdaechtig', 'haendler_gesperrt'].includes(o.status));
  const rest = offers.filter((o) => ![...confirmed, ...incomplete, ...unconfirmed, ...untrusted].includes(o));
  const latestOff = d.latest?.offiziell; const latestAlt = d.latest?.alternativ;

  async function act(fn: () => Promise<unknown>, okMsg: string) { try { await fn(); setMsg(okMsg); invalidateOverview(); load(); } catch (e) { setMsg((e as Error).message); } }

  return (
    <div>
      <div class="page-head">
        <div style="min-width:0"><div class="tiny"><a href="/produkte">Produkte</a> › {catLabel(p.category)}</div><h1>{p.name}</h1><div class="muted">{p.brand ?? ''}{p.model ? ` · ${p.model}` : ''}</div></div>
        <span class="spacer" />
        <div class="row">
          <button class="primary" onClick={() => act(() => api(`/api/products/${id}/check`, { method: 'POST' }), 'Prüfung gestartet. Das Ergebnis erscheint in einigen Minuten (Seite dann neu laden).')}>Jetzt prüfen</button>
          <a class="btn" href={`/produkt/${id}/bearbeiten`}>Bearbeiten</a>
          {p.status === 'active' && <button onClick={() => act(() => api(`/api/products/${id}/status`, { method: 'POST', body: { status: 'paused' } }), 'Produkt pausiert.')}>Pausieren</button>}
          {p.status !== 'active' && <button onClick={() => act(() => api(`/api/products/${id}/status`, { method: 'POST', body: { status: 'active' } }), 'Produkt wieder aktiviert.')}>Reaktivieren</button>}
          {p.status !== 'archived' && <button onClick={() => act(() => api(`/api/products/${id}/status`, { method: 'POST', body: { status: 'archived' } }), 'Produkt archiviert. Die Preishistorie bleibt erhalten.')}>Archivieren</button>}
          <button class="danger" onClick={async () => { if (confirm('Produkt und gesamte Preishistorie endgültig löschen? Dies kann nicht rückgängig gemacht werden.')) { await api(`/api/products/${id}`, { method: 'DELETE' }); invalidateOverview(); navigate('/produkte'); } }}>Löschen</button>
        </div>
      </div>
      {msg && <div class="alert">{msg}</div>}
      {p.status !== 'active' && <div class="alert warn">Dieses Produkt ist {p.status === 'paused' ? 'pausiert' : 'archiviert'} und wird nicht automatisch geprüft.</div>}

      <div class="detail-top">
        <div class="card"><Thumb src={p.image_url} alt={p.name} large />
          <dl class="kv" style="margin-top:12px">
            <dt>Variante</dt><dd>{v?.label ?? 'Standard'}</dd>
            {v?.size && <><dt>Größe</dt><dd>{v.size}{v.size_system ? ` (${v.size_system})` : ''}</dd></>}
            {v?.color && <><dt>Farbe</dt><dd>{v.color}{v.color_code ? ` (${v.color_code})` : ''}</dd></>}
            {(p.mpn || v?.mpn) && <><dt>Artikelnr.</dt><dd>{v?.mpn ?? p.mpn}</dd></>}
            {(p.gtin || v?.gtin) && <><dt>EAN/GTIN</dt><dd>{v?.gtin ?? p.gtin}</dd></>}
            <dt>Offizielle Seite</dt><dd><ExtLink href={p.official_url}>{hostOf(p.official_url)}</ExtLink></dd>
            {s.currentFromAlt && latestAlt && <><dt>Günstigster Händler</dt><dd><ExtLink href={latestAlt.url}>{latestAlt.merchant_name}</ExtLink></dd></>}
            <dt>Hinzugefügt</dt><dd>{date(p.created_at)}</dd>
            <dt>Letzte erfolgreiche Prüfung</dt><dd>{dateTime(d.last_success_at)}</dd>
          </dl>
          {p.notes && <div class="small muted" style="margin-top:10px;white-space:pre-wrap">{p.notes}</div>}
        </div>
        <div class="card">
          <div class="kpis" style="margin-bottom:12px">
            <div class="kpi"><div class="label">Aktueller Preis</div><div class="value">{euro(s.current)}</div><div class="sub">{s.currentDay ? `Stand ${date(s.currentDay)}` : 'noch kein bestätigter Preis'}{s.currentLimited && s.current !== null ? ' · eingeschränkte Datenlage' : ''}</div></div>
            <div class="kpi"><div class="label">Offizieller Gesamtpreis</div><div class="value">{euro(s.official)}</div><div class="sub">{s.officialDay ? date(s.officialDay) : ''}</div></div>
            <div class="kpi"><div class="label">Günstigster Händler</div><div class="value">{euro(s.alternative)}</div><div class="sub">{s.alternativeMerchant ?? ''}</div></div>
            <div class="kpi"><div class="label">Tiefstpreis</div><div class="value" style="color:var(--good)">{euro(s.low)}</div><div class="sub">{s.lowDay ? `${date(s.lowDay)}${s.lowCondition === 'bware' || s.lowCondition === 'outlet' ? ` · ${condLabel(s.lowCondition)}` : ''}` : ''}</div></div>
            <div class="kpi"><div class="label">Höchstpreis</div><div class="value">{euro(s.high)}</div></div>
            <div class="kpi"><div class="label">Durchschnitt</div><div class="value">{euro(s.avg)}</div></div>
            <div class="kpi"><div class="label">Preis beim Hinzufügen</div><div class="value">{euro(s.first)}</div><div class="sub">{s.firstDay ? date(s.firstDay) : ''}</div></div>
            <div class="kpi"><div class="label">Ersparnis ggü. Start</div><div class="value">{s.savingVsFirst !== null && s.savingVsFirst > 0 ? euro(s.savingVsFirst) : '–'}</div><div class="sub">{s.savingVsFirst ? pct(s.savingVsFirstPct) : ''}</div></div>
            <div class="kpi"><div class="label">Δ Vortag</div><div class="value">{signedEuro(s.changeVsPrev)}</div></div>
          </div>
          {latestOff && latestOff.observed_at > (s.officialDay ?? '') && null}
          <div class="row" style="margin-bottom:8px">
            <Seg value={range} options={RANGES} onChange={setRange} label="Zeitraum" />
            <span class="spacer" />
            {([['off', 'Offiziell', '#6b7280'], ['alt', 'Händler', '#0a84ff'], ['best', 'Tagesbestpreis', '#15803d']] as const).map(([k, l, col]) => (
              <button type="button" class={`series-toggle ${show[k] ? '' : 'off'}`} aria-pressed={show[k]} onClick={() => setShow({ ...show, [k]: !show[k] })}><span class="sw" style={{ background: col }} />{l}</button>
            ))}
          </div>
          <PriceChart days={days} series={series} lowValue={show.best ? s.low : null} />
          <div class="tiny">Fehlende Tage sind Datenlücken (kein bestätigter Preis) und werden nicht als 0 € dargestellt.</div>
        </div>
      </div>

      <div class="card" style="margin-bottom:16px">
        <div class="row"><h2 style="margin:0">Letzte Prüfung</h2><span class="spacer" /><span class="small muted">{check ? dateTime(check.checked_at) : 'noch keine'}</span></div>
        {check && (
          <div style="margin-top:10px">
            <div class="row" style="margin-bottom:8px"><span>Offizielle Seite:</span><StatusBadge s={check.official_status} />
              <span>Suche:</span>{check.search_complete ? <Badge kind="good">vollständig durchgeführt</Badge> : <Badge kind="warn">nur teilweise durchgeführt</Badge>}
              {confirmed.length === 0 && check.search_complete ? <Badge>Keine günstigeren bestätigten Angebote gefunden</Badge> : null}
            </div>
            {check.messages?.length > 0 && <ul class="reasons">{check.messages.map((m: string) => <li>{m}</li>)}</ul>}
            <details><summary>Durchsuchte Quellen ({check.sources.length})</summary><ul class="reasons">{check.sources.map((x: any) => <li><strong>{x.name}</strong>: {x.status === 'ok' ? 'erreichbar' : x.status === 'limit' ? 'Kontingent erreicht' : x.status === 'deaktiviert' ? 'nicht eingerichtet' : x.status === 'teilweise' ? 'teilweise' : 'nicht erreichbar'}{x.detail ? ` – ${statusLabel(x.detail) !== x.detail ? statusLabel(x.detail) : x.detail}` : ''}</li>)}</ul></details>
          </div>
        )}
        {check && (
          <div class="stack" style="margin-top:12px">
            <div><h3>Bestätigte Angebote ({confirmed.length})</h3>{confirmed.length ? confirmed.map((o) => <OfferCard o={o} />) : <div class="small muted">Keine bestätigten alternativen Angebote.</div>}</div>
            {incomplete.length > 0 && <div><h3>Unvollständig berechnete Angebote ({incomplete.length})</h3><div class="tiny">Versand- oder Einfuhrkosten konnten nicht zuverlässig ermittelt werden – diese Angebote zählen nicht als Bestpreis.</div>{incomplete.map((o) => <OfferCard o={o} />)}</div>}
            {unconfirmed.length > 0 && <div><h3>Unbestätigte Treffer ({unconfirmed.length})</h3><div class="tiny">Die Produktübereinstimmung ist nicht sicher genug. Wenn Sie ein Angebot selbst geprüft haben, können Sie es bestätigen.</div>{unconfirmed.map((o) => <OfferCard o={o} onConfirm={(url) => act(() => api(`/api/products/${id}/offers`, { method: 'POST', body: { url, confirmed: true } }), 'Angebot als exakt passend gespeichert. Es wird ab der nächsten Prüfung berücksichtigt.')} />)}</div>}
            {untrusted.length > 0 && <div><h3>Nicht ausreichend vertrauenswürdige Händler ({untrusted.length})</h3>{untrusted.map((o) => <OfferCard o={o} />)}</div>}
            {rest.length > 0 && <details><summary>Weitere geprüfte Seiten ({rest.length}) – ausgeschlossen oder nicht erreichbar</summary>{rest.map((o) => <OfferCard o={o} />)}</details>}
          </div>
        )}
      </div>

      <div class="card flush" style="margin-bottom:16px">
        <div style="padding:16px 18px 0"><h2>Preishistorie</h2><div class="tiny">Links sind historische Informationen – Angebote können inzwischen abgelaufen sein.</div></div>
        <div class="table-wrap"><table>
          <thead><tr><th>Datum</th><th>Preisreihe</th><th>Händler</th><th>Zustand</th><th>Produkt</th><th>Versand</th><th>Gesamt</th><th>Geprüft</th><th>Link</th></tr></thead>
          <tbody>{[...d.history].reverse().map((h: any) => (
            <tr><td>{date(h.day)}</td><td>{h.series === 'offiziell' ? 'Offiziell' : 'Alternativ'}</td><td>{h.merchant_name}</td><td><ConditionBadge c={h.condition} /></td>
              <td class="num">{euro(h.item_cents)}</td><td class="num">{h.shipping_known === 0 ? 'zzgl.' : h.shipping_cents ? euro(h.shipping_cents) : 'frei'}</td><td class="num"><strong>{euro(h.total_cents)}</strong>{h.total_cents === s.low ? ' ▼' : ''}</td>
              <td class="tiny">{dateTime(h.observed_at)}</td><td><ExtLink href={h.offer_url} historic>Angebot</ExtLink></td></tr>
          ))}</tbody>
        </table></div>
        {d.history.length === 0 && <div class="empty-state">Noch keine bestätigten Preise. Die Historie beginnt mit der ersten erfolgreichen Prüfung – es werden keine Preise rückwirkend geschätzt.</div>}
      </div>

      <div class="grid2">
        <div class="card">
          <h2>Überwachte Händlerlinks</h2>
          {d.known_offers.length === 0 && <div class="small muted">Noch keine. Gefundene passende Händler werden hier gespeichert und täglich erneut geprüft.</div>}
          {d.known_offers.map((k: any) => (
            <div class="offer-row"><div style="min-width:0"><ExtLink href={k.url}>{hostOf(k.url)}</ExtLink><div class="tiny">{k.source === 'manuell' ? 'Von Ihnen hinzugefügt' : `Gefunden über ${k.source.replace('suche:', '')}`}{k.confirmed_by_user ? ' · von Ihnen bestätigt' : ''}{k.disabled ? ' · deaktiviert (wiederholt fehlerhaft)' : ''} · zuletzt: {statusLabel(k.last_status)}</div></div>
              <button class="small ghost" onClick={() => act(() => api(`/api/products/${id}/offers`, { method: 'POST', body: { url: k.url, confirmed: !!k.confirmed_by_user, disabled: !k.disabled } }), k.disabled ? 'Link wieder aktiviert.' : 'Link deaktiviert.')}>{k.disabled ? 'Aktivieren' : 'Deaktivieren'}</button></div>
          ))}
        </div>
        {d.variants.length > 1 && (
          <div class="card"><h2>Variantenhistorie</h2><div class="tiny" style="margin-bottom:8px">Jede Variante hat eine eigene Preishistorie.</div>
            {d.variants.map((x: any) => { const c = d.variant_counts.find((y: any) => y.variant_id === x.id); return (
              <div class="offer-row"><div>{x.label}{x.id === p.current_variant_id && <> <Badge kind="info">aktuell</Badge></>}<div class="tiny">angelegt {date(x.created_at)}{x.retired_at ? `, ersetzt ${date(x.retired_at)}` : ''}</div></div><div class="tiny">{c ? `${c.n} Einträge (${date(c.first)}–${date(c.last)})` : 'keine Preise'}</div></div>
            ); })}
          </div>
        )}
      </div>
    </div>
  );
}
