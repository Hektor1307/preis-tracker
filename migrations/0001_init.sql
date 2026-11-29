-- Preis-Tracker: Datenbankschema (Cloudflare D1 / SQLite)
-- Alle Geldbeträge als ganzzahlige Cent-Werte (INTEGER), um Rundungsfehler zu vermeiden.
-- Zeitstempel als ISO-8601 in UTC, Kalendertage (day) als YYYY-MM-DD in Europe/Berlin.

CREATE TABLE settings (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL
);

CREATE TABLE products (
  id TEXT PRIMARY KEY,
  status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active','paused','archived')),
  official_url TEXT NOT NULL,
  name TEXT NOT NULL,
  brand TEXT,
  model TEXT,
  description TEXT,
  mpn TEXT,
  sku TEXT,
  gtin TEXT,
  category TEXT NOT NULL DEFAULT 'sonstiges',
  image_url TEXT,
  official_price_cents INTEGER,
  official_regular_price_cents INTEGER,
  official_currency TEXT,
  alt_names TEXT NOT NULL DEFAULT '[]',          -- JSON-Array alternativer Produktbezeichnungen
  extra_links TEXT NOT NULL DEFAULT '[]',        -- JSON-Array zusätzlicher Händlerlinks
  notes TEXT,
  allowed_conditions TEXT NOT NULL DEFAULT '["neu","neu_reduziert","outlet","bware"]',
  notify INTEGER NOT NULL DEFAULT 1,
  current_variant_id TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  archived_at TEXT,
  is_test INTEGER NOT NULL DEFAULT 0
);

-- Jede preisrelevante Variante (Größe/Farbe/...) hat eine eigene Historie.
CREATE TABLE variants (
  id TEXT PRIMARY KEY,
  product_id TEXT NOT NULL REFERENCES products(id) ON DELETE CASCADE,
  size TEXT,
  size_system TEXT,
  color TEXT,
  color_code TEXT,
  material TEXT,
  fit TEXT,
  gtin TEXT,
  mpn TEXT,
  attributes TEXT NOT NULL DEFAULT '{}',       -- JSON weitere Merkmale
  label TEXT NOT NULL,
  created_at TEXT NOT NULL,
  retired_at TEXT
);
CREATE INDEX idx_variants_product ON variants(product_id);

