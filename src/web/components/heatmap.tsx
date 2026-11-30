import { useMemo, useState } from 'preact/hooks';
import { computeScale, heatCell } from '../../shared/heatmap';
import { valueOf, type SeriesKey } from '../../shared/stats';
import { addDays, localDay } from '../../shared/time';
import type { Enriched } from '../data';
import { condLabel, euro, shortDay, signedEuro, weekday } from '../format';
import { DayDialog } from './day-dialog';
import { Thumb } from './ui';

export const SERIES_OPTIONS: [SeriesKey, string][] = [['best', 'Günstigster Gesamtpreis'], ['offiziell', 'Offizieller Preis'], ['alternativ', 'Günstigster Händler']];

export function productStatusLabel(p: Enriched): { text: string; kind: 'good' | 'warn' | 'bad' | '' } {
  if (p.status === 'paused') return { text: 'Pausiert', kind: '' };
  if (p.status === 'archived') return { text: 'Archiviert', kind: '' };
  const c = p.check;
  if (!c) return { text: 'Noch nicht geprüft', kind: '' };
  if (c.official_status === 'ausverkauft' && c.alternative_status !== 'bestaetigt') return { text: 'Nicht verfügbar', kind: 'bad' };
  if (['groesse_nicht_verfuegbar', 'farbe_nicht_verfuegbar'].includes(c.official_status) && c.alternative_status !== 'bestaetigt') return { text: 'Variante nicht verfügbar', kind: 'bad' };
  if (c.official_status !== 'bestaetigt' && c.alternative_status !== 'bestaetigt') return { text: 'Kein bestätigter Preis', kind: 'warn' };
  if (!c.search_complete) return { text: 'Suche unvollständig', kind: 'warn' };
  return { text: 'Aktiv', kind: 'good' };
}

