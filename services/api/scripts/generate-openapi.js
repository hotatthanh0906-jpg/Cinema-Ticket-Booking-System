import { writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildOpenApiDocument } from '../src/docs/openapi.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const outputPath = path.resolve(__dirname, '../openapi.json');

const document = buildOpenApiDocument();
await writeFile(outputPath, `${JSON.stringify(document, null, 2)}\n`, 'utf8');
process.stdout.write(`Generated ${outputPath}\n`);
