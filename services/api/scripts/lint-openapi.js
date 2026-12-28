import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const inputPath = path.resolve(__dirname, '../openapi.json');

const raw = await readFile(inputPath, 'utf8');
const doc = JSON.parse(raw);

const errors = [];
if (!doc.openapi || !String(doc.openapi).startsWith('3.1.')) {
  errors.push(`Trường openapi phải là 3.1.x (nhận được: ${doc.openapi})`);
}
if (!doc.info?.title || !doc.info?.version) {
  errors.push('Thiếu info.title hoặc info.version');
}
if (!doc.paths || typeof doc.paths !== 'object' || Object.keys(doc.paths).length === 0) {
  errors.push('Thiếu hoặc rỗng paths');
}

const operationIds = new Set();
for (const [routePath, methods] of Object.entries(doc.paths ?? {})) {
  for (const [method, operation] of Object.entries(methods ?? {})) {
    if (!operation?.responses || Object.keys(operation.responses).length === 0) {
      errors.push(`${method.toUpperCase()} ${routePath}: thiếu responses`);
    }
    if (operation?.operationId) {
      if (operationIds.has(operation.operationId)) {
        errors.push(`Trùng operationId: ${operation.operationId}`);
      }
      operationIds.add(operation.operationId);
    }
  }
}

if (errors.length > 0) {
  console.error('OpenAPI lint failed:');
  for (const error of errors) console.error(`- ${error}`);
  process.exit(1);
}

process.stdout.write(
  `OpenAPI lint OK: ${Object.keys(doc.paths).length} paths, ${operationIds.size} operations\n`,
);
