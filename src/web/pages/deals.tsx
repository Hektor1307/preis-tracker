import { useState } from 'preact/hooks';
import { useOverview } from '../data';
import { ErrorBox, Loading } from '../components/ui';
import { DealList } from './dashboard';
import { applyFilters, EMPTY_FILTERS, FilterBar, type Filters } from './products';

export function Deals() {
  const { data, products, error, loading } = useOverview();
  const [f, setF] = useState<Filters>(EMPTY_FILTERS);
  if (loading && !data) return <Loading />;
  if (!data) return <ErrorBox error={error} />;
  const active = applyFilters(products.filter((p) => p.status === 'active'), f);
  return (
    <div>
      <div class="page-head"><div><h1>Aktuelle Angebote</h1><div class="muted small">Produkte, deren aktueller bestätigter Gesamtpreis unter dem offiziellen Preis liegt oder ihrem bisherigen Tiefstpreis entspricht. Sortiert nach Ersparnis.</div></div></div>
      <FilterBar products={products} f={f} setF={setF} />
      <div class="card"><DealList products={active} /></div>
      <p class="tiny">Alle Preise sind Gesamtpreise für eine Lieferung nach Deutschland (inkl. Versand und – soweit bekannt – Einfuhrabgaben). Händlerbewertungen sind Einschätzungen anhand öffentlich prüfbarer Merkmale und keine Garantie.</p>
    </div>
  );
}
