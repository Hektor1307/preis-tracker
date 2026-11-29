// Schutz vor SSRF und unsicheren URLs bei benutzerdefinierten Produktlinks.

const PRIVATE_V4 = [
  [0x00000000, 0xff000000], // 0.0.0.0/8
  [0x0a000000, 0xff000000], // 10/8
  [0x64400000, 0xffc00000], // 100.64/10
  [0x7f000000, 0xff000000], // 127/8
  [0xa9fe0000, 0xffff0000], // 169.254/16
  [0xac100000, 0xfff00000], // 172.16/12
  [0xc0000000, 0xffffff00], // 192.0.0/24
  [0xc0a80000, 0xffff0000], // 192.168/16
  [0xc6120000, 0xfffe0000], // 198.18/15
  [0xe0000000, 0xe0000000], // Multicast + reserviert
];

function ipv4ToInt(ip: string): number | null {
  const p = ip.split('.');
  if (p.length !== 4 || p.some((x) => !/^\d{1,3}$/.test(x) || +x > 255)) return null;
  return ((+p[0] << 24) >>> 0) + (+p[1] << 16) + (+p[2] << 8) + +p[3];
}

export function isPrivateHost(host: string): boolean {
  const h = host.toLowerCase().replace(/^\[|\]$/g, '');
  if (h === 'localhost' || h.endsWith('.localhost') || h.endsWith('.local') || h.endsWith('.internal') || h.endsWith('.lan') || h.endsWith('.home.arpa')) return true;
  const v4 = ipv4ToInt(h);
  if (v4 !== null) return PRIVATE_V4.some(([net, mask]) => ((v4 & mask) >>> 0) === net);
  if (h.includes(':')) return true; // IPv6-Literale grundsätzlich ablehnen
  if (/^\d+$/.test(h) || /^0x[0-9a-f]+$/i.test(h)) return true; // numerische Hostnamen
  if (!h.includes('.')) return true;
  return false;
}

export type UrlCheck = { ok: true; url: URL } | { ok: false; reason: string };

export function checkPublicUrl(input: string): UrlCheck {
  let u: URL;
  try { u = new URL(input.trim()); } catch { return { ok: false, reason: 'Ungültige Adresse' }; }
  if (u.protocol !== 'https:' && u.protocol !== 'http:') return { ok: false, reason: 'Nur http(s)-Adressen sind erlaubt' };
  if (u.username || u.password) return { ok: false, reason: 'Adressen mit Zugangsdaten sind nicht erlaubt' };
  if (u.port && u.port !== '443' && u.port !== '80') return { ok: false, reason: 'Nur Standard-Ports sind erlaubt' };
  if (isPrivateHost(u.hostname)) return { ok: false, reason: 'Interne oder private Adressen sind nicht erlaubt' };
  if (input.length > 2048) return { ok: false, reason: 'Adresse zu lang' };
  u.hash = '';
  return { ok: true, url: u };
}

/** Entfernt typische Tracking-Parameter für stabile, vergleichbare Links. */
export function canonicalizeUrl(input: string): string {
  try {
    const u = new URL(input);
    u.hash = '';
    for (const k of [...u.searchParams.keys()]) {
      if (/^(utm_|gclid|fbclid|msclkid|mc_|_ga|ref$|ref_|affiliate|aff|awc|cjevent|srsltid|spm|trk)/i.test(k)) u.searchParams.delete(k);
    }
    return u.toString();
  } catch { return input; }
}

/** Sichere Darstellung externer Links im Frontend (nur http/https). */
export function safeHref(href: string | null | undefined): string | undefined {
  if (!href) return undefined;
  try { const u = new URL(href); return u.protocol === 'https:' || u.protocol === 'http:' ? u.toString() : undefined; } catch { return undefined; }
}