-- Händler (pro Domain) inkl. Seriositätsbewertung
CREATE TABLE merchants (
  domain TEXT PRIMARY KEY,
  name TEXT,
  country TEXT,
  trust_level TEXT NOT NULL DEFAULT 'unbekannt'
     CHECK (trust_level IN ('vertrauenswuerdig','wahrscheinlich','nicht_pruefbar','verdaechtig','unbekannt')),
  trust_score INTEGER,
  trust_reasons TEXT NOT NULL DEFAULT '[]',     -- JSON-Array von {points, text}
  signals TEXT,                                 -- JSON der automatisch erhobenen Merkmale
  manual_override TEXT CHECK (manual_override IN ('vertrauenswuerdig','wahrscheinlich','nicht_pruefbar','verdaechtig')),
  list_status TEXT NOT NULL DEFAULT 'none' CHECK (list_status IN ('none','allow','block')),
  ships_to_de TEXT NOT NULL DEFAULT 'unbekannt' CHECK (ships_to_de IN ('ja','nein','unbekannt')),
  duties_included INTEGER NOT NULL DEFAULT 0,  -- Händler liefert verzollt (DDP)
  shipping_rule TEXT,                           -- JSON {flat_cents, free_from_cents} (manuell)
  checked_at TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

-- Bekannte Angebots-URLs pro Produkt (werden täglich erneut geprüft)
CREATE TABLE known_offers (
  id TEXT PRIMARY KEY,
  product_id TEXT NOT NULL REFERENCES products(id) ON DELETE CASCADE,
  url TEXT NOT NULL,
  domain TEXT NOT NULL,
  source TEXT NOT NULL,               -- 'manuell','suche:tavily', ...
  last_status TEXT,
  last_match_score INTEGER,
  last_seen_at TEXT,
  fail_count INTEGER NOT NULL DEFAULT 0,
  disabled INTEGER NOT NULL DEFAULT 0,
  confirmed_by_user INTEGER NOT NULL DEFAULT 0, -- Sie haben bestätigt: exakt dieses Produkt
  created_at TEXT NOT NULL,
  UNIQUE(product_id, url)
);

-- Prüfläufe
CREATE TABLE runs (
  id TEXT PRIMARY KEY,
  run_day TEXT NOT NULL,                       -- Kalendertag Europe/Berlin
  trigger TEXT NOT NULL,                       -- 'zeitplan','nachholen','manuell','manuell_produkt'
  scope_product_id TEXT,
  status TEXT NOT NULL CHECK (status IN ('angefordert','laeuft','erfolgreich','teilweise','fehlgeschlagen','abgebrochen')),
  requested_at TEXT NOT NULL,
  started_at TEXT,
  finished_at TEXT,
  products_total INTEGER NOT NULL DEFAULT 0,
  products_ok INTEGER NOT NULL DEFAULT 0,
  products_failed INTEGER NOT NULL DEFAULT 0,
  sources TEXT NOT NULL DEFAULT '{}',          -- JSON: Quelle -> {aufrufe, fehler, status}
  error TEXT,
  github_run_url TEXT,
  heartbeat_at TEXT
);
CREATE INDEX idx_runs_day ON runs(run_day);

-- Ergebnis einer Produktprüfung innerhalb eines Laufs (inkl. aller gefundenen Angebote zur Anzeige)
CREATE TABLE checks (
  id TEXT PRIMARY KEY,
  run_id TEXT NOT NULL REFERENCES runs(id) ON DELETE CASCADE,
  product_id TEXT NOT NULL REFERENCES products(id) ON DELETE CASCADE,
  variant_id TEXT NOT NULL,
  checked_at TEXT NOT NULL,
  official_status TEXT NOT NULL,
  alternative_status TEXT NOT NULL,
  search_complete INTEGER NOT NULL DEFAULT 0,
  sources TEXT NOT NULL DEFAULT '[]',          -- JSON: durchsuchte Quellen und Status
  offers TEXT NOT NULL DEFAULT '[]',           -- JSON: alle bewerteten Angebote (nicht dauerhaft nötig)
  messages TEXT NOT NULL DEFAULT '[]',
  UNIQUE(run_id, product_id)
);
CREATE INDEX idx_checks_product ON checks(product_id, checked_at);

-- Dauerhaft gespeicherte Tagespreise: pro Produkt, Variante, Tag und Preisreihe genau ein Eintrag.
CREATE TABLE daily_prices (
  product_id TEXT NOT NULL REFERENCES products(id) ON DELETE CASCADE,
  variant_id TEXT NOT NULL,
  day TEXT NOT NULL,
  series TEXT NOT NULL CHECK (series IN ('offiziell','alternativ')),
  observed_at TEXT NOT NULL,
  merchant_name TEXT NOT NULL,
  merchant_domain TEXT NOT NULL,
  offer_url TEXT NOT NULL,
  condition TEXT NOT NULL,
  condition_note TEXT,
  availability TEXT NOT NULL,
  item_cents INTEGER NOT NULL,
  shipping_cents INTEGER NOT NULL,
  tax_cents INTEGER NOT NULL DEFAULT 0,        -- zusätzlich anfallende Steuer (nicht bereits im Preis enthalten)
  duty_cents INTEGER NOT NULL DEFAULT 0,
  fees_cents INTEGER NOT NULL DEFAULT 0,
  total_cents INTEGER NOT NULL CHECK (total_cents > 0),
  original_currency TEXT NOT NULL,
  original_total_minor INTEGER NOT NULL,
  fx_rate TEXT,                                -- als Text, um Genauigkeit zu erhalten
  fx_date TEXT,
  fx_source TEXT,
  verification TEXT NOT NULL,                  -- 'bestaetigt'
  match_info TEXT NOT NULL,                    -- JSON Identifikationsbewertung
  trust_info TEXT NOT NULL,                    -- JSON Händlerbewertung
  run_id TEXT,
  is_test INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (product_id, variant_id, day, series)
);
CREATE INDEX idx_daily_product ON daily_prices(product_id, variant_id, day);

-- Zuletzt festgestellte Preise (unabhängig vom Tagesbestpreis)
CREATE TABLE latest_prices (
  product_id TEXT NOT NULL REFERENCES products(id) ON DELETE CASCADE,
  variant_id TEXT NOT NULL,
  series TEXT NOT NULL,
  observed_at TEXT NOT NULL,
  data TEXT NOT NULL,
  PRIMARY KEY (product_id, variant_id, series)
);

CREATE TABLE push_subscriptions (
  id TEXT PRIMARY KEY,
  endpoint TEXT NOT NULL UNIQUE,
  p256dh TEXT NOT NULL,
  auth TEXT NOT NULL,
  device_name TEXT NOT NULL,
  user_agent TEXT,
  created_at TEXT NOT NULL,
  last_success_at TEXT,
  last_error TEXT,
  fail_count INTEGER NOT NULL DEFAULT 0
);

-- Benachrichtigungen; UNIQUE verhindert Doppelversand bei Wiederholungen
CREATE TABLE notifications (
  id TEXT PRIMARY KEY,
  kind TEXT NOT NULL,                          -- 'tiefstpreis','test','system'
  product_id TEXT,
  variant_id TEXT,
  dedupe_key TEXT NOT NULL UNIQUE,
  title TEXT NOT NULL,
  body TEXT NOT NULL,
  url TEXT,
  data TEXT NOT NULL DEFAULT '{}',
  created_at TEXT NOT NULL,
  delivered INTEGER NOT NULL DEFAULT 0,
  delivery_log TEXT NOT NULL DEFAULT '[]',
  read_at TEXT
);
CREATE INDEX idx_notifications_created ON notifications(created_at);

CREATE TABLE fx_rates (
  day TEXT NOT NULL,
  currency TEXT NOT NULL,
  rate TEXT NOT NULL,                          -- 1 EUR = rate * Währung
  source TEXT NOT NULL,
  PRIMARY KEY (day, currency)
);

CREATE TABLE api_usage (
  month TEXT NOT NULL,                         -- YYYY-MM
  provider TEXT NOT NULL,
  calls INTEGER NOT NULL DEFAULT 0,
  errors INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (month, provider)
);

CREATE TABLE event_log (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  at TEXT NOT NULL,
  level TEXT NOT NULL,
  source TEXT NOT NULL,
  message TEXT NOT NULL,
  details TEXT
);
CREATE INDEX idx_event_log_at ON event_log(at);

CREATE TABLE login_attempts (
  ip TEXT NOT NULL,
  at TEXT NOT NULL
);
CREATE INDEX idx_login_attempts ON login_attempts(ip, at);
