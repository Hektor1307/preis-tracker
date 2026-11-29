import { useMemo, useState } from 'preact/hooks';
import { useOverview, type Enriched } from '../data';
import { productStatusLabel } from '../components/heatmap';
import { ConditionBadge, ErrorBox, Loading, Thumb } from '../components/ui';
import { catLabel, date, euro, pct, signedEuro } from '../format';
import { CATEGORIES, CONDITION_LABELS } from '../../shared/types';
import { addDays, localDay } from '../../shared/time';

type SortKey = 'name' | 'brand' | 'category' | 'current' | 'merchant' | 'low' | 'high' | 'saving' | 'savingPct' | 'change' | 'status';
const SORTS: [SortKey, string][] = [['name', 'Produktname'], ['brand', 'Marke'], ['category', 'Kategorie'], ['current', 'Aktueller Preis'], ['merchant', 'Händler'], ['low', 'Tiefstpreis'], ['high', 'Höchstpreis'], ['saving', 'Ersparnis (€)'], ['savingPct', 'Ersparnis (%)'], ['change', 'Letzte Veränderung'], ['status', 'Status']];

export interface Filters { q: string; brand: string; category: string; merchant: string; condition: string; availability: string; status: string; newLow: boolean; period: string; minPrice: string; maxPrice: string }
export const EMPTY_FILTERS: Filters = { q: '', brand: '', category: '', merchant: '', condition: '', availability: '', status: '', newLow: false, period: '', minPrice: '', maxPrice: '' };

export function applyFilters(list: Enriched[], f: Filters): Enriched[] {
  const q = f.q.trim().toLowerCase();
  const since = f.period ? addDays(localDay(new Date()), -Number(f.period)) : null;
  return list.filter((p) => {
    if (q && ![p.name, p.brand, p.model, p.mpn, p.gtin, p.notes, ...p.alt_names].some((x) => x?.toLowerCase().includes(q))) return false;
    if (f.brand && p.brand !== f.brand) return false;
    if (f.category && p.category !== f.category) return false;
    if (f.merchant && p.stats.currentMerchant !== f.merchant) return false;
    if (f.condition && p.stats.currentCondition !== f.condition) return false;
    if (f.status && productStatusLabel(p).text !== f.status) return false;
    if (f.availability === 'verfuegbar' && p.stats.current === null) return false;
    if (f.availability === 'nicht' && productStatusLabel(p).kind !== 'bad') return false;
    if (f.newLow && !p.stats.isNewLow) return false;
    if (since && !(p.stats.currentDay && p.stats.currentDay >= since)) return false;
    if (f.minPrice && (p.stats.current ?? 0) < Number(f.minPrice) * 100) return false;
    if (f.maxPrice && (p.stats.current ?? Infinity) > Number(f.maxPrice) * 100) return false;
    return true;
  });
}

function sortVal(p: Enriched, k: SortKey): string | number {
  switch (k) {
    case 'name': return p.name.toLowerCase();
    case 'brand': return (p.brand ?? '').toLowerCase();
    case 'category': return catLabel(p.category);
    case 'current': return p.stats.current ?? Infinity;
    case 'merchant': return (p.stats.currentMerchant ?? '').toLowerCase();
    case 'low': return p.stats.low ?? Infinity;
    case 'high': return p.stats.high ?? -Infinity;
    case 'saving': return p.stats.savingVsOfficial ?? -Infinity;
    case 'savingPct': return p.stats.savingVsOfficialPct ?? -Infinity;
    case 'change': return p.stats.changeVsPrev ?? 0;
    case 'status': return productStatusLabel(p).text;
  }
}

