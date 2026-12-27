// Bewertung einer einzelnen Angebotsseite für ein Produkt: Variante wählen, Identität prüfen,
// Zustand, Verfügbarkeit, Händler und Gesamtpreis bestimmen.

import { extractProduct, type ExtractedOffer, type ExtractedProduct, type ExtractedVariant } from '../shared/extract';
import { mapAvailability, mapCondition } from '../shared/conditions';
import { scoreMatch, type MatchTarget } from '../shared/match';
import { colorGroup, normId, normSize, normText, sizeInSku } from '../shared/normalize';
import { computeTotal, type ShippingRule } from '../shared/totals';
import { effectiveTrust, registrableDomain, scoreTrust, type TrustSignals } from '../shared/trust';
import type { Availability, EvaluatedOffer, MatchResult, OfferStatus, Series, TrustLevel, TrustResult } from '../shared/types';
import type { FxTable } from './fx';
import { fxFor } from './fx';
import type { FetchOutcome } from './http';

export interface MerchantInfo {
  domain: string;
  name: string | null;
  country: string | null;
  trust_level: TrustLevel;
  trust_score: number | null;
  trust_reasons: { points: number; text: string }[];
  manual_override: TrustLevel | null;
  list_status: 'none' | 'allow' | 'block';
  ships_to_de: 'ja' | 'nein' | 'unbekannt';
  duties_included: boolean;
  shipping_rule: ShippingRule | null;
  signals?: TrustSignals | null;
}

export interface EvalContext {
  target: MatchTarget;
  series: Series;
  source: string;
  merchant: MerchantInfo | null;
  isOfficial: boolean;
  officialReferenceCents: number | null;
  fx: FxTable | null;
  confirmedByUser?: boolean;
  /** Domain ist ein Marktplatz – der tatsächliche Verkäufer zählt */
  marketplace?: boolean;
  now: string;
}

function variantMatches(v: { size: string | null; color: string | null; gtin: string | null; sku: string | null; mpn: string | null }, want: MatchTarget['variant']): { size: boolean | null; color: boolean | null; id: boolean } {
  const id = !!(want.gtin && v.gtin && want.gtin.replace(/\D/g, '').padStart(14, '0') === v.gtin.replace(/\D/g, '').padStart(14, '0'))
    || !!(want.mpn && (normId(v.mpn) === normId(want.mpn) || normId(v.sku) === normId(want.mpn)));
  let size: boolean | null = null;
  if (want.size) size = v.size ? normSize(v.size) === normSize(want.size) : sizeInSku(v.sku, want.size);
  let color: boolean | null = null;
  if (want.color || want.color_code) {
    if (v.color) {
      const code = normId(want.color_code);
      color = (code && normId(v.color)?.includes(code)) || normText(v.color) === normText(want.color) || (!!colorGroup(v.color) && colorGroup(v.color) === colorGroup(want.color));
    }
  }
  return { size, color, id };
}

interface Selection { offer: ExtractedOffer | null; variant: ExtractedVariant | null; status?: OfferStatus; note?: string; variantConfirmed: boolean }

/** Wählt die gewünschte Variante und deren Angebot. */
/** Variantenkennung aus der Adresse (z. B. Shopify ?variant=123), um die verlinkte Variante zu bevorzugen. */
function urlVariantKey(u: string | null | undefined): string | null {
  if (!u) return null;
  try { const x = new URL(u, 'https://x.invalid'); return x.searchParams.get('variant') ?? x.searchParams.get('size') ?? null; } catch { return null; }
}

