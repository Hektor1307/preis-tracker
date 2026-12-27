// Recherche-Engine: läuft in GitHub Actions (oder lokal mit Node.js).
// Aufruf:  npm run engine -- --trigger zeitplan [--run-id ID] [--product-id ID]
// Probe:   npm run engine -- --probe https://beispiel.de/produkt   (nur Extraktion anzeigen, nichts speichern)

import { politeFetch } from './http';
import { loadEcbRates, type FxTable } from './fx';
import { blankOffer, evaluatePage, fetchFailureStatus, type EvalContext, type MerchantInfo } from './evaluate';
import { isMarketplace, profileMerchant } from './merchant';
import { isStylightArticle, parseStylightArticle } from './stylight';
import { buildQueries, isLikelyShopUrl, isLookalike, merchantKey, paceLimit, pickQuery, runOutcome } from './queries';
import { WorkerApi, type ClaimResponse, type ProductResultPayload, type SourceReport } from './api';
import { TavilyProvider } from './search/tavily';
import { ExaProvider } from './search/exa';
import { BraveProvider } from './search/brave';
import { EbayProvider } from './search/ebay';
import { RemoteSearchProvider } from './search/remote';
import { ChromeSession } from './browser';
import { resetChromeBudget, useBrowser } from './http';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { QuotaExceededError, type SearchProvider } from './search/types';
import { extractProduct } from '../shared/extract';
import { canonicalizeUrl } from '../shared/urlsafety';
import { CURATED_MERCHANTS, EXCLUDED_PLATFORMS, registrableDomain, scoreTrust } from '../shared/trust';
import type { MatchTarget } from '../shared/match';
import type { EvaluatedOffer, ProductRecord, VariantRecord } from '../shared/types';

function arg(name: string): string | undefined {
  const i = process.argv.indexOf(`--${name}`);
  return i >= 0 ? process.argv[i + 1] : undefined;
}

/** Suchanfragen pro Produkt und Tag je Suchdienst (Tavily: 12 Produkte × 2 × 30 Tage ≈ 720 von 1.000 Gratis-Suchen) */
const SEARCHES_PER_PRODUCT = 2;
// Nachsuche, wenn nach der normalen Suche noch kein Händler einen echten Preis hat
const EXTRA_ROUNDS = 3;
const EXTRA_CANDIDATES = 4;

const log = (...a: unknown[]) => console.log(new Date().toISOString(), ...a);

function targetOf(p: ProductRecord, v: VariantRecord | null): MatchTarget {
  return {
    brand: p.brand, name: p.name, model: p.model, mpn: p.mpn, sku: p.sku, gtin: p.gtin, alt_names: p.alt_names,
    variant: { size: v?.size ?? null, color: v?.color ?? null, color_code: v?.color_code ?? null, material: v?.material ?? null, fit: v?.fit ?? null, gtin: v?.gtin ?? null, mpn: v?.mpn ?? null },
  };
}

async function probe(url: string): Promise<void> {
  const r = await politeFetch(url);
  if (!r.ok) { console.log(JSON.stringify({ url, ok: false, kind: r.kind, detail: r.detail, status: r.status }, null, 2)); return; }
  const ex = extractProduct(r.body, r.url);
  console.log(JSON.stringify({
    url, ok: true, http: r.status, bytes: r.body.length, source: ex.source, name: ex.name, brand: ex.brand, mpn: ex.mpn, sku: ex.sku, gtin: ex.gtin,
    color: ex.color, size: ex.size, image: ex.image, offers: ex.offers.slice(0, 3), variants: ex.variants.length,
    variant_examples: ex.variants.slice(0, 3).map((v) => ({ name: v.name, size: v.size, color: v.color, gtin: v.gtin, offers: v.offers.slice(0, 1) })),
    variant_list: ex.variants.map((v) => `${v.size ?? '-'} | ${v.color ?? '-'} | ${v.offers.map((o) => `${o.price_minor} ${o.currency} ${o.availability_raw}`).join(',')}`),
  }, null, 2));
  if (process.env.PROBE_RAW) {
    const blocks = [...r.body.matchAll(/<script[^>]*application\/ld\+json[^>]*>([\s\S]*?)<\/script>/gi)].map((m) => m[1].trim());
    for (const b of blocks) console.log('LDJSON ' + b.replace(/\s+/g, ' ').slice(0, 6000));
  }
}

interface ProviderState { p: SearchProvider; used: number; limit: number; errors: number; status: SourceReport['status']; detail?: string; calls: number }

