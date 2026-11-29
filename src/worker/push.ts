// Web Push nach RFC 8030 (Protokoll), RFC 8291 (Verschlüsselung aes128gcm) und RFC 8292 (VAPID).
// Läuft vollständig mit Web Crypto – keine externen Dienste außer den Push-Servern der Browserhersteller.
import { b64urlDecode, b64urlEncode, concatBytes, enc, type Bytes } from './util';

export interface PushSubscriptionKeys { endpoint: string; p256dh: string; auth: string }
export interface VapidKeys { publicKey: string; privateKey: string; subject: string }

async function hkdf(salt: Bytes, ikm: Bytes, info: Bytes, length: number): Promise<Bytes> {
  const key = await crypto.subtle.importKey('raw', ikm, 'HKDF', false, ['deriveBits']);
  return new Uint8Array(await crypto.subtle.deriveBits({ name: 'HKDF', hash: 'SHA-256', salt, info }, key, length * 8));
}

/** Verschlüsselt eine Nachricht für ein Push-Abonnement (aes128gcm, ein Datensatz). */
export async function encryptPayload(payload: Uint8Array, sub: { p256dh: string; auth: string }, opts?: { salt?: Bytes; asKeyPair?: CryptoKeyPair }): Promise<Bytes> {
  const uaPublic = b64urlDecode(sub.p256dh);
  const authSecret = b64urlDecode(sub.auth);
  if (uaPublic.length !== 65 || authSecret.length < 16) throw new Error('Ungültige Abonnement-Schlüssel');
  const asKeys = opts?.asKeyPair ?? (await crypto.subtle.generateKey({ name: 'ECDH', namedCurve: 'P-256' }, true, ['deriveBits']) as CryptoKeyPair);
  const asPublic = new Uint8Array(await crypto.subtle.exportKey('raw', asKeys.publicKey) as ArrayBuffer);
  const uaKey = await crypto.subtle.importKey('raw', uaPublic, { name: 'ECDH', namedCurve: 'P-256' }, false, []);
  const shared = new Uint8Array(await crypto.subtle.deriveBits({ name: 'ECDH', public: uaKey } as EcdhKeyDeriveParams, asKeys.privateKey, 256));
  const keyInfo = concatBytes(enc.encode('WebPush: info\0'), uaPublic, asPublic);
  const ikm = await hkdf(authSecret, shared, keyInfo, 32);
  const salt = opts?.salt ?? crypto.getRandomValues(new Uint8Array(16));
  const cek = await hkdf(salt, ikm, enc.encode('Content-Encoding: aes128gcm\0'), 16);
  const nonce = await hkdf(salt, ikm, enc.encode('Content-Encoding: nonce\0'), 12);
  const plaintext = concatBytes(payload, new Uint8Array([2]));
  const aesKey = await crypto.subtle.importKey('raw', cek, 'AES-GCM', false, ['encrypt']);
  const ciphertext = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv: nonce }, aesKey, plaintext));
  const rs = new Uint8Array(4);
  new DataView(rs.buffer).setUint32(0, 4096);
  return concatBytes(salt, rs, new Uint8Array([asPublic.length]), asPublic, ciphertext);
}

/** Erzeugt das VAPID-JWT (ES256) für den Push-Server des Endpoints. */
export async function vapidJwt(endpoint: string, keys: VapidKeys, nowSec = Math.floor(Date.now() / 1000)): Promise<string> {
  const aud = new URL(endpoint).origin;
  const header = b64urlEncode(enc.encode(JSON.stringify({ typ: 'JWT', alg: 'ES256' })));
  const claims = b64urlEncode(enc.encode(JSON.stringify({ aud, exp: nowSec + 12 * 3600, sub: keys.subject })));
  const pub = b64urlDecode(keys.publicKey);
  if (pub.length !== 65) throw new Error('VAPID_PUBLIC_KEY ungültig');
  const jwk: JsonWebKey = { kty: 'EC', crv: 'P-256', d: keys.privateKey, x: b64urlEncode(pub.slice(1, 33)), y: b64urlEncode(pub.slice(33, 65)), ext: true };
  const key = await crypto.subtle.importKey('jwk', jwk, { name: 'ECDSA', namedCurve: 'P-256' }, false, ['sign']);
  const sig = await crypto.subtle.sign({ name: 'ECDSA', hash: 'SHA-256' }, key, enc.encode(`${header}.${claims}`));
  return `${header}.${claims}.${b64urlEncode(sig)}`;
}

export interface PushMessage {
  title: string;
  body: string;
  url: string;   // relativer Pfad in der App
  tag?: string;
  appOrigin: string;
}

/** Nutzlast im Format von „Declarative Web Push“ (Safari ab 18.4) – wird auch vom eigenen Service Worker gelesen. */
export function buildPayload(msg: PushMessage): Bytes {
  const navigate = new URL(msg.url, msg.appOrigin).toString();
  return enc.encode(JSON.stringify({
    web_push: 8030,
    notification: { title: msg.title, body: msg.body, navigate, tag: msg.tag, lang: 'de-DE', dir: 'ltr', silent: false },
  }));
}

export interface SendResult { ok: boolean; status: number; gone: boolean; detail: string }

export async function sendPush(sub: PushSubscriptionKeys, msg: PushMessage, keys: VapidKeys): Promise<SendResult> {
  const body = await encryptPayload(buildPayload(msg), sub);
  const jwt = await vapidJwt(sub.endpoint, keys);
  const res = await fetch(sub.endpoint, {
    method: 'POST',
    headers: {
      'Content-Encoding': 'aes128gcm',
      'Content-Type': 'application/octet-stream',
      TTL: String(4 * 86400),
      Urgency: 'high',
      ...(msg.tag ? { Topic: msg.tag.replace(/[^A-Za-z0-9_-]/g, '').slice(0, 32) } : {}),
      Authorization: `vapid t=${jwt}, k=${keys.publicKey}`,
    },
    body,
  });
  const text = res.ok ? '' : (await res.text()).slice(0, 200);
  return { ok: res.ok, status: res.status, gone: res.status === 404 || res.status === 410, detail: text };
}
