// Stellt die Worker-Secrets für das Deployment zusammen (Ausgabe als JSON auf stdout).
// Bereits vorhandene VAPID-Schlüssel und SESSION_SECRET werden NICHT überschrieben,
// damit registrierte Geräte und Anmeldungen gültig bleiben.
// Argumente: <vorhandene Secret-Namen, zeilengetrennt> <JSON frisch erzeugter Werte>
import { createHmac } from 'node:crypto';

const existing = new Set((process.argv[2] ?? '').split(/\s+/).filter(Boolean));
const gen = JSON.parse(process.argv[3] ?? '{}');
const env = process.env;
for (const k of ['APP_PASSWORD', 'DISPATCH_TOKEN', 'APP_URL', 'REPO']) if (!env[k]) { console.error(`${k} fehlt`); process.exit(1); }

const out = {
  APP_PASSWORD: env.APP_PASSWORD,
  // Gemeinsamer Schlüssel mit der Recherche-Engine, abgeleitet aus dem GitHub-Token (siehe recherche.yml)
  ENGINE_TOKEN: createHmac('sha256', env.DISPATCH_TOKEN).update('preis-tracker-engine-v1').digest('base64url'),
  GITHUB_DISPATCH_TOKEN: env.DISPATCH_TOKEN,
  GITHUB_REPO: env.REPO,
  APP_URL: env.APP_URL,
  VAPID_SUBJECT: env.APP_URL,
};
// Suchschlüssel auch in der App hinterlegen: Im Mac-Modus sucht die App stellvertretend für den Mac,
// damit auf dem Mac keine Suchschlüssel gespeichert werden müssen.
for (const k of ['TAVILY_API_KEY', 'EXA_API_KEY', 'SERPAPI_API_KEY']) if (env[k]) out[k] = env[k];
for (const k of ['SESSION_SECRET', 'VAPID_PUBLIC_KEY', 'VAPID_PRIVATE_KEY']) {
  if (!existing.has(k)) out[k] = gen[k];
}
// Beide VAPID-Schlüssel immer als Paar setzen
if (!existing.has('VAPID_PUBLIC_KEY') !== !existing.has('VAPID_PRIVATE_KEY')) { out.VAPID_PUBLIC_KEY = gen.VAPID_PUBLIC_KEY; out.VAPID_PRIVATE_KEY = gen.VAPID_PRIVATE_KEY; }
process.stdout.write(JSON.stringify(out));
