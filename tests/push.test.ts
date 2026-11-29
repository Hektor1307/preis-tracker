import { describe, expect, it } from 'vitest';
import { createECDH, createPublicKey, createVerify, randomBytes } from 'node:crypto';
// @ts-expect-error – http_ece hat keine Typdefinitionen
import ece from 'http_ece';
import { buildPayload, encryptPayload, vapidJwt } from '../src/worker/push';
import { b64urlDecode, b64urlEncode } from '../src/worker/util';

function makeSubscription() {
  const ua = createECDH('prime256v1');
  ua.generateKeys();
  const auth = randomBytes(16);
  return { ua, p256dh: b64urlEncode(ua.getPublicKey()), auth: b64urlEncode(auth), authBuf: auth };
}

describe('Web Push (RFC 8291 / 8292)', () => {
  it('verschlüsselt so, dass ein Standard-Empfänger entschlüsseln kann', async () => {
    const sub = makeSubscription();
    const payload = buildPayload({ title: 'Neuer Tiefstpreis: TESTMARKE Gürtel', body: 'Jetzt 379,00 €', url: '/produkt/p_test', appOrigin: 'https://app.example' });
    const enc = await encryptPayload(payload, sub);
    const dec: Buffer = ece.decrypt(Buffer.from(enc), { version: 'aes128gcm', privateKey: sub.ua, authSecret: sub.authBuf });
    const msg = JSON.parse(dec.toString('utf8'));
    expect(msg.web_push).toBe(8030);
    expect(msg.notification.title).toBe('Neuer Tiefstpreis: TESTMARKE Gürtel');
    expect(msg.notification.navigate).toBe('https://app.example/produkt/p_test');
  });

  it('erzeugt ein gültiges VAPID-JWT (ES256)', async () => {
    const kp = await crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, ['sign', 'verify']);
    const jwk = await crypto.subtle.exportKey('jwk', kp.privateKey);
    const pubRaw = new Uint8Array(await crypto.subtle.exportKey('raw', kp.publicKey));
    const jwt = await vapidJwt('https://web.push.apple.com/abc', { publicKey: b64urlEncode(pubRaw), privateKey: jwk.d!, subject: 'https://app.example' }, 1_800_000_000);
    const [h, c, s] = jwt.split('.');
    const claims = JSON.parse(Buffer.from(b64urlDecode(c)).toString());
    expect(claims).toMatchObject({ aud: 'https://web.push.apple.com', sub: 'https://app.example', exp: 1_800_000_000 + 43200 });
    const ok = await crypto.subtle.verify({ name: 'ECDSA', hash: 'SHA-256' }, kp.publicKey, b64urlDecode(s), new TextEncoder().encode(`${h}.${c}`));
    expect(ok).toBe(true);
    // Gegenprobe mit Node-Krypto (IEEE-P1363-Signaturformat)
    const pub = createPublicKey({ key: { kty: 'EC', crv: 'P-256', x: jwk.x!, y: jwk.y! }, format: 'jwk' });
    expect(createVerify('SHA256').update(`${h}.${c}`).verify({ key: pub, dsaEncoding: 'ieee-p1363' }, Buffer.from(b64urlDecode(s)))).toBe(true);
  });
});
