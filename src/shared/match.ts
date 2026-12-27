// Nachvollziehbare Bewertung der Produktübereinstimmung.
// Grundsatz: lieber ein echtes Angebot verpassen, als ein falsches Produkt als Tiefstpreis melden.

import type { MatchResult } from './types';
import { colorGroup, materialGroup, modelNumbers, normGtin, normId, normSize, normText, sizeInSku, tokens } from './normalize';

export interface MatchTarget {
  brand: string | null;
  name: string;
  model: string | null;
  mpn: string | null;
  sku: string | null;
  gtin: string | null;
  alt_names: string[];
  variant: {
    size: string | null;
    color: string | null;
    color_code: string | null;
    material: string | null;
    fit: string | null;
    gtin: string | null;
    mpn: string | null;
  };
}

export interface MatchCandidate {
  title: string | null;
  brand: string | null;
  gtin: string | null;
  mpn: string | null;
  sku: string | null;
  color: string | null;
  size: string | null;
  material: string | null;
  url?: string | null;
  confirmed_by_user?: boolean;
}

/** Begriffe, die auf Zubehör, Fälschungen oder irreführende Treffer hinweisen. */
const SUSPICIOUS_TERMS: { re: RegExp; text: string }[] = [
  { re: /\b(replik|replica|replika|fake|imitat|nachbildung|nachgemacht|dupe|inspired by|inspiriert von|style wie|aaa quality|1:1|mirror quality)\b/, text: 'Hinweis auf Replikat oder Fälschung' },
  { re: /\b(huelle|case for|cover for|schutzhuelle|schutzfolie|displayschutz|panzerglas|screen protector|ladekabel fuer|ersatzteil|ersatz|replacement|ersatzarmband|ersatzband|ersatzpolster|staubbeutel|dust ?bag only|nur karton|leerkarton|originalverpackung ohne|attrappe|dummy|aufkleber|sticker|skin fuer)\b/, text: 'Hinweis auf Zubehör oder Ersatzteil statt Hauptprodukt' },
  { re: /\b(kompatibel mit|compatible with|passend fuer|geeignet fuer|fits)\b/, text: 'Hinweis auf kompatibles Fremdprodukt' },
  { re: /\b(gebraucht|used|pre owned|preowned|second hand|secondhand|vintage|getragen|defekt|for parts|bastler)\b/, text: 'Hinweis auf gebrauchte oder defekte Ware' },
];

const EDITION_WORDS = ['pro', 'max', 'mini', 'plus', 'ultra', 'lite', 'air'];

function contains(hay: string, needle: string): boolean {
  return needle.length > 0 && (` ${hay} `).includes(` ${needle} `);
}

