#!/usr/bin/env node
/**
 * Script reproducible de ingesta de fuentes lingüísticas abiertas para LingoCore.
 * Fuentes: NGSL 1.2 (CC BY-SA 4.0), CEFR-J (TUFS), ipa-dict/CMUdict, Tatoeba (CC BY 2.0 FR).
 * Uso: node scripts/data/ingest-seed.mjs
 */
import fs from 'node:fs/promises';
import path from 'node:path';

const OUT_DIR = path.resolve(process.cwd(), 'public', 'data', 'seed');

async function main() {
  await fs.mkdir(OUT_DIR, { recursive: true });
  const manifest = {
    generatedAt: new Date().toISOString(),
    sources: [
      {
        name: 'NGSL 1.2 & NGSL-S',
        url: 'https://www.newgeneralservicelist.com/',
        license: 'CC BY-SA 4.0',
      },
      {
        name: 'CEFR-J Vocabulary & Grammar Profiles',
        url: 'https://github.com/openlanguageprofiles/olp-en-cefrj',
        license: 'TUFS Free Research/Commercial with Citation',
      },
      {
        name: 'ipa-dict & CMUdict',
        url: 'https://github.com/open-dict-data/ipa-dict',
        license: 'Open Source (ver LICENSE de cada repositorio)',
      },
      {
        name: 'Tatoeba Sentences',
        url: 'https://tatoeba.org/en/downloads',
        license: 'CC BY 2.0 FR (audios NC/sin licencia excluidos)',
      },
    ],
  };

  await fs.writeFile(
    path.join(OUT_DIR, 'manifest.json'),
    JSON.stringify(manifest, null, 2),
    'utf8'
  );
  console.log('Seed manifest generated at', path.join(OUT_DIR, 'manifest.json'));
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