export function selectVariantOffer(ex: ExtractedProduct, want: MatchTarget['variant'], pageUrl?: string): Selection {
  const wantsVariant = !!(want.size || want.color || want.color_code || want.gtin);
  const usable = (offers: ExtractedOffer[]) => offers.filter((o) => o.price_minor !== null && o.price_minor > 0 && !(o.eligible_region.length && !o.eligible_region.some((r) => /^(DE|EU|DEU|GERMANY|DEUTSCHLAND)$/i.test(r))));
  if (ex.variants.length > 0 && wantsVariant) {
    // Fehlt Farbe oder Größe an der Variante, gilt die Angabe des Produkts (z. B. eine Farbe pro Seite bei Zalando)
    const productLevel = variantMatches({ size: ex.size, color: ex.color, gtin: null, sku: null, mpn: null }, want);
    const scored = ex.variants.map((v) => {
      const m = variantMatches(v, want);
      if (m.color === null && productLevel.color !== null) m.color = productLevel.color;
      if (m.size === null && productLevel.size !== null) m.size = productLevel.size;
      return { v, m };
    });
    const pageKey = urlVariantKey(pageUrl);
    if (pageKey) {
      const linked = scored.find(({ v }) => urlVariantKey(v.url) === pageKey || v.offers.some((o) => urlVariantKey(o.url) === pageKey));
      // Die verlinkte Variante nur nehmen, wenn keine andere Variante nachweislich die gewünschte Größe hat
      const betterSize = !!want.size && linked?.m.size !== true && scored.some(({ m }) => m.size === true);
      if (linked && !betterSize && (linked.m.id || ((linked.m.size ?? true) && (linked.m.color ?? true)))) {
        const lo = usable(linked.v.offers);
        if (lo.length) return { offer: lo[0], variant: linked.v, variantConfirmed: true };
      }
    }
    // Nennt keine Variante eine Farbe (eine Farbe pro Seite), entscheidet die Größe allein
    const anyColor = scored.some(({ m }) => m.color !== null);
    const exact = scored.filter(({ m }) => m.id || ((m.size ?? true) && (m.color ?? true) && (want.size ? m.size === true : true) && (want.color || want.color_code ? m.color === true || (m.color === null && !anyColor) : true)));
    if (exact.length === 0) {
      const sizeKnown = scored.some(({ m }) => m.size !== null);
      const colorKnown = scored.some(({ m }) => m.color !== null);
      const sizeExists = scored.some(({ m }) => m.size === true);
      const colorExists = scored.some(({ m }) => m.color === true);
      if (want.size && sizeKnown && !sizeExists) return { offer: null, variant: null, status: 'groesse_nicht_verfuegbar', variantConfirmed: false };
      if ((want.color || want.color_code) && colorKnown && !colorExists) return { offer: null, variant: null, status: 'farbe_nicht_verfuegbar', variantConfirmed: false };
      if (want.size && want.color && sizeExists && colorExists) return { offer: null, variant: null, status: 'groesse_nicht_verfuegbar', note: 'Kombination aus Größe und Farbe nicht angeboten', variantConfirmed: false };
      // Varianten ohne Merkmalsangaben: auf Produktebene zurückfallen
    } else {
      const withOffers = exact.map(({ v }) => ({ v, offers: usable(v.offers) })).filter((x) => x.offers.length > 0);
      if (withOffers.length === 0) {
        // Variante existiert, aber ohne Angebot/Preis -> evtl. Angebot nur auf Produktebene
        const top = usable(ex.offers);
        if (top.length) return { offer: top[0], variant: exact[0].v, variantConfirmed: true, note: 'Preis auf Produktebene, Variante gelistet' };
        return { offer: null, variant: exact[0].v, status: 'preis_unklar', variantConfirmed: true };
      }
      const inStock = withOffers.find((x) => x.offers.some((o) => mapAvailability(o.availability_raw) === 'verfuegbar'));
      const pick = inStock ?? withOffers[0];
      const o = pick.offers.find((oo) => mapAvailability(oo.availability_raw) === 'verfuegbar') ?? pick.offers[0];
      return { offer: o, variant: pick.v, variantConfirmed: true };
    }
  }
  // Ohne Variantenliste: Angebote auf Produktebene, ggf. passend zur Größe/Farbe im Angebot selbst
  const offers = usable(ex.offers);
  if (offers.length === 0) {
    const anyVariantOffer = ex.variants.flatMap((v) => usable(v.offers));
    if (!wantsVariant && anyVariantOffer.length) {
      const prices = new Set(anyVariantOffer.map((o) => o.price_minor));
      if (prices.size === 1) return { offer: anyVariantOffer.find((o) => mapAvailability(o.availability_raw) === 'verfuegbar') ?? anyVariantOffer[0], variant: null, variantConfirmed: true };
    }
    return { offer: null, variant: null, status: 'preis_unklar', variantConfirmed: false };
  }
  const prices = new Set(offers.map((o) => `${o.price_minor}${o.currency}`));
  if (prices.size > 1 && wantsVariant) {
    const fit = offers.filter((o) => { const m = variantMatches({ size: o.size, color: o.color, gtin: o.gtin, sku: o.sku, mpn: null }, want); return m.id || ((m.size ?? false) || (m.color ?? false)); });
    if (fit.length === 1) return { offer: fit[0], variant: null, variantConfirmed: true };
    return { offer: null, variant: null, status: 'preis_unklar', note: 'Mehrere Preise auf der Seite, gewünschte Variante nicht eindeutig zuordenbar', variantConfirmed: false };
  }
  const sorted = [...offers].sort((a, b) => (mapAvailability(a.availability_raw) === 'verfuegbar' ? 0 : 1) - (mapAvailability(b.availability_raw) === 'verfuegbar' ? 0 : 1) || (a.price_minor! - b.price_minor!));
  // Variante auf Produktebene bestätigen (Größe/Farbe/GTIN direkt am Produkt angegeben)
  const pm = variantMatches({ size: ex.size ?? sorted[0].size, color: ex.color ?? sorted[0].color, gtin: ex.gtin ?? sorted[0].gtin, sku: ex.sku, mpn: ex.mpn }, want);
  const confirmed = !wantsVariant || pm.id || ((want.size ? pm.size === true : true) && (want.color || want.color_code ? pm.color === true : true));
  return { offer: sorted[0], variant: null, variantConfirmed: confirmed };
}

