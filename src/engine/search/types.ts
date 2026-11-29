// Erweiterbare Suchanbieter-Architektur. Neue Anbieter implementieren SearchProvider.

export interface SearchHit {
  url: string;
  title: string;
  snippet: string;
  provider: string;
  /** Strukturierte Zusatzdaten (z. B. eBay-Angebot) – ersetzen NICHT die Prüfung auf der Händlerseite */
  structured?: Record<string, unknown>;
}

export class QuotaExceededError extends Error {
  constructor(provider: string) { super(`Kontingent von ${provider} erreicht`); }
}

export interface SearchProvider {
  id: string;
  name: string;
  /** Monatliches Kontingent (Anzahl Aufrufe), null = unbekannt */
  monthlyQuota: number | null;
  enabled(): boolean;
  search(query: string, opts: { country: string; maxResults: number }): Promise<SearchHit[]>;
}