export function scoreMatch(target: MatchTarget, cand: MatchCandidate): MatchResult {
  const reasons: { points: number; text: string }[] = [];
  let score = 0;
  const reject = (text: string): MatchResult => ({ score: 0, level: 'kein_treffer', reasons: [...reasons, { points: 0, text }], hard_reject: text });

  const targetTitle = normText([target.name, target.model].filter(Boolean).join(' '));
  const altTitles = target.alt_names.map(normText).filter(Boolean);
  let candTitle = normText(cand.title);
  // Größenangaben aus dem Titel entfernen, damit sie nicht als Modellnummer gelten
  if (cand.size) candTitle = candTitle.replace(new RegExp(`\\b${normText(cand.size)}\\b`, 'g'), ' ').replace(/\s+/g, ' ').trim();

  if (cand.confirmed_by_user) { score += 40; reasons.push({ points: 40, text: 'Von Ihnen als exakt passendes Produkt bestätigt' }); }

  // 1. Verdächtige Begriffe (nur wenn sie nicht schon im gesuchten Produktnamen vorkommen)
  for (const s of SUSPICIOUS_TERMS) {
    const m = s.re.exec(candTitle);
    if (m && !s.re.test(targetTitle) && !altTitles.some((a) => s.re.test(a))) return reject(`${s.text} („${m[0]}“)`);
  }

  // 2. Marke
  const tBrand = canonicalBrand(normText(target.brand));
  const cBrand = canonicalBrand(normText(cand.brand));
  if (tBrand) {
    const brandInTitle = brandAliases(tBrand).some((b) => contains(candTitle, b) || b.split(' ').every((t) => contains(candTitle, t)));
    if (cBrand && cBrand !== tBrand && !cBrand.includes(tBrand) && !tBrand.includes(cBrand)) return reject(`Andere Marke („${cand.brand}“)`);
    if (cBrand || brandInTitle) { score += 10; reasons.push({ points: 10, text: 'Marke stimmt überein' }); }
    else { reasons.push({ points: 0, text: 'Marke auf der Seite nicht angegeben' }); }
  }

  // 3. GTIN/EAN
  let idMatch = false;
  const tVariantGtin = normGtin(target.variant.gtin);
  const tProductGtin = normGtin(target.gtin);
  const cGtin = normGtin(cand.gtin);
  if (cGtin && (tVariantGtin || tProductGtin)) {
    if (tVariantGtin && cGtin === tVariantGtin) { score += 50; idMatch = true; reasons.push({ points: 50, text: 'GTIN/EAN der gewünschten Variante identisch' }); }
    else if (!tVariantGtin && cGtin === tProductGtin) { score += 45; idMatch = true; reasons.push({ points: 45, text: 'GTIN/EAN identisch' }); }
    else if (tVariantGtin && cGtin === tProductGtin && tVariantGtin !== tProductGtin) return reject('GTIN gehört zu einer anderen Variante');
    else return reject(`Abweichende GTIN/EAN (${cand.gtin})`);
  }

  // 4. Herstellerartikelnummer / SKU
  const tIds = [target.variant.mpn, target.mpn, target.sku].map(normId).filter((x): x is string => !!x);
  const cMpn = normId(cand.mpn);
  const cIds = [cand.mpn, cand.sku].map(normId).filter((x): x is string => !!x);
  const idEq = (a: string, b: string) => a === b || (a.length >= 6 && b.length >= 6 && (a.includes(b) || b.includes(a)));
  if (tIds.length && cIds.length) {
    if (tIds.some((t) => cIds.some((c) => idEq(t, c)))) { score += 40; idMatch = true; reasons.push({ points: 40, text: 'Herstellerartikelnummer/SKU identisch' }); }
    else if (cMpn && normId(target.mpn) && !idEq(cMpn, normId(target.mpn)!) && !normId(target.variant.mpn)) return reject(`Abweichende Herstellerartikelnummer (${cand.mpn})`);
  }
  // Artikelnummer im Titel/URL
  if (!idMatch && tIds.length) {
    const hay = `${(cand.title ?? '').toUpperCase().replace(/[^A-Z0-9]/g, '')} ${(cand.url ?? '').toUpperCase().replace(/[^A-Z0-9]/g, '')}`;
    const hit = tIds.find((t) => t.length >= 6 && hay.includes(t));
    if (hit) { score += 30; idMatch = true; reasons.push({ points: 30, text: 'Herstellerartikelnummer im Angebotstitel/Link gefunden' }); }
  }

  // 5. Titelähnlichkeit
  const tTok = tokens([target.name, target.model].filter(Boolean).join(' ')).filter((t) => t !== tBrand);
  const cTokSet = new Set(tokens(candTitle));
  let coverage = tTok.length ? tTok.filter((t) => cTokSet.has(t)).length / tTok.length : 0;
  for (const a of target.alt_names) {
    const at = tokens(a);
    if (at.length) coverage = Math.max(coverage, at.filter((t) => cTokSet.has(t)).length / at.length);
  }
  const titlePts = Math.round(coverage * 20);
  score += titlePts;
  reasons.push({ points: titlePts, text: `Produktname zu ${Math.round(coverage * 100)} % übereinstimmend` });

  // 6. Modell-/Generationsnummern und Editionsbezeichnungen
  if (cand.title) {
    const tn = new Set(modelNumbers(targetTitle));
    const cn = new Set(modelNumbers(candTitle));
    const extraInCand = [...cn].filter((n) => !tn.has(n));
    const missingInCand = [...tn].filter((n) => !cn.has(n));
    if (tn.size && cn.size && extraInCand.length && missingInCand.length) return reject(`Abweichende Modell-/Generationsangabe (${extraInCand.join(', ')} statt ${missingInCand.join(', ')})`);
    for (const w of EDITION_WORDS) {
      const inT = contains(targetTitle, w);
      const inC = contains(candTitle, w);
      if (inT !== inC && (inC || cTokSet.size > 2)) {
        if (inC && !inT) return reject(`Andere Ausführung („${w}“ im Angebot, nicht im gesuchten Produkt)`);
        if (inT && !inC && !idMatch) return reject(`Ausführung „${w}“ fehlt im Angebot`);
      }
    }
  }

  // 7. Variantenmerkmale
  let variantConfirmed = true;
  const want = target.variant;
  if (want.color || want.color_code) {
    const cg = colorGroup(cand.color);
    const tg = colorGroup(want.color);
    const titleColor = colorGroup(cand.title);
    const tCode = normId(want.color_code);
    const cCodeHit = tCode ? `${(cand.color ?? '').toUpperCase()} ${(cand.title ?? '').toUpperCase()} ${(cand.url ?? '').toUpperCase()}`.replace(/[^A-Z0-9 ]/g, '').includes(tCode) : false;
    if (cCodeHit) { score += 10; reasons.push({ points: 10, text: 'Farbcode stimmt überein' }); }
    else if (cand.color && want.color && sameColorName(cand.color, want.color)) { score += 10; reasons.push({ points: 10, text: 'Farbe stimmt überein' }); }
    else if (cand.color && tg && cg && cg !== tg) return reject(`Andere Farbe („${cand.color}“)`);
    else if (cand.color && normText(cand.color) === normText(want.color)) { score += 10; reasons.push({ points: 10, text: 'Farbe stimmt überein' }); }
    else if (cg && tg && cg === tg) { score += 8; reasons.push({ points: 8, text: 'Farbe stimmt überein (Farbgruppe)' }); }
    else if (!cand.color && titleColor && tg && titleColor !== tg) return reject('Andere Farbe im Angebotstitel');
    else if (!cand.color && titleColor && tg && titleColor === tg) { score += 5; reasons.push({ points: 5, text: 'Farbe im Titel genannt' }); }
    else if (!idMatch || !tVariantGtin) { variantConfirmed = false; reasons.push({ points: 0, text: 'Farbe nicht eindeutig bestätigt' }); }
  }
  if (want.size) {
    const cs = normSize(cand.size);
    const ts = normSize(want.size);
    if (cs && ts && cs !== ts) return reject(`Andere Größe („${cand.size}“)`);
    if (cs && ts && cs === ts) { score += 10; reasons.push({ points: 10, text: 'Größe stimmt überein' }); }
    else if (!cs && sizeInSku(cand.sku, want.size)) { score += 10; reasons.push({ points: 10, text: 'Größe stimmt überein (laut Artikelnummer der Variante)' }); }
    else if (!(idMatch && tVariantGtin)) { variantConfirmed = false; reasons.push({ points: 0, text: 'Größe nicht eindeutig bestätigt' }); }
  }
  if (want.material && cand.material) {
    const a = normText(want.material); const b = normText(cand.material);
    const sameGroup = !!materialGroup(want.material) && materialGroup(want.material) === materialGroup(cand.material);
    if (a && b && !a.includes(b) && !b.includes(a) && !sameGroup) return reject(`Anderes Material („${cand.material}“)`);
  }
  if (want.fit && cand.title) {
    const fits = ['slim', 'regular', 'relaxed', 'oversized', 'skinny', 'straight', 'loose', 'tapered', 'wide'];
    const wf = fits.find((f) => contains(normText(want.fit), f));
    const cf = fits.find((f) => contains(candTitle, f));
    if (wf && cf && wf !== cf) return reject(`Andere Passform („${cf}“)`);
  }

  score = Math.max(0, Math.min(100, score));
  const strongId = idMatch || !!cand.confirmed_by_user;
  let level: MatchResult['level'];
  if (score >= 70 && strongId && variantConfirmed) level = 'sicher';
  else if (score >= 45) level = 'unsicher';
  else level = 'kein_treffer';
  if (level !== 'sicher' && score >= 70) {
    reasons.push({ points: 0, text: !strongId ? 'Keine übereinstimmende Produktkennung (GTIN/Artikelnummer) – nur unbestätigter Treffer' : 'Variante nicht bestätigt – nur unbestätigter Treffer' });
  }
  return { score, level, reasons };
}