async function main(): Promise<void> {
  const probeUrl = arg('probe');
  if (probeUrl) { await probe(probeUrl); return; }

  // Mac-Modus: Zugangsdaten aus der Schlüsseldatei, Seiten werden in Chrome geladen
  const macConfig = arg('mac');
  let appUrl = process.env.APP_URL;
  let token = process.env.ENGINE_TOKEN;
  if (macConfig) {
    const cfg = JSON.parse(readFileSync(macConfig, 'utf8')) as { app_url?: string; key?: string };
    appUrl = cfg.app_url; token = cfg.key;
  }
  if (!appUrl || !token) throw new Error('APP_URL und ENGINE_TOKEN müssen gesetzt sein');
  const api = new WorkerApi(appUrl, token);
  const trigger = macConfig ? 'mac' : arg('trigger') ?? 'manuell';
  const claim: ClaimResponse = await api.claim({ run_id: arg('run-id') || undefined, trigger, product_id: arg('product-id') || undefined, github_run_url: process.env.GITHUB_RUN_URL, runner: macConfig ? 'mac' : 'github' });
  if (claim.skip) { log(`Kein Lauf nötig: ${claim.skip}`); return; }
  const runId = claim.run_id!;
  let chrome: ChromeSession | null = null;
  if (macConfig) {
    try {
      chrome = await ChromeSession.launch(join(dirname(macConfig), 'chrome-profil'));
      useBrowser(chrome);
      log('Chrome geöffnet (eigenes Prüfprofil, minimiert)');
    } catch (e) {
      const msg = `Chrome konnte auf dem Mac nicht geöffnet werden: ${String(e instanceof Error ? e.message : e).slice(0, 200)}`;
      log(msg);
      await api.finish(runId, 'fehlgeschlagen', msg, [], 0).catch(() => undefined);
      process.exitCode = 1;
      return;
    }
  }
  try {
    await runProducts(api, claim, runId, !!macConfig);
  } catch (e) {
    await api.finish(runId, 'fehlgeschlagen', `Abbruch: ${String(e).slice(0, 300)}`, [], 0).catch(() => undefined);
    throw e;
  } finally {
    useBrowser(null);
    await chrome?.close();
  }
}

