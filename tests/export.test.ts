import { describe, expect, it } from 'vitest';
import ExcelJS from 'exceljs';
import { toCsv, toXlsx, type Backup } from '../src/web/export';

// Künstliche Testdaten (keine echten Preise)
const row = (day: string, series: string, total: number, url: string) => ({ product_id: 'p1', variant_id: 'v1', day, series, observed_at: `${day}T07:10:00Z`, merchant_name: series === 'offiziell' ? 'Testmarke' : 'Händler; mit "Zeichen"', merchant_domain: 'shop.example', offer_url: url, condition: 'neu', availability: 'lieferbar', item_cents: total - 495, shipping_cents: 495, tax_cents: 0, duty_cents: 0, fees_cents: 0, total_cents: total, original_currency: 'EUR', original_total_minor: total, is_test: 0 });
const backup: Backup = {
  format: 'preis-tracker-backup', version: 1, exported_at: '2026-11-29T10:00:00Z',
  tables: {
    products: [{ id: 'p1', name: 'TESTMARKE Gürtel', current_variant_id: 'v1', status: 'active', official_url: 'https://testmarke.example/de-de/guertel', is_test: 0 }],
    variants: [{ id: 'v1', label: '90 cm, Schwarz' }],
    daily_prices: [row('2026-11-27', 'offiziell', 12900, 'https://testmarke.example/a'), row('2026-11-28', 'alternativ', 9900, 'https://shop.example/b'), row('2026-11-28', 'offiziell', 12900, 'https://testmarke.example/a'), { ...row('2026-11-29', 'offiziell', 100, 'https://x.example'), is_test: 1 }],
  },
};

describe('Export', () => {
  it('CSV: Semikolon, Dezimalkomma, Maskierung, Testdaten ausgeschlossen', () => {
    const csv = toCsv(backup);
    const lines = csv.replace('﻿', '').split('\r\n');
    expect(lines).toHaveLength(4);
    expect(lines[1]).toContain('129,00');
    expect(csv).toContain('"Händler; mit ""Zeichen"""');
    expect(csv).not.toContain('2026-11-29');
  });
  it('XLSX: Heatmap mit Farben und Links, Historie mit Euro-Werten', async () => {
    const buf = await toXlsx(backup);
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(buf);
    const hm = wb.getWorksheet('Heatmap')!;
    expect(hm.getRow(1).getCell(2).value).toBe('27.11.2026');
    const low = hm.getRow(2).getCell(3);
    expect((low.value as any).hyperlink).toBe('https://shop.example/b');
    expect((low.fill as any).fgColor.argb).toBe('FF15803D'); // dunkelgrün = Tiefstpreis
    const high = hm.getRow(2).getCell(2);
    expect((high.fill as any).fgColor.argb).toBe('FFDC2626'); // rot = Höchstpreis
    const hist = wb.getWorksheet('Preishistorie')!;
    expect(hist.rowCount).toBe(4);
    expect(hist.getRow(2).getCell(13).value).toBe(129);
  });
});
