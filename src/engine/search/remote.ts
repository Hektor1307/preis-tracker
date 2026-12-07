import { QuotaExceededError, type SearchHit, type SearchProvider } from './types';
import type { WorkerApi } from '../api';

// Mac-Modus: Die Suchschlüssel bleiben in der Cloud. Der Mac bittet die App, die Suche auszuführen.
export class RemoteSearchProvider implements SearchProvider {
  constructor(private api: WorkerApi, public id: string, public name: string, public monthlyQuota: number | null, private available: boolean) {}
  enabled() { return this.available; }
  async search(query: string, opts: { country: string; maxResults: number }): Promise<SearchHit[]> {
    try {
      return await this.api.search(this.id, query, opts.country, opts.maxResults);
    } catch (e) {
      if ((e as { status?: number }).status === 429) throw new QuotaExceededError(this.name);
      throw e;
    }
  }
}
