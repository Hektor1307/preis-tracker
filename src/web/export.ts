// Export (CSV, XLSX, JSON) und Import der Datensicherung. Läuft vollständig im Browser.
import { api } from './api';
import { computeScale, heatCell } from '../shared/heatmap';
import { bestOfDay } from '../shared/lows';
import { CONDITION_LABELS, type Condition } from '../shared/types';

export interface Backup { format: 'preis-tracker-backup'; version: number; exported_at: string; tables: Record<string, Record<string, unknown>[]> }

export async function fetchBackup(onProgress?: (t: string) => void): Promise<Backup> {
  const meta = await api<{ tables: string[]; version: number }>('/api/backup');
  const tables: Record<string, Record<string, unknown>[]> = {};
  for (const t of meta.tables) {
    onProgress?.(t);
    tables[t] = [];
    for (let offset = 0; ; offset += 1000) {
      const r = await api<{ rows: Record<string, unknown>[]; done: boolean }>(`/api/backup?table=${encodeURIComponent(t)}&offset=${offset}`);
      tables[t].push(...r.rows);
      if (r.done) break;
    }
  }
  return { format: 'preis-tracker-backup', version: meta.version, exported_at: new Date().toISOString(), tables };
}

export async function importBackup(b: Backup, onProgress?: (t: string) => void): Promise<void> {
  if (b?.format !== 'preis-tracker-backup' || typeof b.tables !== 'object') throw new Error('Die Datei ist keine gültige Preis-Tracker-Datensicherung.');
  await api('/api/backup', { method: 'POST', body: { action: 'begin', confirm: 'ERSETZEN' } });
  // Reihenfolge wegen Fremdschlüsseln
  const order = ['settings', 'merchants', 'products', 'variants', 'known_offers', 'daily_prices', 'latest_prices', 'notifications', 'fx_rates', 'api_usage', 'runs'];
  for (const t of order) {
    const rows = b.tables[t] ?? [];
    onProgress?.(t);
    for (let i = 0; i < rows.length; i += 500) await api('/api/backup', { method: 'POST', body: { action: 'rows', table: t, rows: rows.slice(i, i + 500) } });
  }
  await api('/api/backup', { method: 'POST', body: { action: 'finish' } });
}

export function download(name: string, data: BlobPart, type: string) {
  const url = URL.createObjectURL(new Blob([data], { type }));
  const a = document.createElement('a');
  a.href = url; a.download = name; document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
}

const cents = (c: unknown) => (typeof c === 'number' ? (c / 100).toFixed(2).replace('.', ',') : '');
const condLabel = (c: unknown) => CONDITION_LABELS[c as Condition] ?? String(c ?? '');
const fmtTime = (iso: unknown) => (typeof iso === 'string' ? new Intl.DateTimeFormat('de-DE', { dateStyle: 'medium', timeStyle: 'short', timeZone: 'Europe/Berlin' }).format(new Date(iso)) : '');

interface HistRow { product: string; variant: string; r: Record<string, unknown> }

function historyRows(b: Backup): HistRow[] {
  const products = new Map((b.tables.products ?? []).map((p) => [p.id as string, p]));
  const variants = new Map((b.tables.variants ?? []).map((v) => [v.id as string, v]));
  return (b.tables.daily_prices ?? [])
    .filter((r) => !r.is_test)
    .map((r) => ({ product: String(products.get(r.product_id as string)?.name ?? r.product_id), variant: String(variants.get(r.variant_id as string)?.label ?? ''), r }))
    .sort((a, b2) => a.product.localeCompare(b2.product, 'de') || String(a.r.day).localeCompare(String(b2.r.day)) || String(a.r.series).localeCompare(String(b2.r.series)));
}

const HIST_HEAD = ['Produkt', 'Variante', 'Datum', 'Preisreihe', 'Händler', 'Domain', 'Zustand', 'Artikelpreis (EUR)', 'Versand (EUR)', 'Steuern (EUR)', 'Zoll (EUR)', 'Gebühren (EUR)', 'Gesamtpreis (EUR)', 'Originalwährung', 'Originalbetrag', 'Wechselkurs', 'Kursdatum', 'Prüfzeitpunkt', 'Angebotslink'];

function histCells(h: HistRow): (string | number)[] {
  const r = h.r;
  return [h.product, h.variant, String(r.day), r.series === 'offiziell' ? 'Offiziell' : 'Günstigster Händler', String(r.merchant_name), String(r.merchant_domain), condLabel(r.condition),
    cents(r.item_cents), cents(r.shipping_cents), cents(r.tax_cents), cents(r.duty_cents), cents(r.fees_cents), cents(r.total_cents),
    String(r.original_currency), String(r.original_total_minor), String(r.fx_rate ?? ''), String(r.fx_date ?? ''), fmtTime(r.observed_at), String(r.offer_url)];
}

