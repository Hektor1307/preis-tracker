import { fetchJson } from '../http';
import { QuotaExceededError, type SearchHit, type SearchProvider } from './types';

// Exa Search API – kostenloses Monatsguthaben (laut Anbieter ohne Kreditkarte). Kontingent als Aufrufe geschätzt.
export class ExaProvider implements SearchProvider {
  id = 'exa';
  name = 'Exa';
  monthlyQuota = 1000;
  constructor(private apiKey: string | undefined) {}
  enabled() { return !!this.apiKey; }
  async search(query: string, opts: { country: string; maxResults: number }): Promise<SearchHit[]> {
    try {
      const res = await fetchJson<{ results: { url: string; title: string | null; text?: string }[] }>('https://api.exa.ai/search', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'x-api-key': this.apiKey! },
        body: JSON.stringify({ query, numResults: Math.min(opts.maxResults, 10), type: 'auto', userLocation: opts.country }),
      });
      return (res.results ?? []).map((r) => ({ url: r.url, title: r.title ?? '', snippet: (r.text ?? '').slice(0, 400), provider: this.id }));
    } catch (e) {
      const st = (e as { status?: number }).status;
      if (st === 402 || st === 429) throw new QuotaExceededError(this.name);
      throw e;
    }
  }
}