/**
 * Marken, die unter mehreren Namen verkauft werden. Händler schreiben z. B. „Saint Laurent“,
 * während die Marke als „YSL“ oder „Yves Saint Laurent“ angelegt ist.
 */
const BRAND_ALIASES: string[][] = [
  ['saint laurent', 'yves saint laurent', 'ysl', 'saint laurent paris'],
  ['ralph lauren', 'polo ralph lauren', 'lauren ralph lauren', 'polo by ralph lauren', 'rlx ralph lauren'],
  ['adidas', 'adidas originals', 'adidas performance', 'adidas sportswear'],
  ['new balance', 'nb'],
  ['new era', 'new era cap'],
];

export function canonicalBrand(b: string): string {
  if (!b) return b;
  // ohne Leerzeichen vergleichen: „SaintLaurent“ = „Saint Laurent“
  const flat = b.replace(/ /g, '');
  const hit = BRAND_ALIASES.find((list) => list.some((x) => x.replace(/ /g, '') === flat));
  return hit ? hit[0] : b;
}

export function brandAliases(canon: string): string[] {
  return BRAND_ALIASES.find((list) => list[0] === canon) ?? [canon];
}

/** Gleicher Farbname, auch wenn ein Händler mehr Farben nennt (z. B. „classic stone/offwhite“ zu „Classic Stone“). */
function sameColorName(a: string, b: string): boolean {
  const x = normText(a); const y = normText(b);
  if (!x || !y) return false;
  return x === y || (y.length >= 4 && ` ${x} `.includes(` ${y} `)) || (x.length >= 4 && ` ${y} `.includes(` ${x} `));
}