/** CSV mit Semikolon und Dezimalkomma (öffnet korrekt in Excel/Numbers mit deutscher Einstellung). */
export function toCsv(b: Backup): string {
  const esc = (v: string | number) => { const s = String(v); return /[;"\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; };
  const lines = [HIST_HEAD.map(esc).join(';'), ...historyRows(b).map((h) => histCells(h).map(esc).join(';'))];
  return '﻿' + lines.join('\r\n');
}

const argb = (css: string) => { const m = /rgb\((\d+),\s*(\d+),\s*(\d+)\)/.exec(css); return m ? `FF${[m[1], m[2], m[3]].map((x) => Number(x).toString(16).padStart(2, '0')).join('').toUpperCase()}` : 'FFE5E7EB'; };

export async function toXlsx(b: Backup): Promise<ArrayBuffer> {
  const ExcelJS = (await import('exceljs')).default;
  const wb = new ExcelJS.Workbook();
  wb.creator = 'Preis-Tracker'; wb.created = new Date();
  const hist = historyRows(b);

  // Blatt 1: Heatmap (günstigster Gesamtpreis je Tag, aktuelle Variante)
  const ws = wb.addWorksheet('Heatmap', { views: [{ state: 'frozen', xSplit: 1, ySplit: 1 }] });
  const products = (b.tables.products ?? []).filter((p) => !p.is_test);
  const days = [...new Set(hist.map((h) => String(h.r.day)))].sort();
  ws.addRow(['Produkt', ...days.map((d) => d.split('-').reverse().join('.'))]).font = { bold: true };
  ws.getColumn(1).width = 40;
  for (let i = 2; i <= days.length + 1; i++) ws.getColumn(i).width = 11;
  for (const p of products) {
    const byDay = new Map<string, { o: number | null; a: number | null; ou?: string; au?: string }>();
    for (const r of (b.tables.daily_prices ?? []).filter((x) => x.product_id === p.id && x.variant_id === p.current_variant_id && !x.is_test)) {
      const d = byDay.get(r.day as string) ?? { o: null, a: null };
      if (r.series === 'offiziell') { d.o = r.total_cents as number; d.ou = r.offer_url as string; } else { d.a = r.total_cents as number; d.au = r.offer_url as string; }
      byDay.set(r.day as string, d);
    }
    const best = (d: { o: number | null; a: number | null }) => bestOfDay({ offiziell: d.o, alternativ: d.a }).value;
    const scale = computeScale([...byDay.values()].map(best));
    const row = ws.addRow([String(p.name)]);
    days.forEach((day, i) => {
      const cell = row.getCell(i + 2);
      const d = byDay.get(day);
      const v = d ? best(d) : null;
      if (v === null || !d) { cell.value = '–'; cell.fill = { type: 'pattern', pattern: 'lightGray', fgColor: { argb: 'FFD1D5DB' } }; cell.alignment = { horizontal: 'center' }; return; }
      const link = v === d.a ? d.au : d.ou;
      const hc = heatCell(v, scale);
      cell.value = link ? { text: (v / 100).toFixed(2).replace('.', ','), hyperlink: link } : v / 100;
      cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: argb(hc.color) } };
      cell.font = { color: { argb: hc.textColor === '#ffffff' ? 'FFFFFFFF' : 'FF0F172A' } };
      cell.alignment = { horizontal: 'right' };
      cell.note = `${hc.label}`;
    });
  }
  ws.addRow([]);
  ws.addRow(['Farben je Produkt: Dunkelgrün = Tiefstpreis, Rot = Höchstpreis, Grau = kein bestätigter Preis. Zellen sind mit dem jeweiligen Angebot verlinkt.']).font = { italic: true, color: { argb: 'FF6B7280' } };

  // Blatt 2: vollständige Preishistorie
  const wh = wb.addWorksheet('Preishistorie', { views: [{ state: 'frozen', ySplit: 1 }] });
  wh.addRow(HIST_HEAD).font = { bold: true };
  for (const h of hist) {
    const c = histCells(h);
    const row = wh.addRow([...c.slice(0, 7), ...[h.r.item_cents, h.r.shipping_cents, h.r.tax_cents, h.r.duty_cents, h.r.fees_cents, h.r.total_cents].map((x) => (x as number) / 100), ...c.slice(13, 18), { text: 'Angebot öffnen', hyperlink: String(h.r.offer_url) }]);
    for (let i = 8; i <= 13; i++) row.getCell(i).numFmt = '#,##0.00 €';
  }
  HIST_HEAD.forEach((_, i) => { wh.getColumn(i + 1).width = i < 2 ? 30 : 14; });

  // Blatt 3: Produkte
  const wp = wb.addWorksheet('Produkte');
  wp.addRow(['Name', 'Marke', 'Modell', 'GTIN', 'Herstellernummer', 'Kategorie', 'Status', 'Offizielle Seite']).font = { bold: true };
  for (const p of products) wp.addRow([p.name, p.brand, p.model, p.gtin, p.mpn, p.category, p.status === 'active' ? 'Aktiv' : p.status === 'paused' ? 'Pausiert' : 'Archiviert', { text: String(p.official_url), hyperlink: String(p.official_url) }].map((x) => x ?? ''));
  wp.columns.forEach((c) => { c.width = 22; });

  return (await wb.xlsx.writeBuffer()) as ArrayBuffer;
}
