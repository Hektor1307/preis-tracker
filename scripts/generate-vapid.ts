// Erzeugt ein neues Web-Push-Schlüsselpaar (VAPID, P-256) sowie zufällige Geheimnisse.
// Ausgabe als JSON auf stdout; wird vom Workflow „Einrichtung und Deployment“ genutzt.
// Aufruf: npm run vapid            → alle Werte
//         npm run vapid -- --only VAPID_PUBLIC_KEY,VAPID_PRIVATE_KEY
import { generateKeyPairSync, randomBytes } from 'node:crypto';

function b64url(buf: Buffer): string { return buf.toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, ''); }

const { privateKey } = generateKeyPairSync('ec', { namedCurve: 'prime256v1' });
const jwk = privateKey.export({ format: 'jwk' }) as { d: string; x: string; y: string };
const pub = Buffer.concat([Buffer.from([4]), Buffer.from(jwk.x, 'base64url'), Buffer.from(jwk.y, 'base64url')]);

const all: Record<string, string> = {
  VAPID_PUBLIC_KEY: b64url(pub),
  VAPID_PRIVATE_KEY: jwk.d,
  SESSION_SECRET: b64url(randomBytes(32)),
  ENGINE_TOKEN: b64url(randomBytes(32)),
};
const i = process.argv.indexOf('--only');
const only = i >= 0 ? process.argv[i + 1].split(',') : Object.keys(all);
process.stdout.write(JSON.stringify(Object.fromEntries(only.map((k) => [k, all[k]]))));
