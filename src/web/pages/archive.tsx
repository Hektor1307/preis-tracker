import { useState } from 'preact/hooks';
import { api } from '../api';
import { invalidateOverview, useOverview } from '../data';
import { ErrorBox, Loading, Thumb } from '../components/ui';
import { date, euro } from '../format';

export function Archive() {
  const { data, products, error, loading, reload } = useOverview(true);
  const [msg, setMsg] = useState<string | null>(null);
  if (loading && !data) return <Loading />;
  if (!data) return <ErrorBox error={error} />;
  const archived = products.filter((p) => p.status === 'archived');
  async function reactivate(id: string) {
    try { await api(`/api/products/${id}/status`, { method: 'POST', body: { status: 'active' } }); setMsg('Produkt wieder aktiviert.'); invalidateOverview(); reload(); } catch (e) { setMsg((e as Error).message); }
  }
  async function remove(id: string, name: string) {
    if (!confirm(`„${name}“ und die gesamte Preishistorie endgültig löschen? Dies kann nicht rückgängig gemacht werden.`)) return;
    try { await api(`/api/products/${id}`, { method: 'DELETE' }); setMsg('Produkt gelöscht.'); invalidateOverview(); reload(); } catch (e) { setMsg((e as Error).message); }
  }
  return (
    <div>
      <div class="page-head"><div><h1>Archiv</h1><div class="muted small">Archivierte Produkte werden nicht mehr geprüft. Ihre Preishistorie bleibt vollständig erhalten.</div></div></div>
      {msg && <div class="alert">{msg}</div>}
      <div class="card">
        {archived.length === 0 && <div class="empty-state">Keine archivierten Produkte.</div>}
        {archived.map((p) => (
          <div class="list-item">
            <Thumb src={p.image_url} alt="" />
            <div style="flex:1;min-width:0">
              <a href={`/produkt/${p.id}`} style="font-weight:600;color:inherit">{p.name}</a>
              <div class="tiny">{p.brand ?? ''} · archiviert am {date(p.archived_at)} · {p.rows.length} Tage Historie</div>
              <div class="tiny num">Tiefstpreis {euro(p.stats.low)} · Höchstpreis {euro(p.stats.high)} · zuletzt {euro(p.stats.current)}</div>
            </div>
            <div class="row" style="gap:6px">
              <button class="small" onClick={() => reactivate(p.id)}>Reaktivieren</button>
              <button class="small danger" onClick={() => remove(p.id, p.name)}>Löschen</button>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}