function shippingToDe(offer: ExtractedOffer): { minor: number | null; excludesDe: boolean } {
  const entries = offer.shipping;
  if (!entries.length) return { minor: null, excludesDe: false };
  const de = entries.find((e) => e.country === 'DE');
  if (de) return { minor: de.cost_minor, excludesDe: false };
  const countries = entries.map((e) => e.country).filter(Boolean);
  return { minor: null, excludesDe: countries.length > 0 && !countries.includes('EU') };
}

export function blankOffer(url: string, ctx: EvalContext, status: OfferStatus, detail: string, trust?: TrustResult): EvaluatedOffer {
  const domain = (() => { try { return registrableDomain(new URL(url).hostname); } catch { return url; } })();
  return {
    url, domain, merchant_name: ctx.merchant?.name ?? domain, series: ctx.series, source: ctx.source, status, status_detail: detail,
    condition: 'unklar', availability: 'unbekannt', original_currency: 'EUR', original_price_minor: null, original_total_minor: null,
    fx: null, components: null, total_cents: null, complete: false,
    match: { score: 0, level: 'kein_treffer', reasons: [] }, trust: trust ?? { level: 'unbekannt', score: null, reasons: [], source: 'automatisch' },
    checked_at: ctx.now,
  };
}

export function fetchFailureStatus(r: Extract<FetchOutcome, { ok: false }>): OfferStatus {
  switch (r.kind) {
    case 'robots': case 'blocked': return 'blockiert';
    case 'not_found': return 'seite_nicht_verfuegbar';
    case 'unreachable': return 'nicht_erreichbar';
    default: return 'fehler';
  }
}

export function merchantTrust(ctx: EvalContext, signalsOverride?: Partial<TrustSignals>): TrustResult {
  const m = ctx.merchant;
  if (ctx.isOfficial) {
    const base: TrustResult = { level: 'vertrauenswuerdig', score: null, reasons: [{ points: 0, text: 'Von Ihnen hinterlegte offizielle Produktseite des Herstellers/der Marke' }], source: 'manuell' };
    return m ? effectiveTrust(base, m.manual_override, m.list_status) : base;
  }
  if (!m) return { level: 'unbekannt', score: null, reasons: [{ points: 0, text: 'Händler noch nicht bewertet' }], source: 'automatisch' };
  let auto: TrustResult = { level: m.trust_level, score: m.trust_score, reasons: m.trust_reasons, source: 'automatisch' };
  if (m.signals && signalsOverride && Object.keys(signalsOverride).length) auto = scoreTrust({ ...m.signals, ...signalsOverride });
  return effectiveTrust(auto, m.manual_override, m.list_status);
}

/** Bewertet eine abgerufene Seite. */
export function evaluatePage(html: string, pageUrl: string, ctx: EvalContext): EvaluatedOffer {
  const ex = extractProduct(html, pageUrl);
  return evaluateExtracted(ex, pageUrl, ctx);
}

