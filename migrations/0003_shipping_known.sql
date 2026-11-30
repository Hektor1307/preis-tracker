-- 0 = Versandkosten waren auf der Shop-Seite nicht angegeben; der Preis gilt dann „zzgl. Versand“.
ALTER TABLE daily_prices ADD COLUMN shipping_known INTEGER NOT NULL DEFAULT 1;