export function FilterBar({ products, f, setF }: { products: Enriched[]; f: Filters; setF: (f: Filters) => void }) {
  const [open, setOpen] = useState(false);
  const brands = [...new Set(products.map((p) => p.brand).filter(Boolean))].sort() as string[];
  const merchants = [...new Set(products.map((p) => p.stats.currentMerchant).filter(Boolean))].sort() as string[];
  const statuses = [...new Set(products.map((p) => productStatusLabel(p).text))].sort();
  const set = (k: keyof Filters) => (e: Event) => setF({ ...f, [k]: (e.target as HTMLInputElement).type === 'checkbox' ? (e.target as HTMLInputElement).checked : (e.target as HTMLInputElement).value });
  const activeCount = Object.entries(f).filter(([k, v]) => k !== 'q' && v).length;
  return (
    <div class="card" style="padding:12px;margin-bottom:14px">
      <div class="row">
        <input type="search" placeholder="Produkte suchen (Name, Marke, Artikelnummer, EAN …)" value={f.q} onInput={set('q')} style="flex:1;min-width:200px" aria-label="Produktsuche" />
        <button onClick={() => setOpen(!open)} aria-expanded={open}>Filter{activeCount ? ` (${activeCount})` : ''}</button>
        {activeCount > 0 && <button class="ghost small" onClick={() => setF({ ...EMPTY_FILTERS, q: f.q })}>Zurücksetzen</button>}
      </div>
      {open && (
        <div class="fields" style="margin-top:12px">
          <div class="field"><label>Marke</label><select value={f.brand} onChange={set('brand')}><option value="">Alle</option>{brands.map((b) => <option>{b}</option>)}</select></div>
          <div class="field"><label>Kategorie</label><select value={f.category} onChange={set('category')}><option value="">Alle</option>{Object.entries(CATEGORIES).map(([k, v]) => <option value={k}>{v}</option>)}</select></div>
          <div class="field"><label>Händler (aktuell günstigster)</label><select value={f.merchant} onChange={set('merchant')}><option value="">Alle</option>{merchants.map((m) => <option>{m}</option>)}</select></div>
          <div class="field"><label>Artikelzustand</label><select value={f.condition} onChange={set('condition')}><option value="">Alle</option>{Object.entries(CONDITION_LABELS).slice(0, 4).map(([k, v]) => <option value={k}>{v}</option>)}</select></div>
          <div class="field"><label>Verfügbarkeit</label><select value={f.availability} onChange={set('availability')}><option value="">Alle</option><option value="verfuegbar">Mit bestätigtem Preis</option><option value="nicht">Nicht verfügbar</option></select></div>
          <div class="field"><label>Produktstatus</label><select value={f.status} onChange={set('status')}><option value="">Alle</option>{statuses.map((s) => <option>{s}</option>)}</select></div>
          <div class="field"><label>Preis geprüft im Zeitraum</label><select value={f.period} onChange={set('period')}><option value="">Beliebig</option><option value="1">Heute/gestern</option><option value="7">Letzte 7 Tage</option><option value="30">Letzte 30 Tage</option></select></div>
          <div class="field"><label>Aktueller Preis von/bis (€)</label><div class="row" style="flex-wrap:nowrap"><input inputMode="decimal" value={f.minPrice} onInput={set('minPrice')} placeholder="von" /><input inputMode="decimal" value={f.maxPrice} onInput={set('maxPrice')} placeholder="bis" /></div></div>
          <div class="field"><label>&nbsp;</label><label class="check"><input type="checkbox" checked={f.newLow} onChange={set('newLow')} /> Nur neu erreichte Tiefstpreise</label></div>
        </div>
      )}
    </div>
  );
}

