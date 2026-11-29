import { useState } from 'preact/hooks';
import { useOverview } from '../data';
import { Heatmap } from '../components/heatmap';
import { ErrorBox, Loading, Seg } from '../components/ui';
import { applyFilters, EMPTY_FILTERS, FilterBar, type Filters } from './products';

type Range = '7' | '14' | '30' | '90' | '180' | 'alle';
const RANGES: [Range, string][] = [['7', '7 Tage'], ['14', '14 Tage'], ['30', '30 Tage'], ['90', '90 Tage'], ['180', '180 Tage'], ['alle', 'Alle']];

export function HeatmapPage() {
  const { data, products, error, loading } = useOverview();
  const [range, setRange] = useState<Range>('30');
  const [f, setF] = useState<Filters>(EMPTY_FILTERS);
  if (loading && !data) return <Loading />;
  if (!data) return <ErrorBox error={error} />;
  const list = applyFilters(products.filter((p) => p.status !== 'archived'), f);
  return (
    <div>
      <div class="page-head"><div><h1>Preis-Heatmap</h1><div class="muted small">Dunkelgrün = günstigster bisher bestätigter Preis des Produkts, Rot = teuerster. Grau schraffiert = an diesem Tag kein bestätigter Preis.</div></div></div>
      <div class="row" style="margin-bottom:12px"><Seg label="Zeitraum" value={range} options={RANGES} onChange={setRange} /></div>
      <FilterBar products={products} f={f} setF={setF} />
      <div class="card flush" style="padding:14px">
        <Heatmap products={list} days={range === 'alle' ? 'alle' : Number(range)} />
      </div>
    </div>
  );
}
