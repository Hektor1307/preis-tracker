// Normalisierung von Texten und Kennungen für den Produktvergleich.

export function normId(s: string | null | undefined): string | null {
  if (!s) return null;
  const n = s.toUpperCase().replace(/[^A-Z0-9]/g, '');
  return n.length >= 3 ? n : null;
}

/** GTIN auf 14 Stellen normalisieren (EAN-13, UPC-12 und GTIN-14 werden vergleichbar). */
export function normGtin(s: string | null | undefined): string | null {
  if (!s) return null;
  const d = s.replace(/\D/g, '');
  if (d.length < 8 || d.length > 14) return null;
  return d.padStart(14, '0');
}

export function isValidGtin(s: string): boolean {
  const d = s.replace(/\D/g, '');
  if (![8, 12, 13, 14].includes(d.length)) return false;
  const digits = d.split('').map(Number);
  const check = digits.pop()!;
  let sum = 0;
  digits.reverse().forEach((v, i) => { sum += v * (i % 2 === 0 ? 3 : 1); });
  return (10 - (sum % 10)) % 10 === check;
}

const UMLAUT: Record<string, string> = { ä: 'ae', ö: 'oe', ü: 'ue', ß: 'ss', é: 'e', è: 'e', ê: 'e', á: 'a', à: 'a', â: 'a', ó: 'o', ò: 'o', ô: 'o', í: 'i', ì: 'i', ñ: 'n', ç: 'c' };

export function normText(s: string | null | undefined): string {
  if (!s) return '';
  return s.toLowerCase().replace(/[äöüßéèêáàâóòôíìñç]/g, (c) => UMLAUT[c] ?? c).replace(/[^a-z0-9]+/g, ' ').trim();
}

export function tokens(s: string | null | undefined): string[] {
  return normText(s).split(' ').filter((t) => t.length >= 2);
}

/** Farbsynonyme (deutsch/englisch/italienisch/französisch) auf eine Grundfarbe abbilden. */
const COLOR_GROUPS: Record<string, string[]> = {
  schwarz: ['schwarz', 'black', 'nero', 'noir', 'negro', 'jet black', 'onyx'],
  weiss: ['weiss', 'white', 'bianco', 'blanc', 'blanco', 'off white', 'offwhite', 'ivory', 'elfenbein', 'creme', 'cream'],
  grau: ['grau', 'grey', 'gray', 'grigio', 'gris', 'anthrazit', 'anthracite', 'charcoal', 'space grey', 'space gray', 'graphite'],
  silber: ['silber', 'silver', 'argento', 'argent'],
  gold: ['gold', 'oro', 'or', 'golden'],
  blau: ['blau', 'blue', 'blu', 'bleu', 'azul', 'navy', 'marine', 'dunkelblau', 'hellblau', 'cobalt', 'denim'],
  rot: ['rot', 'red', 'rosso', 'rouge', 'rojo', 'bordeaux', 'burgundy', 'weinrot'],
  gruen: ['gruen', 'green', 'verde', 'vert', 'olive', 'oliv', 'khaki', 'mint'],
  braun: ['braun', 'brown', 'marrone', 'marron', 'cognac', 'tan', 'camel', 'chocolate', 'mocha', 'havana'],
  beige: ['beige', 'sand', 'taupe', 'nude', 'stone', 'ecru'],
  rosa: ['rosa', 'pink', 'rose', 'blush'],
  lila: ['lila', 'violett', 'purple', 'viola', 'violet', 'lavender', 'flieder'],
  gelb: ['gelb', 'yellow', 'giallo', 'jaune', 'amarillo'],
  orange: ['orange', 'arancione'],
};

export function colorGroup(s: string | null | undefined): string | null {
  const n = normText(s);
  if (!n) return null;
  for (const [g, list] of Object.entries(COLOR_GROUPS)) {
    for (const c of list) if (n === c || n.split(' ').includes(c) || (c.includes(' ') && n.includes(c))) return g;
  }
  return null;
}

/** Größen normalisieren: "EU 42", "42 EU", "Gr. 42" -> "42"; "M", "Medium" -> "M"; "90 cm" -> "90" */
/**
 * Steht die gewünschte (Zahlen-)Größe als eigener Teil in der Artikelnummer, z. B. „864585BOO0E1000-85“ oder „…-85_cm“?
 * Nur für Zahlengrößen mit 2–3 Stellen; liefert true oder null (unbekannt), nie „falsch“.
 */
export function sizeInSku(sku: string | null | undefined, wantSize: string | null | undefined): true | null {
  const ts = normSize(wantSize);
  if (!sku || !ts || !/^\d{2,3}$/.test(ts)) return null;
  const parts = sku.toUpperCase().split(/[^A-Z0-9]+/).filter(Boolean);
  return parts.slice(1).some((p) => p === ts || p === `${ts}CM`) ? true : null;
}

const MATERIAL_GROUPS: [string, RegExp][] = [
  ['leder', /leder|leather|calfskin|calf|kalb|cowhide|rind|nappa|vachette|pelle|cuir/],
  ['baumwolle', /baumwolle|cotton|coton|cotone/],
  ['wolle', /wolle|wool|merino|laine|lana/],
];
/** Materialgruppe (z. B. „Glattleder“ und „calfskin leather“ sind beide Leder). */
export function materialGroup(s: string | null | undefined): string | null {
  const t = (s ?? '').toLowerCase();
  for (const [g, re] of MATERIAL_GROUPS) if (re.test(t)) return g;
  return null;
}

export function normSize(s: string | null | undefined): string | null {
  if (!s) return null;
  let n = s.toUpperCase().replace(/GRÖSSE|GROESSE|GR\.|SIZE|TAILLE|EU|IT|FR|DE|CM|MM/g, ' ').replace(/,/g, '.').replace(/\s+/g, ' ').trim();
  const words: Record<string, string> = { 'EXTRA SMALL': 'XS', SMALL: 'S', MEDIUM: 'M', LARGE: 'L', 'EXTRA LARGE': 'XL' };
  if (words[n]) n = words[n];
  n = n.replace(/\s+/g, '');
  return n || null;
}

/** Zahlen in Modellbezeichnungen (Generation, Modellnummer), z. B. "AirPods Pro 2" -> ["2"] */
export function modelNumbers(s: string | null | undefined): string[] {
  const t = normText(s);
  const m = t.match(/\b(?:gen(?:eration)?\s*)?(\d{1,4}(?:th|nd|rd|st)?)\b/g) ?? [];
  return m.map((x) => x.replace(/\D/g, '')).filter((x) => x.length > 0 && x.length <= 4);
}
