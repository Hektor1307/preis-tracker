import { fetchJson } from '../http';
import { QuotaExceededError, type SearchHit, type SearchProvider } from './types';

// eBay Browse API – nur nutzbar, wenn eBay Ihnen Produktivzugang gewährt hat (Partner-Freigabe nötig).
// Gefundene Angebote werden wie alle anderen anschließend auf der Angebotsseite bzw. über getItem verifiziert.
export class EbayProvider implements SearchProvider {
  id = 'ebay';
  name = 'eBay Browse API';
  monthlyQuota = 150000;
  private token: { value: string; exp: number } | null = null;
  constructor(private clientId: string | undefined, private clientSecret: string | undefined) {}
  enabled() { return !!this.clientId && !!this.clientSecret; }

  private async getToken(): Promise<string> {
    if (this.token && this.token.exp > Date.now() + 60000) return this.token.value;
    const basic = Buffer.from(`${this.clientId}:${this.clientSecret}`).toString('base64');
    const res = await fetchJson<{ access_token: string; expires_in: number }>('https://api.ebay.com/identity/v1/oauth2/token', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded', Authorization: `Basic ${basic}` },
      body: 'grant_type=client_credentials&scope=https%3A%2F%2Fapi.ebay.com%2Foauth%2Fapi_scope',
    });
    this.token = { value: res.access_token, exp: Date.now() + res.expires_in * 1000 };
    return res.access_token;
  }

  async search(query: string, opts: { country: string; maxResults: number }): Promise<SearchHit[]> {
    const token = await this.getToken();
    const u = new URL('https://api.ebay.com/buy/browse/v1/item_summary/search');
    u.searchParams.set('q', query);
    u.searchParams.set('limit', String(Math.min(opts.maxResults, 50)));
    // Nur Neuware / neu-sonstige, Sofortkauf, Lieferung nach DE, gewerbliche Verkäufer
    u.searchParams.set('filter', `conditionIds:{1000|1500},buyingOptions:{FIXED_PRICE},deliveryCountry:${opts.country},sellerAccountTypes:{BUSINESS}`);
    try {
      const res = await fetchJson<{ itemSummaries?: any[] }>(u.toString(), {
        headers: { Authorization: `Bearer ${token}`, 'X-EBAY-C-MARKETPLACE-ID': 'EBAY_DE', 'X-EBAY-C-ENDUSERCTX': `contextualLocation=country=${opts.country}` },
      });
      return (res.itemSummaries ?? []).map((it) => ({
        url: it.itemWebUrl, title: it.title ?? '', snippet: '', provider: this.id,
        structured: {
          itemId: it.itemId, price: it.price, conditionId: it.conditionId, seller: it.seller,
          shippingOptions: it.shippingOptions, itemLocation: it.itemLocation, gtin: it.gtin, epid: it.epid,
        },
      }));
    } catch (e) {
      if ((e as { status?: number }).status === 429) throw new QuotaExceededError(this.name);
      throw e;
    }
  }
}
