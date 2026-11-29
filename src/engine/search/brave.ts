import { fetchJson } from '../http';
import { QuotaExceededError, type SearchHit, type SearchProvider } from './types';

// Brave Search API – erfordert eine Kreditkarte beim Anbieter. Nur nutzen, wenn Sie dem ausdrücklich zugestimmt haben.
export class BraveProvider implements SearchProvider {
  id = 'brave';
  name = 'Brave Search';
  monthlyQuota = 1000;
  constructor(private apiKey: string | undefined) {}
  enabled() { return !!this.apiKey; }
  async search(query: string, opts: { country: string; maxResults: number }): Promise<SearchHit[]> {
    const u = new URL('https://api.search.brave.com/res/v1/web/search');
    u.searchParams.set('q', query);
    u.searchParams.set('count', String(Math.min(opts.maxResults, 20)));
    u.searchParams.set('country', opts.country);
    u.searchParams.set('search_lang', 'de');
    try {
      const res = await fetchJson<{ web?: { results: { url: string; title: string; description: string }[] } }>(u.toString(), {
        headers: { Accept: 'application/json', 'X-Subscription-Token': this.apiKey! },
      });
      return (res.web?.results ?? []).map((r) => ({ url: r.url, title: r.title, snippet: r.description, provider: this.id }));
    } catch (e) {
      if ((e as { status?: number }).status === 429 || (e as { status?: number }).status === 402) throw new QuotaExceededError(this.name);
      throw e;
    }
  }
}
