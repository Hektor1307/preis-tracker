export interface Env {
  DB: D1Database;
  ASSETS: Fetcher;
  /** Passwort für die Anmeldung (Secret) */
  APP_PASSWORD: string;
  /** Zufälliger Schlüssel zum Signieren der Sitzungs-Cookies (Secret) */
  SESSION_SECRET: string;
  /** Gemeinsames Geheimnis zwischen Worker und Recherche-Engine (Secret) */
  ENGINE_TOKEN: string;
  /** VAPID-Schlüssel für Web Push (Secrets) */
  VAPID_PUBLIC_KEY: string;
  VAPID_PRIVATE_KEY: string;
  VAPID_SUBJECT?: string;
  /** GitHub-Token (fine-grained, nur Actions: Read & Write auf dieses Repository) zum Starten der Recherche */
  GITHUB_DISPATCH_TOKEN: string;
  /** "besitzer/repository" */
  GITHUB_REPO: string;
  /** Öffentliche Adresse der App (vom Deployment gesetzt) */
  APP_URL?: string;
  GITHUB_WORKFLOW?: string;
  GITHUB_REF?: string;
  /** Suchschlüssel (optional). Werden im Mac-Modus genutzt, damit die Schlüssel nicht auf dem Mac liegen müssen. */
  TAVILY_API_KEY?: string;
  EXA_API_KEY?: string;
  /** SerpApi (Google Shopping), kostenloses Kontingent 250 Abfragen/Monat */
  SERPAPI_API_KEY?: string;
}
