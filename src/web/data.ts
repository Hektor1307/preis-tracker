import { useEffect, useState } from 'preact/hooks';
import { api } from './api';
import { productStats, type ProductStats, type SeriesRow } from '../shared/stats';
import type { ProductRecord } from '../shared/types';

export interface OverviewProduct extends ProductRecord { variant_label: string | null; variant_size: string | null; variant_color: string | null }
export interface Overview {
  products: OverviewProduct[];
  series: Record<string, SeriesRow[]>;
  checks: Record<string, { checked_at: string; official_status: string; alternative_status: string; search_complete: number; messages: string[] }>;
  latest: Record<string, Record<string, any>>;
  status: any;
  unread_notifications: number;
  recent_lows: { product_id: string; created_at: string; total_cents: number; previous_low: number; saving: number; merchant: string; offer_url: string; condition: string; day: string }[];
}

export interface Enriched extends OverviewProduct { stats: ProductStats; rows: SeriesRow[]; check: Overview['checks'][string] | undefined }

let cache: { key: string; data: Overview; at: number } | null = null;
const listeners = new Set<() => void>();

export function invalidateOverview() { cache = null; listeners.forEach((l) => l()); }

export function useOverview(archived = false) {
  const key = archived ? 'archiv' : 'aktiv';
  const [state, setState] = useState<{ data: Overview | null; error: unknown; loading: boolean }>({ data: cache?.key === key ? cache.data : null, error: null, loading: true });
  const [tick, setTick] = useState(0);
  useEffect(() => { const l = () => setTick((t) => t + 1); listeners.add(l); return () => { listeners.delete(l); }; }, []);
  useEffect(() => {
    let alive = true;
    if (cache && cache.key === key && Date.now() - cache.at < 15000) { setState({ data: cache.data, error: null, loading: false }); return; }
    api<Overview>(`/api/overview${archived ? '?archiv=1' : ''}`)
      .then((d) => { cache = { key, data: d, at: Date.now() }; if (alive) setState({ data: d, error: null, loading: false }); })
      .catch((e) => alive && setState((s) => ({ ...s, error: e, loading: false })));
    return () => { alive = false; };
  }, [key, tick]);
  // Während eine Prüfung angefordert ist oder läuft, die Anzeige alle 10 Sekunden aktualisieren,
  // damit Ergebnis und Status ohne Neuladen der Seite erscheinen.
  const running = !!(state.data as any)?.status?.running;
  useEffect(() => {
    if (!running) return;
    const t = setTimeout(() => invalidateOverview(), 10000);
    return () => clearTimeout(t);
  }, [running, state.data]);
  const enriched: Enriched[] = (state.data?.products ?? []).map((p) => {
    const rows = state.data!.series[p.id] ?? [];
    return { ...p, rows, stats: productStats(rows), check: state.data!.checks[p.id] };
  });
  return { ...state, products: enriched, reload: invalidateOverview };
}
