import { useEffect, useState } from 'preact/hooks';
import { api } from '../api';
import { navigate } from '../router';
import { invalidateOverview } from '../data';
import { ErrorBox, Loading, Thumb } from '../components/ui';
import { euro } from '../format';
import { CATEGORIES, CONDITION_LABELS, DEFAULT_ALLOWED_CONDITIONS, type Condition } from '../../shared/types';
import { parseAmountToMinor } from '../../shared/money';

interface FormState {
  official_url: string; name: string; brand: string; model: string; description: string; mpn: string; sku: string; gtin: string;
  category: string; image_url: string; official_price: string; official_regular_price: string;
  alt_names: string; extra_links: string; notes: string; allowed_conditions: Condition[]; notify: boolean;
  size: string; size_system: string; color: string; color_code: string; material: string; fit: string; v_gtin: string; v_mpn: string; attributes: string;
}
const EMPTY: FormState = {
  official_url: '', name: '', brand: '', model: '', description: '', mpn: '', sku: '', gtin: '', category: 'sonstiges', image_url: '', official_price: '', official_regular_price: '',
  alt_names: '', extra_links: '', notes: '', allowed_conditions: DEFAULT_ALLOWED_CONDITIONS, notify: true,
  size: '', size_system: '', color: '', color_code: '', material: '', fit: '', v_gtin: '', v_mpn: '', attributes: '',
};
const centsToInput = (c: number | null | undefined) => (c ? (c / 100).toFixed(2).replace('.', ',') : '');

function guessCategory(hint: string | null, name: string): string {
  const t = `${hint ?? ''} ${name}`.toLowerCase();
  if (/schuh|sneaker|stiefel|boot|loafer|sandal|pump/.test(t)) return 'schuhe';
  if (/gürtel|tasche|bag|wallet|geldbörse|uhr|watch|schal|sonnenbrille|cap|mütze|schmuck/.test(t)) return 'accessoires';
  if (/hemd|shirt|hose|jeans|jacke|mantel|pullover|kleid|anzug|sakko|hoodie|strick/.test(t)) return 'kleidung';
  if (/kopfhörer|iphone|laptop|notebook|kamera|tv|fernseher|monitor|tablet|lautsprecher|smartphone|konsole|elektron/.test(t)) return 'elektronik';
  if (/garten|rasen|grill|pflanz|schlauch|mäher/.test(t)) return 'garten';
  if (/küche|kaffee|staubsauger|haushalt|topf|pfanne|möbel|lampe/.test(t)) return 'haushalt';
  return 'sonstiges';
}