async function runProducts(api: WorkerApi, claim: ClaimResponse, runId: string, macMode: boolean): Promise<void> {
  const settings = claim.settings!;
  log(`Lauf ${runId} gestartet (${claim.products!.length} Produkte)`);
  const month = new Date().toISOString().slice(0, 7);

  let fx: FxTable | null = null;
  const sourceReports: Record<string, SourceReport> = {};
  if (macMode) sourceReports.mac = { id: 'mac', name: 'Chrome auf Ihrem Mac', status: 'ok', calls: 0, errors: 0, detail: 'Händlerseiten wurden auf Ihrem Mac in Chrome geladen' };
  try {
    fx = await loadEcbRates();
    await api.fx(fx.date, fx.rates, fx.source);
    sourceReports.ezb = { id: 'ezb', name: 'EZB-Wechselkurse', status: 'ok', calls: 1, errors: 0, detail: `Kurse vom ${fx.date}` };
  } catch (e) {
    sourceReports.ezb = { id: 'ezb', name: 'EZB-Wechselkurse', status: 'fehler', calls: 1, errors: 1, detail: String(e) };
    log('Wechselkurse nicht verfügbar – Fremdwährungsangebote gelten als unklar', e);
  }

  const remote = new Map((claim.search_providers ?? []).map((p) => [p.id, p]));
  const providerList: SearchProvider[] = macMode
    ? [
      new RemoteSearchProvider(api, 'tavily', 'Tavily', 1000, remote.has('tavily')),
      new RemoteSearchProvider(api, 'exa', 'Exa', 1000, remote.has('exa')),
      // nur für die Nachsuche (Produkte ohne Preis), eine Suche = bis zu 3 SerpApi-Abfragen
      new RemoteSearchProvider(api, 'serpapi', 'Google Shopping (SerpApi)', 80, remote.has('serpapi')),
    ]
    : [
      new TavilyProvider(process.env.TAVILY_API_KEY),
      new ExaProvider(process.env.EXA_API_KEY),
      new BraveProvider(process.env.BRAVE_API_KEY),
      new EbayProvider(process.env.EBAY_CLIENT_ID, process.env.EBAY_CLIENT_SECRET),
    ];
  const providers: ProviderState[] = providerList.map((p) => {
    const used = claim.usage?.[p.id] ?? 0;
    const limit = p.monthlyQuota ? Math.floor((p.monthlyQuota * settings.search_budget_pct) / 100) : Infinity;
    const st: ProviderState = { p, used, limit, errors: 0, calls: 0, status: p.enabled() ? 'ok' : 'deaktiviert' };
    if (p.enabled() && used >= limit) { st.status = 'limit'; st.detail = `Monatskontingent zu ${settings.search_budget_pct} % ausgeschöpft (${used}/${p.monthlyQuota})`; }
    return st;
  });

  const merchants = new Map<string, MerchantInfo & { checked_at: string | null }>();
  for (const m of claim.merchants ?? []) merchants.set(m.domain, m);
  const freshMerchant = (m: { checked_at: string | null } | undefined) => !!m?.checked_at && Date.now() - new Date(m.checked_at).getTime() < 30 * 86400000;

  async function ensureMerchant(host: string): Promise<MerchantInfo> {
    const domain = registrableDomain(host);
    const existing = merchants.get(domain);
    const curated = CURATED_MERCHANTS[domain];
    // Fest hinterlegte Händler haben Vorrang: eine ältere Bewertung ohne diese Angaben wird erneuert
    const outdated = !!curated && existing?.country !== curated.country;
    if (existing && !outdated && (freshMerchant(existing) || existing.list_status !== 'none')) return existing;
    log(`Händler bewerten: ${domain}`);
    const prof = await profileMerchant(host);
    const trust = scoreTrust(prof.signals);
    const info: MerchantInfo & { checked_at: string | null } = {
      domain, name: curated?.name ?? existing?.name ?? prof.name, country: curated?.country ?? existing?.country ?? prof.country,
      trust_level: trust.level, trust_score: trust.score, trust_reasons: trust.reasons,
      manual_override: existing?.manual_override ?? null, list_status: existing?.list_status ?? 'none',
      ships_to_de: existing?.ships_to_de ?? 'unbekannt', duties_included: existing?.duties_included ?? false,
      shipping_rule: existing?.shipping_rule ?? null, signals: prof.signals, checked_at: new Date().toISOString(),
    };
    merchants.set(domain, info);
    try {
      await api.merchants([{ domain, name: info.name, country: info.country, trust_level: trust.level, trust_score: trust.score, trust_reasons: trust.reasons, signals: prof.signals }]);
    } catch (e) { log('Händlerbewertung konnte nicht gespeichert werden', e); }
    return info;
  }

  let ok = 0;
  let failed = 0;
  let priced = 0;
  const dayIndex = claim.day_index ?? 0;

  // Lebenszeichen alle 3 Minuten, damit ein langsames Produkt den Lauf nicht als „hängend“ abbrechen lässt
  const keepAlive = setInterval(() => { api.heartbeat(runId, 'läuft').catch(() => undefined); }, 3 * 60000);
  try {
  for (const { product, variant, known_offers, official_reference_cents } of claim.products!) {
    const hb = await api.heartbeat(runId, `Prüfe ${product.name}`).catch(() => ({ ok: true, cancelled: false }));
    resetChromeBudget();
    if (hb.cancelled) { log('Lauf wurde abgebrochen'); break; }
    const now = new Date().toISOString();
    const target = targetOf(product, variant);
    const messages: string[] = [];
    const sources: SourceReport[] = [];
    const knownUpdates: ProductResultPayload['known_offer_updates'] = [];
    let officialRef = official_reference_cents ?? product.official_price_cents;
    try {
      // A. Offizielle Produktseite
      let official: EvaluatedOffer | null = null;
      const offUrl = product.official_url;
      const offHost = new URL(offUrl).hostname;
      const offMerchant = await ensureMerchant(offHost).catch(() => merchants.get(registrableDomain(offHost)) ?? null);
      const baseCtx = { target, now, fx, officialReferenceCents: officialRef ?? null };
      const offCtx: EvalContext = { ...baseCtx, series: 'offiziell', source: 'offizielle_seite', merchant: offMerchant, isOfficial: true };
      const r = await politeFetch(offUrl);
      if (r.ok) {
        official = evaluatePage(r.body, r.url, offCtx);
        if (official.total_cents && official.status === 'bestaetigt') officialRef = official.components?.item_cents ?? officialRef;
        sources.push({ id: 'offiziell', name: 'Offizielle Produktseite', status: official.status === 'bestaetigt' ? 'ok' : 'teilweise', calls: 1, errors: 0, detail: official.status });
      } else {
        official = blankOffer(offUrl, offCtx, fetchFailureStatus(r), r.detail);
        sources.push({ id: 'offiziell', name: 'Offizielle Produktseite', status: 'fehler', calls: 1, errors: 1, detail: r.detail });
      }

      // B. Kandidaten sammeln: bekannte Angebote, Ihre Links, Suche
      const seen = new Set<string>([canonicalizeUrl(offUrl)]);
      const candidates: { url: string; source: string; confirmed: boolean }[] = [];
      const addCand = (url: string, source: string, confirmed = false) => {
        const c = canonicalizeUrl(url);
        if (seen.has(c)) return;
        let host: string;
        try { host = new URL(c).hostname; } catch { return; }
        if (EXCLUDED_PLATFORMS.includes(registrableDomain(host))) { messages.push(`Ausgeschlossen (Privat-/Gebrauchtplattform): ${registrableDomain(host)}`); return; }
        if (merchants.get(registrableDomain(host))?.list_status === 'block') { messages.push(`Übersprungen (Sperrliste): ${registrableDomain(host)}`); return; }
        seen.add(c);
        candidates.push({ url: c, source, confirmed });
      };
      for (const l of product.extra_links) addCand(l, 'manuell', false);
      for (const k of known_offers) addCand(k.url, k.source === 'manuell' ? 'manuell' : 'bekannt', k.confirmed_by_user);
      const knownCount = candidates.length;

      // Neue Plätze nur für ANDERE Händler: höchstens eine Seite pro Händler (Länderableger zählen als derselbe),
      // keine weiteren Seiten des Herstellers und keine ähnlich klingenden Kopie-Domains.
      const keyOf = (u: string) => { try { return merchantKey(registrableDomain(new URL(u).hostname)); } catch { return ''; } };
      const officialKey = keyOf(offUrl);
      const merchantKeys = new Set<string>([officialKey, ...candidates.map((c) => keyOf(c.url))]);
      const skippedLookalikes = new Set<string>();
      const queries = buildQueries(product, variant);
      const usedQueries = new Set<string>();
      let searchComplete = true;
      let newFound = 0;
      let pi = 0;
      // Eine Suchrunde: bis zu `rounds` unterschiedliche Anfragen je Suchdienst, solange `cap` neue Händler noch nicht erreicht ist.
      // `paced`: nur so viele Anfragen, wie das Monatskontingent bis heute hergibt (für die Nachsuche).
      const stylightPages = new Set<string>();
      // Eine Suchanfrage bei einem Suchdienst. Liefert die Zahl neuer Händler oder null, wenn der Dienst nicht (mehr) nutzbar ist.
      const runQuery = async (st: ProviderState, q: string, cap: number, paced: boolean): Promise<number | null> => {
        if (st.status === 'deaktiviert' || st.status === 'limit' || st.status === 'fehler') return null;
        if (st.used >= st.limit) { st.status = 'limit'; st.detail = st.detail ?? 'Monatskontingent erreicht'; searchComplete = false; return null; }
        if (paced && st.used >= paceLimit(st.limit)) return null;
        usedQueries.add(q);
        try {
          st.used++; st.calls++;
          const hits = await st.p.search(q, { country: settings.country, maxResults: 10 });
          let added = 0;
          for (const h of hits) {
            if (isStylightArticle(h.url)) { if (stylightPages.size < 2) stylightPages.add(canonicalizeUrl(h.url)); continue; }
            if (newFound >= cap) continue;
            if (!isLikelyShopUrl(h.url)) continue;
            const key = keyOf(h.url);
            if (!key || merchantKeys.has(key)) continue;
            if (isLookalike(key, officialKey)) { skippedLookalikes.add(registrableDomain(new URL(h.url).hostname)); continue; }
            const before = candidates.length;
            addCand(h.url, `suche:${st.p.id}`);
            if (candidates.length > before) { newFound++; added++; merchantKeys.add(key); }
          }
          sources.push({ id: st.p.id, name: st.p.name, status: 'ok', calls: 1, errors: 0, detail: `„${q}“: ${hits.length} Ergebnisse, ${added} neue Händler` });
          return added;
        } catch (e) {
          st.errors++;
          searchComplete = false;
          if (e instanceof QuotaExceededError) { st.status = 'limit'; st.detail = e.message; st.used = st.limit; }
          else { st.status = 'fehler'; st.detail = String(e).slice(0, 200); }
          sources.push({ id: st.p.id, name: st.p.name, status: st.status, calls: 1, errors: 1, detail: st.detail });
          return null;
        }
      };
      // Mit dem ersten nutzbaren Suchdienst suchen
      const runAny = async (q: string, cap: number, paced: boolean): Promise<number | null> => {
        for (const st of providers) { if (st.p.id === 'serpapi') continue; const r = await runQuery(st, q, cap, paced); if (r !== null) return r; }
        return null;
      };
      // Eine Suchrunde: bis zu `rounds` unterschiedliche Anfragen je Suchdienst, solange `cap` neue Händler noch nicht erreicht ist.
      // `paced`: nur so viele Anfragen, wie das Monatskontingent bis heute hergibt (für die Nachsuche).
      const searchRound = async (rounds: number, cap: number, paced: boolean): Promise<number> => {
        let addedTotal = 0;
        for (const st of providers) {
          if (st.p.id === 'serpapi') continue; // Google Shopping nur gezielt in der Nachsuche
          for (let round = 0; round < rounds && newFound < cap; round++) {
            let q = pickQuery(queries, dayIndex, pi++);
            if (usedQueries.has(q)) q = queries.find((x) => !usedQueries.has(x)) ?? '';
            if (!q) break;
            const r = await runQuery(st, q, cap, paced);
            if (r === null) break;
            addedTotal += r;
          }
        }
        return addedTotal;
      };
      await searchRound(SEARCHES_PER_PRODUCT, settings.max_new_candidates, false);
      if (skippedLookalikes.size) messages.push(`Übersprungen (ähnlich klingende Domain, möglicher Kopie-Shop): ${[...skippedLookalikes].join(', ')}`);
      if (!providers.some((s) => s.p.enabled())) { searchComplete = false; messages.push('Kein Suchdienst eingerichtet – nur bekannte Händler und Ihre Links wurden geprüft'); }

      // C. Jede Fundstelle direkt auf der Händlerseite prüfen
      const offers: EvaluatedOffer[] = [];
      let verifyErrors = 0;
      let verified = 0;
      const verifyFrom = async (list: typeof candidates) => {
        verified += list.length;
        await Promise.all(list.map(async (c) => {
          const host = new URL(c.url).hostname;
          const merchant = await ensureMerchant(host).catch(() => null);
          const ctx: EvalContext = { ...baseCtx, series: 'alternativ', source: c.source, merchant, isOfficial: false, confirmedByUser: c.confirmed, marketplace: isMarketplace(host), officialReferenceCents: officialRef ?? null };
          const res = await politeFetch(c.url);
          let ev: EvaluatedOffer;
          if (!res.ok) { ev = blankOffer(c.url, ctx, fetchFailureStatus(res), res.detail, merchant ? { level: merchant.trust_level, score: merchant.trust_score, reasons: merchant.trust_reasons, source: 'automatisch' } : undefined); if (res.kind !== 'not_found') verifyErrors++; }
          else ev = evaluatePage(res.body, res.url, ctx);
          offers.push(ev);
          knownUpdates.push({ url: c.url, domain: registrableDomain(host), source: c.source, status: ev.status, score: ev.match.score });
        }));
      };
      const hasRealPrice = (o: EvaluatedOffer | null) => !!o && o.status === 'bestaetigt' && !!o.total_cents;
      await verifyFrom(candidates.slice(0, knownCount + settings.max_new_candidates));

      // D1. Noch kein Preis? Stylight nennt Händler, die den Artikel führen – dort direkt suchen und prüfen
      const noPrice = () => !hasRealPrice(official) && !offers.some(hasRealPrice);
      if (noPrice()) {
        const base = `${product.brand ?? ''} ${product.name} ${variant?.color ?? ''}`.replace(/\s+/g, ' ').trim();
        // Google Shopping (SerpApi): Händler mit Link, die dann direkt geprüft werden
        const serp = providers.find((x) => x.p.id === 'serpapi');
        if (serp) {
          const start = candidates.length;
          const added = await runQuery(serp, base, newFound + 6, true);
          if (added) { messages.push(`Google Shopping: ${added} weitere Händler gefunden und direkt geprüft`); await verifyFrom(candidates.slice(start)); }
        }
        if (noPrice() && stylightPages.size === 0) await runAny(`site:stylight.de ${base}`, newFound, true);
        const sellerNames: string[] = [];
        for (const u of stylightPages) {
          const r = await politeFetch(u, { chrome: 'nur_bei_fehler' });
          const info = r.ok ? parseStylightArticle(r.body) : null;
          if (!info || info.sellers.length === 0) continue;
          messages.push(`Stylight („${info.name.slice(0, 80)}“) nennt: ${info.sellers.slice(0, 5).map((x) => `${x.name}${x.price ? ` ab ${x.price.toFixed(2).replace('.', ',')} €` : ''}`).join(', ')} – nicht geprüft, zählt erst nach Bestätigung beim Händler`);
          for (const x of info.sellers) if (!sellerNames.some((n) => n.toLowerCase() === x.name.toLowerCase())) sellerNames.push(x.name);
        }
        for (const seller of sellerNames.slice(0, 3)) {
          if (!noPrice()) break;
          if (merchantKeys.has(seller.toLowerCase().replace(/[^a-z0-9]/g, ''))) continue;
          const start = candidates.length;
          const added = await runAny(`${base} ${seller}`, newFound + 2, true);
          if (added === null) break;
          if (added > 0) await verifyFrom(candidates.slice(start));
        }
      }

      // D. Noch kein Preis? Weitersuchen: zusätzliche Anfragen und weitere Händler, bis einer einen echten Preis hat
      //    (höchstens EXTRA_ROUNDS Runden, nur im Rahmen des Monatskontingents).
      for (let extra = 0; extra < EXTRA_ROUNDS && noPrice(); extra++) {
        const start = candidates.length;
        const added = await searchRound(1, newFound + EXTRA_CANDIDATES, true);
        if (added === 0) break;
        messages.push(`Nachsuche ${extra + 1}: ${added} weitere Händler geprüft, weil noch kein Preis gefunden war`);
        await verifyFrom(candidates.slice(start));
      }
      const checkedMerchants = new Set([officialKey, ...offers.map((o) => keyOf(o.url))].filter(Boolean));
      const pricedMerchants = new Set([official, ...offers].filter((o) => o && o.status === 'bestaetigt' && o.total_cents).map((o) => keyOf(o!.url)));
      messages.unshift(`${checkedMerchants.size} verschiedene Händler geprüft (${[...checkedMerchants].join(', ')}), davon ${pricedMerchants.size} mit bestätigtem Preis`);
      if (verifyErrors > 0) messages.push(`${verifyErrors} Händlerseite(n) nicht erreichbar oder blockiert`);
      if (verifyErrors > 0 && verifyErrors === verified) searchComplete = false;

      const payload: ProductResultPayload = {
        run_id: runId, product_id: product.id, variant_id: variant?.id ?? '', checked_at: now, official, offers,
        sources, search_complete: searchComplete, messages, known_offer_updates: knownUpdates,
      };
      const res = await api.result(payload);
      log(`${product.name}: offiziell=${official?.status} ${official?.total_cents ?? '-'} | ${offers.length} Angebote geprüft, ${offers.filter((o) => o.status === 'bestaetigt').length} bestätigt | Benachrichtigungen: ${res.notifications}`);
      ok++;
      if (hasRealPrice(official) || offers.some(hasRealPrice)) priced++;
    } catch (e) {
      failed++;
      log(`Fehler bei ${product.name}:`, e);
      try {
        await api.result({ run_id: runId, product_id: product.id, variant_id: variant?.id ?? '', checked_at: now, official: null, offers: [], sources, search_complete: false, messages: [`Technischer Fehler: ${String(e).slice(0, 300)}`], known_offer_updates: [] });
      } catch { /* ignorieren */ }
    }
  }

  } finally { clearInterval(keepAlive); }

  for (const st of providers) {
    if (st.calls > 0) await api.usage(month, st.p.id, st.calls, st.errors).catch(() => undefined);
    sourceReports[st.p.id] = { id: st.p.id, name: st.p.name, status: st.status, calls: st.calls, errors: st.errors, detail: st.detail };
  }
  // Ein Lauf gilt nur als abgeschlossen, wenn mindestens ein Shop mit echtem, bestätigtem Preis gefunden wurde.
  const { status, error } = runOutcome(ok + failed, failed, priced);
  await api.finish(runId, status, error, Object.values(sourceReports), priced);
  log(`Lauf beendet: ${status} (${ok} ok, ${failed} Fehler, ${priced} mit echtem Preis)${error ? ` – ${error}` : ''}`);
}

main().catch(async (e) => {
  console.error('Abbruch der Engine:', e);
  process.exitCode = 1;
});
