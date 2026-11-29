import { fetchJson } from '../http';
import { QuotaExceededError, type SearchHit, type SearchProvider } from './types';

// Tavily Search API – kostenloser Tarif: 1.000 Credits/Monat, 1 Credit pro "basic"-Suche, keine Kreditkarte.
export class TavilyProvider implements SearchProvider {
  id = 'tavily';
  name = 'Tavily';
  monthlyQuota = 1000;
  constructor(private apiKey: string | undefined) {}
  enabled() { return !!this.apiKey; }
  async search(query: string, opts: { country: string; maxResults: number }): Promise<SearchHit[]> {
    try {
      const res = await fetchJson<{ results: { url: string; title: string; content: string }[] }>('https://api.tavily.com/search', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${this.apiKey}` },
        body: JSON.stringify({ query, search_depth: 'basic', max_results: Math.min(opts.maxResults, 20), include_answer: false, include_raw_content: false, topic: 'general' }),
      });
      return (res.results ?? []).map((r) => ({ url: r.url, title: r.title ?? '', snippet: (r.content ?? '').slice(0, 400), provider: this.id }));
    } catch (e) {
      const st = (e as { status?: number }).status;
      if (st === 429 || st === 432 || st === 433) throw new QuotaExceededError(this.name);
      throw e;
    }
  }
}
