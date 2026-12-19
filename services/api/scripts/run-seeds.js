import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { db } from '../src/db.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const seedsDir = path.resolve(__dirname, '../seeds');

async function main() {
  const entries = await fs.readdir(seedsDir);
  const seedFiles = entries.filter((name) => name.endsWith('.js') || name.endsWith('.mjs')).sort();

  if (seedFiles.length === 0) {
    console.warn('No seed files found in services/api/seeds; skipping.');
    return;
  }

  const [executed] = await db.seed.run();
  console.warn(`Executed ${executed.length} seed file(s).`);
}

main()
  .catch((err) => {
    console.error('Seed failed:', err);
    process.exitCode = 1;
  })
  .finally(() => db.destroy());
