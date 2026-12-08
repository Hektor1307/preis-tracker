// Baut das Prüfprogramm für den Mac als einzelne Datei (dist/mac/agent.mjs). Die App liefert es aus;
// der Mac lädt es höchstens einmal täglich neu (automatische Aktualisierung).
import { build } from 'esbuild';
await build({
  entryPoints: ['src/engine/main.ts'],
  outfile: 'dist/mac/agent.mjs',
  bundle: true,
  platform: 'node',
  target: 'node22',
  format: 'esm',
  minify: false,
  legalComments: 'none',
  banner: { js: '// preis-tracker-mac-agent – Prüfprogramm für den Mac (automatisch gebaut, nicht von Hand ändern)\nimport { createRequire as __cr } from "node:module"; const require = __cr(import.meta.url);' },
});
console.log('dist/mac/agent.mjs gebaut');