export function Heatmap({ products, days = 30, compact = false, seriesKey: initialKey = 'best' }: { products: Enriched[]; days?: number | 'alle'; compact?: boolean; seriesKey?: SeriesKey }) {
  const [seriesKey, setSeriesKey] = useState<SeriesKey>(initialKey);
  const [newestFirst, setNewestFirst] = useState(true);
  const [showStats, setShowStats] = useState(() => typeof window !== 'undefined' && window.innerWidth >= 1700);
  const stats = !compact && showStats;
  const [sel, setSel] = useState<{ p: Enriched; day: string } | null>(null);

  const dayList = useMemo(() => {
    const today = localDay(new Date());
    let first = today;
    for (const p of products) for (const r of p.rows) if (r[0] < first) first = r[0];
    const list: string[] = [];
    if (days === 'alle') { for (let d = first; d <= today; d = addDays(d, 1)) list.push(d); }
    else for (let i = days - 1; i >= 0; i--) list.push(addDays(today, -i));
    return newestFirst ? list.reverse() : list;
  }, [products, days, newestFirst]);

  // Farbskala pro Produkt über die GESAMTE bestätigte Historie der gewählten Preisreihe
  const scales = useMemo(() => Object.fromEntries(products.map((p) => [p.id, computeScale(p.rows.map((r) => valueOf(r, seriesKey)))])), [products, seriesKey]);

  if (products.length === 0) return <div class="empty-state">Noch keine Produkte. <a href="/produkte/neu">Erstes Produkt hinzufügen</a></div>;
  return (
    <div>
      <div class="row" style="margin-bottom:10px">
        <div class="seg" role="group" aria-label="Preisreihe">
          {SERIES_OPTIONS.map(([k, l]) => <button type="button" class={k === seriesKey ? 'on' : ''} aria-pressed={k === seriesKey} onClick={() => setSeriesKey(k)}>{l}</button>)}
        </div>
        <button class="small" onClick={() => setNewestFirst(!newestFirst)} title="Datumsreihenfolge umkehren">{newestFirst ? 'Neueste zuerst ↓' : 'Älteste zuerst ↑'}</button>
        {!compact && <button class="small hide-m" aria-pressed={showStats} onClick={() => setShowStats(!showStats)}>{showStats ? 'Kennzahlen ausblenden' : 'Kennzahlen einblenden'}</button>}
        <span class="spacer" />
        <div class="legend"><span>▼ Tiefstpreis</span><span class="bar" aria-hidden="true" /><span>▲ Höchstpreis</span><span>▨ kein Preis</span></div>
      </div>
      <div class="heat-wrap">
        <table class="heat">
          <thead>
            <tr>
              <th class="sticky prod">Produkt</th>
              {stats && <>
                <th class="fixed hide-m">Aktuell</th><th class="fixed hide-m">Offiziell</th><th class="fixed hide-m">Günstigster Händler</th>
                <th class="fixed hide-m">Tiefstpreis</th><th class="fixed hide-m">Höchstpreis</th><th class="fixed hide-m">Δ Vortag</th><th class="fixed hide-m">Ersparnis</th><th class="fixed hide-m">Status</th>
              </>}
              {dayList.map((d) => <th class="day"><div>{shortDay(d)}</div><div class="tiny">{weekday(d)}</div></th>)}
            </tr>
          </thead>
          <tbody>
            {products.map((p) => {
              const byDay = new Map(p.rows.map((r) => [r[0], r]));
              const s = p.stats;
              const st = productStatusLabel(p);
              return (
                <tr>
                  <td class="sticky prod">
                    <a href={`/produkt/${p.id}`} class="row" style="flex-wrap:nowrap;gap:8px;color:inherit">
                      <Thumb src={p.image_url} alt="" />
                      <div style="min-width:0">
                        <div class="name" title={p.name}>{p.name}</div>
                        <div class="tiny">{p.brand ?? ''}{p.variant_label && p.variant_label !== 'Standard' ? ` · ${p.variant_label}` : ''}</div>
                        <div class="tiny only-m num">{euro(s.current)}</div>
                      </div>
                    </a>
                  </td>
                  {stats && <>
                    <td class="fixed hide-m"><strong>{euro(s.current)}</strong>{s.currentLimited && s.current !== null && <div class="tiny" title="Nur eine der beiden Preisreihen verfügbar">eingeschränkte Datenlage</div>}</td>
                    <td class="fixed hide-m">{euro(s.official)}</td>
                    <td class="fixed hide-m">{euro(s.alternative)}<div class="tiny">{s.alternativeMerchant ?? ''}</div></td>
                    <td class="fixed hide-m">{euro(s.low)}</td>
                    <td class="fixed hide-m">{euro(s.high)}</td>
                    <td class="fixed hide-m" style={{ color: s.changeVsPrev && s.changeVsPrev < 0 ? 'var(--good)' : s.changeVsPrev && s.changeVsPrev > 0 ? 'var(--bad)' : undefined }}>{s.changeVsPrev === null ? '–' : `${s.changeVsPrev < 0 ? '▼ ' : s.changeVsPrev > 0 ? '▲ ' : ''}${signedEuro(s.changeVsPrev)}`}</td>
                    <td class="fixed hide-m">{s.savingVsOfficial && s.savingVsOfficial > 0 ? euro(s.savingVsOfficial) : '–'}</td>
                    <td class="fixed hide-m"><span class={`badge ${st.kind}`}>{st.text}</span></td>
                  </>}
                  {dayList.map((d) => {
                    const r = byDay.get(d);
                    const v = r ? valueOf(r, seriesKey) : null;
                    if (v === null) return <td class="cell empty" title={`${shortDay(d)}: kein bestätigter Preis`}>–</td>;
                    const c = heatCell(v, scales[p.id]);
                    const cond = seriesKey === 'offiziell' ? r![5] : seriesKey === 'alternativ' ? r![4] : (r![2] === v && (r![1] === null || r![2]! < r![1]!) ? r![4] : r![5]);
                    const special = cond === 'bware' || cond === 'outlet';
                    const plusShip = (v === r![1] && r![7] === 1) || (v === r![2] && r![8] === 1);
                    return (
                      <td class="cell" style={{ background: c.color, color: c.textColor }} title={`${p.name}, ${shortDay(d)}: ${euro(v)}${plusShip ? ' zzgl. Versand' : ''} – ${c.label}${special ? ` (${condLabel(cond)})` : ''}`}
                        onClick={() => setSel({ p, day: d })} tabIndex={0} onKeyDown={(e) => { if (e.key === 'Enter') setSel({ p, day: d }); }}>
                        {c.marker && <span aria-hidden="true">{c.marker} </span>}{euro(v).replace(/\s?€/, '')}{special && <sup title={condLabel(cond)}>{cond === 'bware' ? 'B' : 'O'}</sup>}{plusShip && <sup title="zzgl. Versand (Versandkosten nicht angegeben)">+V</sup>}
                      </td>
                    );
                  })}
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      <div class="tiny" style="margin-top:6px">Farben werden für jedes Produkt einzeln aus seiner gesamten bestätigten Preishistorie berechnet. Hochgestelltes B = B-Ware, O = Outlet, +V = zzgl. Versand (Versandkosten im Shop nicht angegeben). Antippen für Details.</div>
      {sel && <DayDialog product={sel.p} day={sel.day} onClose={() => setSel(null)} />}
    </div>
  );
}