export function ProductForm({ id }: { id?: string }) {
  const [f, setF] = useState<FormState>(EMPTY);
  const [step, setStep] = useState<'url' | 'form'>(id ? 'form' : 'url');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const [info, setInfo] = useState<string | null>(null);
  const [analysis, setAnalysis] = useState<any>(null);
  const [loaded, setLoaded] = useState(!id);
  const [variantWarn, setVariantWarn] = useState(false);
  const [origVariant, setOrigVariant] = useState<string>('');

  useEffect(() => {
    if (!id) return;
    api(`/api/products/${id}`).then((d) => {
      const p = d.product; const v = d.variants.find((x: any) => x.id === p.current_variant_id) ?? {};
      const next: FormState = {
        official_url: p.official_url, name: p.name, brand: p.brand ?? '', model: p.model ?? '', description: p.description ?? '', mpn: p.mpn ?? '', sku: p.sku ?? '', gtin: p.gtin ?? '',
        category: p.category, image_url: p.image_url ?? '', official_price: centsToInput(p.official_price_cents), official_regular_price: centsToInput(p.official_regular_price_cents),
        alt_names: p.alt_names.join('\n'), extra_links: p.extra_links.join('\n'), notes: p.notes ?? '', allowed_conditions: p.allowed_conditions, notify: p.notify,
        size: v.size ?? '', size_system: v.size_system ?? '', color: v.color ?? '', color_code: v.color_code ?? '', material: v.material ?? '', fit: v.fit ?? '', v_gtin: v.gtin ?? '', v_mpn: v.mpn ?? '',
        attributes: Object.entries(v.attributes ?? {}).map(([k, val]) => `${k}: ${val}`).join('\n'),
      };
      setF(next); setOrigVariant(variantKey(next)); setLoaded(true);
    }).catch(setError);
  }, [id]);

  const variantKey = (s: FormState) => [s.size, s.size_system, s.color, s.color_code, s.material, s.fit, s.v_gtin, s.v_mpn, s.attributes].join('|');
  useEffect(() => { if (id && loaded) setVariantWarn(variantKey(f) !== origVariant); }, [f, loaded]);

  const set = (k: keyof FormState) => (e: Event) => setF({ ...f, [k]: (e.target as HTMLInputElement).type === 'checkbox' ? (e.target as HTMLInputElement).checked : (e.target as HTMLInputElement).value });

  async function analyze() {
    setBusy(true); setError(null); setInfo(null);
    try {
      const a = await api('/api/products/analyze', { method: 'POST', body: { url: f.official_url } });
      setAnalysis(a);
      const p = a.product;
      setF({
        ...f, official_url: a.url, name: p.name ?? '', brand: p.brand ?? '', model: p.model ?? '', description: p.description ?? '', mpn: p.mpn ?? '', sku: p.sku ?? '', gtin: p.gtin ?? '',
        image_url: p.image_url ?? '', official_price: centsToInput(p.price_cents), official_regular_price: centsToInput(p.regular_price_cents),
        color: p.color ?? '', size: p.size ?? '', material: p.material ?? '', category: guessCategory(p.category_hint, p.name ?? ''),
      });
      setInfo(a.found ? `Produktdaten aus ${a.source === 'json-ld' ? 'strukturierten Produktdaten (JSON-LD)' : a.source === 'microdata' ? 'Microdata' : 'Open-Graph-Angaben'} übernommen. Bitte prüfen und bei Bedarf korrigieren.` : 'Auf der Seite wurden keine strukturierten Produktdaten gefunden. Bitte die Angaben manuell eintragen.');
      setStep('form');
    } catch (e) {
      setError(e); setStep('form');
    } finally { setBusy(false); }
  }

  function pickVariant(v: any) {
    setF({ ...f, size: v.size ?? f.size, color: v.color ?? f.color, v_gtin: v.gtin ?? '', v_mpn: v.mpn ?? v.sku ?? '', material: v.material ?? f.material });
  }

  async function save(e: Event) {
    e.preventDefault(); setBusy(true); setError(null);
    const attrs: Record<string, string> = {};
    for (const line of f.attributes.split('\n')) { const i = line.indexOf(':'); if (i > 0) attrs[line.slice(0, i).trim()] = line.slice(i + 1).trim(); }
    const body = {
      official_url: f.official_url.trim(), name: f.name, brand: f.brand, model: f.model, description: f.description, mpn: f.mpn, sku: f.sku, gtin: f.gtin, category: f.category,
      image_url: f.image_url, official_price_cents: f.official_price ? parseAmountToMinor(f.official_price) : null, official_regular_price_cents: f.official_regular_price ? parseAmountToMinor(f.official_regular_price) : null,
      official_currency: 'EUR', alt_names: f.alt_names.split('\n').map((s) => s.trim()).filter(Boolean), extra_links: f.extra_links.split(/\s+/).map((s) => s.trim()).filter(Boolean),
      notes: f.notes, allowed_conditions: f.allowed_conditions, notify: f.notify,
      variant: { size: f.size, size_system: f.size_system, color: f.color, color_code: f.color_code, material: f.material, fit: f.fit, gtin: f.v_gtin, mpn: f.v_mpn, attributes: attrs },
    };
    try {
      if (id) { await api(`/api/products/${id}`, { method: 'PUT', body }); invalidateOverview(); navigate(`/produkt/${id}`); }
      else { const r = await api('/api/products', { method: 'POST', body }); invalidateOverview(); navigate(`/produkt/${r.id}?neu=1`); }
    } catch (er) { setError(er); } finally { setBusy(false); }
  }

  if (!loaded) return error ? <ErrorBox error={error} /> : <Loading />;
  return (
    <div style="max-width:900px">
      <div class="page-head"><h1>{id ? 'Produkt bearbeiten' : 'Produkt hinzufügen'}</h1></div>
      {step === 'url' && (
        <div class="card">
          <h2>1. Link zur offiziellen Produktseite</h2>
          <p class="muted small">Fügen Sie den Link zur Produktseite des Herstellers oder der Marke ein. Die Produktdaten werden automatisch ausgelesen – Sie können danach alles prüfen und korrigieren.</p>
          <form onSubmit={(e) => { e.preventDefault(); analyze(); }} class="row">
            <input type="url" required placeholder="https://www.marke.de/produkt/..." value={f.official_url} onInput={set('official_url')} style="flex:1;min-width:240px" aria-label="Produktlink" />
            <button class="primary" disabled={busy || !f.official_url}>{busy ? <><span class="spinner" /> Analysiere …</> : 'Link analysieren'}</button>
          </form>
          <div class="hint" style="margin-top:8px">Oder <a href="#" onClick={(e) => { e.preventDefault(); setStep('form'); }}>Daten manuell eingeben</a>.</div>
        </div>
      )}
      {step === 'form' && (
        <form onSubmit={save} class="stack">
          <ErrorBox error={error} />
          {info && <div class="alert good">{info}</div>}
          <div class="card">
            <h2>Produkt</h2>
            <div class="row" style="align-items:flex-start;gap:16px">
              <div style="width:120px"><Thumb src={f.image_url} alt="Produktbild" large /></div>
              <div style="flex:1;min-width:240px">
                <div class="field"><label>Offizieller Produktlink *</label><input type="url" required value={f.official_url} onInput={set('official_url')} /></div>
                <div class="fields">
                  <div class="field"><label>Produktname *</label><input required value={f.name} onInput={set('name')} /></div>
                  <div class="field"><label>Marke</label><input value={f.brand} onInput={set('brand')} /></div>
                  <div class="field"><label>Modellbezeichnung</label><input value={f.model} onInput={set('model')} /></div>
                  <div class="field"><label>Kategorie</label><select value={f.category} onChange={set('category')}>{Object.entries(CATEGORIES).map(([k, v]) => <option value={k}>{v}</option>)}</select></div>
                </div>
              </div>
            </div>
            <div class="fields">
              <div class="field"><label>Herstellerartikelnummer (MPN)</label><input value={f.mpn} onInput={set('mpn')} /></div>
              <div class="field"><label>SKU</label><input value={f.sku} onInput={set('sku')} /></div>
              <div class="field"><label>EAN / GTIN (Produkt)</label><input inputMode="numeric" value={f.gtin} onInput={set('gtin')} /></div>
              <div class="field"><label>Produktbild (Link)</label><input type="url" value={f.image_url} onInput={set('image_url')} /></div>
              <div class="field"><label>Offizieller Preis (€)</label><input inputMode="decimal" value={f.official_price} onInput={set('official_price')} /><div class="hint">Nur zur Orientierung – gespeichert werden ausschließlich täglich geprüfte Preise.</div></div>
              <div class="field"><label>UVP / regulärer Preis (€)</label><input inputMode="decimal" value={f.official_regular_price} onInput={set('official_regular_price')} /></div>
            </div>
            <div class="field"><label>Beschreibung</label><textarea value={f.description} onInput={set('description')} /></div>
            {analysis && <div class="tiny">Verfügbarkeit laut Seite: {analysis.product.availability === 'verfuegbar' ? 'verfügbar' : analysis.product.availability}{analysis.product.price_cents ? ` · Preis ${euro(analysis.product.price_cents)}` : analysis.product.price_minor ? ` · Preis in ${analysis.product.currency}` : ''}</div>}
          </div>

          <div class="card">
            <h2>Gewünschte Variante</h2>
            <p class="muted small">Größe, Farbe usw. bestimmen, welche Angebote als exakt passend gelten. Ändern Sie die Variante später, beginnt automatisch eine eigene Preishistorie – die bisherige bleibt erhalten und wird nicht vermischt.</p>
            {analysis?.variants?.length > 0 && (
              <div class="field"><label>Auf der Seite gefundene Varianten</label>
                <select onChange={(e) => { const v = analysis.variants[Number((e.target as HTMLSelectElement).value)]; if (v) pickVariant(v); }}>
                  <option value="">Variante auswählen …</option>
                  {analysis.variants.map((v: any, i: number) => <option value={i}>{[v.color, v.size && `Größe ${v.size}`, v.gtin && `EAN ${v.gtin}`].filter(Boolean).join(' · ') || v.name}{v.availability === 'ausverkauft' ? ' (ausverkauft)' : ''}</option>)}
                </select>
              </div>
            )}
            {variantWarn && <div class="alert warn">Sie ändern die Produktvariante. Ab dem Speichern wird eine neue, separate Preishistorie für diese Variante geführt.</div>}
            <div class="fields">
              <div class="field"><label>Größe</label><input value={f.size} onInput={set('size')} placeholder="z. B. 90, M, 42" /></div>
              <div class="field"><label>Größensystem</label><input value={f.size_system} onInput={set('size_system')} placeholder="z. B. EU, IT, US, cm" /></div>
              <div class="field"><label>Farbe</label><input value={f.color} onInput={set('color')} /></div>
              <div class="field"><label>Farbcode</label><input value={f.color_code} onInput={set('color_code')} /></div>
              <div class="field"><label>Material</label><input value={f.material} onInput={set('material')} /></div>
              <div class="field"><label>Passform</label><input value={f.fit} onInput={set('fit')} placeholder="z. B. Slim Fit" /></div>
              <div class="field"><label>EAN / GTIN der Variante</label><input inputMode="numeric" value={f.v_gtin} onInput={set('v_gtin')} /></div>
              <div class="field"><label>Artikelnummer der Variante</label><input value={f.v_mpn} onInput={set('v_mpn')} /></div>
            </div>
            <div class="field"><label>Weitere Merkmale (eine pro Zeile, „Merkmal: Wert“)</label><textarea value={f.attributes} onInput={set('attributes')} placeholder={'Speicher: 256 GB\nGeneration: 3'} /></div>
          </div>

          <div class="card">
            <h2>Suche und Vergleich</h2>
            <div class="field"><label>Alternative Produktbezeichnungen (eine pro Zeile)</label><textarea value={f.alt_names} onInput={set('alt_names')} placeholder="z. B. englischer Produktname" /></div>
            <div class="field"><label>Zusätzliche Händlerlinks (einer pro Zeile)</label><textarea value={f.extra_links} onInput={set('extra_links')} placeholder="https://haendler.de/produkt/..." /><div class="hint">Diese Links werden täglich mitgeprüft.</div></div>
            <div class="field"><label>Erlaubte Artikelzustände</label>
              <div class="row">{(Object.keys(CONDITION_LABELS) as Condition[]).filter((c) => !['unklar', 'defekt'].includes(c)).map((c) => (
                <label class="check"><input type="checkbox" checked={f.allowed_conditions.includes(c)} onChange={(e) => setF({ ...f, allowed_conditions: (e.target as HTMLInputElement).checked ? [...f.allowed_conditions, c] : f.allowed_conditions.filter((x) => x !== c) })} /> {CONDITION_LABELS[c]}</label>
              ))}</div>
              <div class="hint">Gebrauchte Artikel, Privatverkäufe und defekte Produkte sind standardmäßig ausgeschlossen.</div>
            </div>
            <label class="check"><input type="checkbox" checked={f.notify} onChange={set('notify')} /> Benachrichtigungen für dieses Produkt</label>
            <div class="field" style="margin-top:12px"><label>Persönliche Notizen</label><textarea value={f.notes} onInput={set('notes')} /></div>
          </div>
          <div class="row"><button class="primary" disabled={busy}>{busy ? 'Speichern …' : id ? 'Änderungen speichern' : 'Produkt speichern'}</button><button type="button" onClick={() => history.back()}>Abbrechen</button></div>
        </form>
      )}
    </div>
  );
}