export function evaluateExtracted(ex: ExtractedProduct, pageUrl: string, ctx: EvalContext): EvaluatedOffer {
  let trust = merchantTrust(ctx);
  if (ex.source === 'none') return { ...blankOffer(pageUrl, ctx, 'preis_unklar', 'Keine maschinenlesbaren Produktdaten (JSON-LD/Microdata) auf der Seite gefunden', trust) };
  const sel = selectVariantOffer(ex, ctx.target.variant, pageUrl);
  const extracted = {
    name: ex.name ?? undefined, color: sel.variant?.color ?? ex.color ?? sel.offer?.color ?? undefined,
    size: sel.variant?.size ?? ex.size ?? sel.offer?.size ?? undefined, gtin: sel.variant?.gtin ?? sel.offer?.gtin ?? ex.gtin ?? undefined,
    mpn: sel.variant?.mpn ?? ex.mpn ?? undefined, sku: sel.variant?.sku ?? sel.offer?.sku ?? ex.sku ?? undefined,
  };

  // Identität
  let match: MatchResult;
  if (ctx.isOfficial) {
    match = { score: 100, level: sel.variantConfirmed || !(ctx.target.variant.size || ctx.target.variant.color) ? 'sicher' : 'unsicher', reasons: [{ points: 100, text: 'Offizielle Produktseite (von Ihnen hinterlegt)' }] };
    if (!sel.variantConfirmed && (ctx.target.variant.size || ctx.target.variant.color)) {
      // Offizielle Seite ohne Variantendaten: Preis gilt für das Produkt insgesamt
      const prices = new Set([...ex.offers, ...ex.variants.flatMap((v) => v.offers)].map((o) => o.price_minor).filter(Boolean));
      if (prices.size <= 1) {
        match = { score: 100, level: 'sicher', reasons: [{ points: 100, text: 'Offizielle Produktseite; Preis gilt einheitlich für alle Varianten' }] };
      } else {
        match.reasons.push({ points: 0, text: 'Gewünschte Variante auf der Seite nicht eindeutig zuordenbar' });
      }
    }
  } else {
    match = scoreMatch(ctx.target, {
      title: sel.variant?.name ?? ex.name ?? ex.page_title, brand: ex.brand, gtin: extracted.gtin ?? null, mpn: extracted.mpn ?? null,
      sku: extracted.sku ?? null, color: extracted.color ?? null, size: extracted.size ?? null, material: sel.variant?.material ?? ex.material,
      url: pageUrl, confirmed_by_user: ctx.confirmedByUser,
    });
    if (!sel.variantConfirmed && match.level === 'sicher' && (ctx.target.variant.size || ctx.target.variant.color)) {
      match = { ...match, level: 'unsicher', reasons: [...match.reasons, { points: 0, text: 'Gewünschte Variante auf der Seite nicht eindeutig zuordenbar' }] };
    }
  }

  const base = blankOffer(pageUrl, ctx, 'fehler', '', trust);
  const result: EvaluatedOffer = { ...base, match, extracted, merchant_name: ctx.merchant?.name ?? ex.site_name ?? base.merchant_name };
  if (match.level === 'kein_treffer') return { ...result, status: 'kein_treffer', status_detail: match.hard_reject ?? 'Produkt stimmt nicht ausreichend überein' };
  if (sel.status) return { ...result, status: sel.status, status_detail: sel.note ?? '' };
  const offer = sel.offer!;
  const availability: Availability = mapAvailability(offer.availability_raw) === 'unbekannt' && ctx.isOfficial && ex.offers.length === 1 && !offer.availability_raw ? 'unbekannt' : mapAvailability(offer.availability_raw);
  const hasDiscount = !!(offer.regular_price_minor && offer.price_minor && offer.regular_price_minor > offer.price_minor);
  const cond = mapCondition(offer.condition_raw, ex.page_text_hints, hasDiscount);
  if (ctx.marketplace && !ctx.isOfficial) {
    const seller = offer.seller;
    const platform = normText(ctx.merchant?.name ?? ctx.merchant?.domain ?? '').split(' ')[0] ?? '';
    const thirdParty = !seller || !platform || !normText(seller).includes(platform);
    if (thirdParty) {
      trust = ctx.merchant?.signals
        ? merchantTrust(ctx, { marketplace_third_party: true, marketplace_seller_name: seller })
        : { level: 'nicht_pruefbar', score: null, reasons: [{ points: 0, text: `Marktplatz-Angebot eines Drittverkäufers${seller ? ` („${seller}“)` : ''} – Verkäufer nicht automatisch überprüfbar` }], source: 'automatisch' };
      if (ctx.merchant?.list_status === 'allow') trust = merchantTrust(ctx);
    }
  }
  const special: string[] = [];
  if (offer.price_type_raw) special.push(`Sonderpreis-Typ „${offer.price_type_raw}“ (z. B. Mitgliedspreis)`);
  const currency = (offer.currency ?? 'EUR').toUpperCase();
  const fx = fxFor(ctx.fx, currency);
  const ship = shippingToDe(offer);
  const m = ctx.merchant;
  if (ship.excludesDe || m?.ships_to_de === 'nein') return { ...result, condition: cond.condition, availability, status: 'keine_lieferung_de', status_detail: 'Laut Angaben keine Lieferung nach Deutschland' };

  // Offizielle Seite ohne bekannten Firmensitz: Euro-Preis auf einer deutschen/EU-Länderseite gilt als EU-Verkauf (mit Hinweis)
  let merchantCountry = m?.country ?? null;
  let assumption: string | null = null;
  if (!merchantCountry && ctx.isOfficial && currency === 'EUR' && /\/(de|de-de|de_de|eu|de-at|en-de|de-en)(\/|$|\?)/i.test(new URL(pageUrl).pathname + '/')) {
    merchantCountry = 'DE';
    assumption = 'Annahme: Verkauf innerhalb der EU (Euro-Preis auf der deutschen Länderseite der Marke)';
  } else if (!merchantCountry && ctx.isOfficial && currency === 'EUR' && offer.vat_included !== false && /\.(de|at)$/i.test(new URL(pageUrl).hostname)) {
    merchantCountry = 'DE';
    assumption = 'Annahme: Verkauf innerhalb der EU (Euro-Preis auf einer deutschen bzw. österreichischen Shop-Adresse)';
  }
  const total = computeTotal({
    price_minor: offer.price_minor!, currency, vat_included: offer.vat_included, shipping_minor_de: ship.minor,
    merchant_country: merchantCountry, shipping_rule: m?.shipping_rule ?? null, duties_included: !!m?.duties_included, fx,
  });

  // Preisanomalie (stark unter offiziellem Preis) -> Händlerbewertung für dieses Angebot verschärfen
  if (!ctx.isOfficial && ctx.officialReferenceCents && total.components && total.components.item_cents < ctx.officialReferenceCents * 0.55) {
    trust = merchantTrust(ctx, { price_anomaly: true });
    if (trust.level !== 'verdaechtig' && m?.list_status !== 'allow') trust = { ...trust, level: 'verdaechtig', reasons: [{ points: -30, text: 'Preis mehr als 45 % unter dem offiziellen Preis – Fälschungs-/Fakeshop-Risiko' }, ...trust.reasons] };
  }

  let status: OfferStatus = total.status;
  let detail = '';
  if (availability === 'ausverkauft') { status = 'ausverkauft'; }
  else if (availability !== 'verfuegbar' && status === 'bestaetigt') { status = 'preis_unklar'; detail = availability === 'vorbestellbar' ? 'Nur vorbestellbar' : 'Verfügbarkeit nicht angegeben'; }
  if (status === 'bestaetigt' && !['neu', 'neu_reduziert', 'outlet', 'bware'].includes(cond.condition) && cond.condition === 'unklar') { status = 'preis_unklar'; detail = 'Artikelzustand unklar'; }
  if (status === 'bestaetigt' && match.level !== 'sicher') { status = 'uebereinstimmung_unsicher'; }
  if (status === 'bestaetigt' && m?.list_status === 'block') status = 'haendler_gesperrt';
  else if (status === 'bestaetigt' && trust.level === 'verdaechtig') status = 'haendler_verdaechtig';
  else if (status === 'bestaetigt' && (trust.level === 'nicht_pruefbar' || trust.level === 'unbekannt')) status = 'haendler_nicht_pruefbar';

  return {
    ...result,
    trust,
    status,
    status_detail: detail || [assumption, ...(total.components?.notes ?? [])].filter(Boolean).join(' · '),
    condition: cond.condition,
    condition_note: cond.note,
    availability,
    original_currency: currency,
    original_price_minor: offer.price_minor,
    original_total_minor: total.original_total_minor,
    fx,
    components: total.components,
    total_cents: total.total_cents,
    complete: total.complete,
    merchant_country: m?.country ?? undefined,
    special_conditions: special.length ? special : undefined,
  };
}
