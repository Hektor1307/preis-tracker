// Client für die Kommunikation der Engine mit dem Cloudflare Worker (geschützt per ENGINE_TOKEN).
import { fetchJson } from './http';
import type { EvaluatedOffer, ProductRecord, VariantRecord } from '../shared/types';
import type { MerchantInfo } from './evaluate';
import type { TrustSignals } from '../shared/trust';
import type { SearchHit } from './search/types';

export interface KnownOffer { id: string; url: string; domain: string; source: string; confirmed_by_user: boolean; fail_count: number }

export interface ClaimResponse {
  skip?: string;
  run_id?: string;
  settings?: { country: string; postal_code: string | null; search_budget_pct: number; max_new_candidates: number; timezone: string };
  products?: { product: ProductRecord; variant: VariantRecord | null; known_offers: KnownOffer[]; official_reference_cents: number | null }[];
  merchants?: (MerchantInfo & { checked_at: string | null })[];
  usage?: Record<string, number>;
  day_index?: number;
  /** Mac-Modus: Suchdienste, die die App stellvertretend ausführen kann */
  search_providers?: { id: string; name: string; monthly_quota: number | null }[];
}

export interface SourceReport { id: string; name: string; status: 'ok' | 'fehler' | 'limit' | 'deaktiviert' | 'teilweise'; calls: number; errors: number; detail?: string }

export interface ProductResultPayload {
  run_id: string;
  product_id: string;
  variant_id: string;
  checked_at: string;
  official: EvaluatedOffer | null;
  offers: EvaluatedOffer[];
  sources: SourceReport[];
  search_complete: boolean;
  messages: string[];
  known_offer_updates: { url: string; domain: string; source: string; status: string; score: number }[];
}

export class WorkerApi {
  constructor(private baseUrl: string, private token: string) {}
  private async post<T>(path: string, body: unknown): Promise<T> {
    return fetchJson<T>(`${this.baseUrl.replace(/\/$/, '')}${path}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${this.token}` },
      body: JSON.stringify(body),
      timeoutMs: 60000,
    });
  }
  claim(body: { run_id?: string; trigger: string; product_id?: string; github_run_url?: string; runner?: string }) { return this.post<ClaimResponse>('/api/engine/claim', body); }
  heartbeat(run_id: string, note: string) { return this.post<{ ok: boolean; cancelled?: boolean }>('/api/engine/heartbeat', { run_id, note }); }
  merchants(merchants: { domain: string; name: string | null; country: string | null; trust_level: string; trust_score: number | null; trust_reasons: unknown; signals: TrustSignals }[]) { return this.post<{ ok: boolean }>('/api/engine/merchants', { merchants }); }
  fx(date: string, rates: Record<string, string>, source: string) { return this.post<{ ok: boolean }>('/api/engine/fx', { date, rates, source }); }
  result(payload: ProductResultPayload) { return this.post<{ ok: boolean; notifications: number; new_low?: boolean }>('/api/engine/result', payload); }
  usage(month: string, provider: string, calls: number, errors: number) { return this.post<{ ok: boolean }>('/api/engine/usage', { month, provider, calls, errors }); }
  search(provider: string, query: string, country: string, max_results: number) { return this.post<{ hits: SearchHit[] }>('/api/engine/search', { provider, query, country, max_results }).then((r) => r.hits ?? []); }
  finish(run_id: string, status: string, error: string | null, sources: SourceReport[], products_priced = 0) { return this.post<{ ok: boolean }>('/api/engine/finish', { run_id, status, error, sources, products_priced }); }
}