export function Products() {
  const { products, error, loading, data } = useOverview();
  const [f, setF] = useState<Filters>(EMPTY_FILTERS);
  const [sort, setSort] = useState<{ k: SortKey; asc: boolean }>({ k: 'name', asc: true });
  const list = useMemo(() => {
    const l = applyFilters(products, f);
    return l.sort((a, b) => { const x = sortVal(a, sort.k); const y = sortVal(b, sort.k); return (x < y ? -1 : x > y ? 1 : 0) * (sort.asc ? 1 : -1); });
  }, [products, f, sort]);
  if (loading && !data) return <Loading />;
  const th = (k: SortKey, label: string) => <th class="sortable" onClick={() => setSort({ k, asc: sort.k === k ? !sort.asc : true })} aria-sort={sort.k === k ? (sort.asc ? 'ascending' : 'descending') : undefined}>{label}{sort.k === k ? (sort.asc ? ' ↑' : ' ↓') : ''}</th>;
  return (
    <div>
      <div class="page-head"><div><h1>Produkte</h1><div class="muted small">{products.filter((p) => p.status === 'active').length} von 20 aktiv</div></div><span class="spacer" /><a class="btn primary" href="/produkte/neu">＋ Produkt hinzufügen</a></div>
      <ErrorBox error={error} />
      <FilterBar products={products} f={f} setF={setF} />
      <div class="row only-m" style="margin-bottom:10px"><label style="margin:0">Sortieren:</label><select value={`${sort.k}:${sort.asc}`} onChange={(e) => { const [k, a] = (e.target as HTMLSelectElement).value.split(':'); setSort({ k: k as SortKey, asc: a === 'true' }); }} style="width:auto;flex:1">{SORTS.flatMap(([k, l]) => [<option value={`${k}:true`}>{l} ↑</option>, <option value={`${k}:false`}>{l} ↓</option>])}</select></div>
      {list.length === 0 && <div class="card empty-state">{products.length ? 'Keine Produkte passen zu den Filtern.' : <>Noch keine Produkte. <a href="/produkte/neu">Jetzt das erste Produkt hinzufügen</a>.</>}</div>}
      {list.length > 0 && (
        <>
          <div class="card flush only-d"><div class="table-wrap"><table>
            <thead><tr><th></th>{th('name', 'Produkt')}{th('brand', 'Marke')}{th('category', 'Kategorie')}{th('current', 'Aktuell')}{th('merchant', 'Händler')}{th('low', 'Tiefstpreis')}{th('high', 'Höchstpreis')}{th('change', 'Δ Vortag')}{th('saving', 'Ersparnis')}{th('status', 'Status')}</tr></thead>
            <tbody>{list.map((p) => { const st = productStatusLabel(p); return (
              <tr>
                <td><Thumb src={p.image_url} alt="" /></td>
                <td><a href={`/produkt/${p.id}`} style="font-weight:600">{p.name}</a><div class="tiny">{p.variant_label !== 'Standard' ? p.variant_label : ''}</div></td>
                <td>{p.brand ?? '–'}</td><td>{catLabel(p.category)}</td>
                <td class="num"><strong>{euro(p.stats.current)}</strong>{p.stats.isNewLow && <div><span class="badge good">▼ neuer Tiefstpreis</span></div>}</td>
                <td>{p.stats.currentMerchant ?? '–'}<div><ConditionBadge c={p.stats.currentCondition} /></div></td>
                <td class="num">{euro(p.stats.low)}<div class="tiny">{date(p.stats.lowDay)}</div></td>
                <td class="num">{euro(p.stats.high)}</td>
                <td class="num">{signedEuro(p.stats.changeVsPrev)}</td>
                <td class="num">{(p.stats.savingVsOfficial ?? 0) > 0 ? <>{euro(p.stats.savingVsOfficial)}<div class="tiny">{pct(p.stats.savingVsOfficialPct)}</div></> : '–'}</td>
                <td><span class={`badge ${st.kind}`}>{st.text}</span></td>
              </tr>); })}</tbody>
          </table></div></div>
          <div class="card flush only-m">{list.map((p) => { const st = productStatusLabel(p); return (
            <a class="list-item" href={`/produkt/${p.id}`}>
              <Thumb src={p.image_url} alt="" />
              <div style="flex:1;min-width:0"><div style="font-weight:600;overflow:hidden;text-overflow:ellipsis;white-space:nowrap">{p.name}</div><div class="tiny">{p.brand ?? ''} · {p.stats.currentMerchant ?? 'kein Preis'}</div><span class={`badge ${st.kind}`}>{st.text}</span></div>
              <div style="text-align:right"><div class="num"><strong>{euro(p.stats.current)}</strong></div><div class="tiny num">Tief {euro(p.stats.low)}</div></div>
            </a>); })}</div>
        </>
      )}
    </div>
  );
}
