import type { Env } from './env';
import type { Condition, ProductRecord, VariantRecord } from '../shared/types';
import { DEFAULT_ALLOWED_CONDITIONS } from '../shared/types';
import { parseJsonCol, nowIso } from './util';

export interface Settings {
  check_time: string;
  timezone: string;
  currency: string;
  country: string;
  postal_code: string | null;
  default_allowed_conditions: Condition[];
  notifications_enabled: boolean;
  search_budget_pct: number;
  max_new_candidates: number;
  theme: 'auto' | 'hell' | 'dunkel';
  /** 'cloud': tägliche Prüfung zur festen Uhrzeit über GitHub; 'mac': einmal täglich, sobald der Mac benutzt wird */
  run_mode: 'cloud' | 'mac';
}

export const DEFAULT_SETTINGS: Settings = {
  check_time: '08:00',
  timezone: 'Europe/Berlin',
  currency: 'EUR',
  country: 'DE',
  postal_code: null,
  default_allowed_conditions: DEFAULT_ALLOWED_CONDITIONS,
  notifications_enabled: true,
  search_budget_pct: 90,
  max_new_candidates: 6,
  theme: 'auto',
  run_mode: 'cloud',
};

export async function getSettings(env: Env): Promise<Settings> {
  const rows = await env.DB.prepare('SELECT key, value FROM settings').all<{ key: string; value: string }>();
  const s: Record<string, unknown> = { ...DEFAULT_SETTINGS };
  for (const r of rows.results ?? []) {
    if (r.key in DEFAULT_SETTINGS) s[r.key] = parseJsonCol(r.value, (DEFAULT_SETTINGS as unknown as Record<string, unknown>)[r.key]);
  }
  return s as unknown as Settings;
}

export async function saveSettings(env: Env, patch: Partial<Settings>): Promise<void> {
  const stmts = Object.entries(patch).filter(([k]) => k in DEFAULT_SETTINGS).map(([k, v]) =>
    env.DB.prepare('INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value').bind(k, JSON.stringify(v)));
  if (stmts.length) await env.DB.batch(stmts);
}

export function rowToProduct(r: Record<string, unknown>): ProductRecord {
  return {
    id: r.id as string, status: r.status as ProductRecord['status'], official_url: r.official_url as string, name: r.name as string,
    brand: (r.brand as string) ?? null, model: (r.model as string) ?? null, description: (r.description as string) ?? null,
    mpn: (r.mpn as string) ?? null, sku: (r.sku as string) ?? null, gtin: (r.gtin as string) ?? null, category: r.category as string,
    image_url: (r.image_url as string) ?? null, official_price_cents: (r.official_price_cents as number) ?? null,
    official_regular_price_cents: (r.official_regular_price_cents as number) ?? null, official_currency: (r.official_currency as string) ?? null,
    alt_names: parseJsonCol(r.alt_names, []), extra_links: parseJsonCol(r.extra_links, []), notes: (r.notes as string) ?? null,
    allowed_conditions: parseJsonCol(r.allowed_conditions, DEFAULT_ALLOWED_CONDITIONS), notify: !!r.notify,
    current_variant_id: (r.current_variant_id as string) ?? null, created_at: r.created_at as string, updated_at: r.updated_at as string,
    archived_at: (r.archived_at as string) ?? null, is_test: !!r.is_test,
  };
}

export function rowToVariant(r: Record<string, unknown>): VariantRecord {
  return {
    id: r.id as string, product_id: r.product_id as string, size: (r.size as string) ?? null, size_system: (r.size_system as string) ?? null,
    color: (r.color as string) ?? null, color_code: (r.color_code as string) ?? null, material: (r.material as string) ?? null,
    fit: (r.fit as string) ?? null, gtin: (r.gtin as string) ?? null, mpn: (r.mpn as string) ?? null,
    attributes: parseJsonCol(r.attributes, {}), label: r.label as string, created_at: r.created_at as string, retired_at: (r.retired_at as string) ?? null,
  };
}

export async function logEvent(env: Env, level: 'info' | 'warnung' | 'fehler', source: string, message: string, details?: unknown): Promise<void> {
  try {
    await env.DB.prepare('INSERT INTO event_log (at, level, source, message, details) VALUES (?, ?, ?, ?, ?)')
      .bind(nowIso(), level, source, message.slice(0, 500), details === undefined ? null : JSON.stringify(details).slice(0, 4000)).run();
  } catch { /* Protokoll darf nie den Hauptablauf stören */ }
}
