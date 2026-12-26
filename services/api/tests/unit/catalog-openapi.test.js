import { describe, expect, it } from 'vitest';
import { buildOpenApiDocument, openApiDocument } from '../../src/docs/openapi.js';

const HTTP_METHODS = new Set(['get', 'post', 'put', 'patch', 'delete', 'options', 'head', 'trace']);

const CATALOG_API_OPERATIONS = [
  ['get', '/api/v1/genres'],
  ['post', '/api/v1/genres'],
  ['patch', '/api/v1/genres/{id}'],
  ['delete', '/api/v1/genres/{id}'],

  ['get', '/api/v1/movies'],
  ['get', '/api/v1/movies/{id}'],
  ['post', '/api/v1/movies'],
  ['patch', '/api/v1/movies/{id}'],
  ['delete', '/api/v1/movies/{id}'],
  ['get', '/api/v1/search/suggestions'],

  ['get', '/api/v1/cinemas'],
  ['get', '/api/v1/cinemas/{id}'],
  ['post', '/api/v1/cinemas'],
  ['patch', '/api/v1/cinemas/{id}'],
  ['delete', '/api/v1/cinemas/{id}'],

  ['get', '/api/v1/cinemas/{cinemaId}/rooms'],
  ['post', '/api/v1/cinemas/{cinemaId}/rooms'],
  ['get', '/api/v1/rooms/{id}'],
  ['patch', '/api/v1/rooms/{id}'],
  ['delete', '/api/v1/rooms/{id}'],
  ['put', '/api/v1/rooms/{id}/seats'],

  ['get', '/api/v1/showtimes'],
  ['get', '/api/v1/showtimes/{id}'],
  ['post', '/api/v1/showtimes'],
  ['patch', '/api/v1/showtimes/{id}'],
  ['patch', '/api/v1/showtimes/{id}/status'],
  ['delete', '/api/v1/showtimes/{id}'],

  ['get', '/api/v1/price-rules'],
  ['post', '/api/v1/price-rules'],
  ['patch', '/api/v1/price-rules/{id}'],
  ['delete', '/api/v1/price-rules/{id}'],

  ['get', '/api/v1/combos'],
  ['post', '/api/v1/combos'],
  ['patch', '/api/v1/combos/{id}'],
  ['delete', '/api/v1/combos/{id}'],
];

const SSR_OPERATION = ['get', '/share/movies/{id}'];
const ALL_CATALOG_OPERATIONS = [...CATALOG_API_OPERATIONS, SSR_OPERATION];

const PUBLIC_CATALOG_KEYS = new Set([
  'GET /api/v1/genres',
  'GET /api/v1/movies',
  'GET /api/v1/movies/{id}',
  'GET /api/v1/search/suggestions',
  'GET /api/v1/cinemas',
  'GET /api/v1/cinemas/{id}',
  'GET /api/v1/combos',
  'GET /share/movies/{id}',
]);

const OPTIONAL_AUTH_CATALOG_KEYS = new Set(['GET /api/v1/showtimes', 'GET /api/v1/showtimes/{id}']);

function getOperation(doc, method, path) {
  return doc.paths?.[path]?.[method];
}

function listAllOperations(doc) {
  const results = [];
  for (const [path, pathItem] of Object.entries(doc.paths ?? {})) {
    for (const [method, operation] of Object.entries(pathItem ?? {})) {
      if (HTTP_METHODS.has(method)) {
        results.push({ method, path, operation });
      }
    }
  }
  return results;
}

describe('Core default OpenAPI document with Catalog integration', () => {
  it('builds a valid OpenAPI 3.1 document with unique operationIds and defined security', () => {
    const doc = buildOpenApiDocument();

    expect(doc.openapi).toMatch(/^3\.1\./);
    expect(doc.info?.title).toBeTruthy();
    expect(doc.info?.version).toBeTruthy();
    expect(Object.keys(doc.paths ?? {}).length).toBeGreaterThan(0);

    const definedSchemes = new Set(Object.keys(doc.components?.securitySchemes ?? {}));
    const operationIds = new Set();

    for (const { method, path, operation } of listAllOperations(doc)) {
      const label = `${method.toUpperCase()} ${path}`;

      expect(
        Object.keys(operation.responses ?? {}).length,
        `${label}: missing responses`,
      ).toBeGreaterThan(0);
      expect(typeof operation.operationId, `${label}: missing operationId`).toBe('string');
      expect(operation.operationId.length, `${label}: empty operationId`).toBeGreaterThan(0);
      expect(
        operationIds.has(operation.operationId),
        `duplicate operationId: ${operation.operationId}`,
      ).toBe(false);
      operationIds.add(operation.operationId);

      for (const requirement of operation.security ?? []) {
        for (const schemeName of Object.keys(requirement)) {
          expect(
            definedSchemes.has(schemeName),
            `${label}: undefined security scheme ${schemeName}`,
          ).toBe(true);
        }
      }
    }
  });

  it('includes all expected Catalog API method/path pairs plus the SSR share route', () => {
    for (const [method, path] of ALL_CATALOG_OPERATIONS) {
      const label = `${method.toUpperCase()} ${path}`;
      const operation = getOperation(openApiDocument, method, path);

      expect(operation, `missing ${label}`).toBeDefined();
      expect(typeof operation.operationId, `${label}: missing operationId`).toBe('string');
      expect(typeof operation.summary, `${label}: missing summary`).toBe('string');
      expect(
        Object.keys(operation.responses ?? {}).length,
        `${label}: missing responses`,
      ).toBeGreaterThan(0);
    }
  });

  it('shares the single Auth BearerAuth scheme across Auth and protected/optional Catalog operations', () => {
    const schemes = openApiDocument.components?.securitySchemes ?? {};
    const httpBearerSchemes = Object.entries(schemes).filter(
      ([, scheme]) => scheme?.type === 'http' && scheme?.scheme === 'bearer',
    );

    expect(httpBearerSchemes).toEqual([
      [
        'BearerAuth',
        {
          type: 'http',
          scheme: 'bearer',
          bearerFormat: 'JWT',
        },
      ],
    ]);
    expect(schemes.bearerAuth).toBeUndefined();

    const authProtected = getOperation(openApiDocument, 'post', '/api/v1/auth/change-password');
    expect(authProtected?.security).toEqual([{ BearerAuth: [] }]);

    for (const [method, path] of ALL_CATALOG_OPERATIONS) {
      const key = `${method.toUpperCase()} ${path}`;
      const operation = getOperation(openApiDocument, method, path);

      if (PUBLIC_CATALOG_KEYS.has(key)) {
        expect(operation.security, `${key} should be public`).toEqual([]);
      } else if (OPTIONAL_AUTH_CATALOG_KEYS.has(key)) {
        expect(operation.security, `${key} should preserve anonymous or BearerAuth`).toHaveLength(
          2,
        );
        expect(operation.security, `${key} should allow anonymous or BearerAuth`).toEqual(
          expect.arrayContaining([{}, { BearerAuth: [] }]),
        );
      } else {
        expect(operation.security, `${key} should require BearerAuth`).toEqual([
          { BearerAuth: [] },
        ]);
      }
    }
  });

  it('exposes the SSR movie share page outside /api/v1 with text/html responses', () => {
    expect(openApiDocument.paths?.['/api/v1/share/movies/{id}']).toBeUndefined();

    const [method, path] = SSR_OPERATION;
    const shareOperation = getOperation(openApiDocument, method, path);

    expect(shareOperation).toBeDefined();
    expect(shareOperation.security).toEqual([]);
    expect(shareOperation.parameters).toContainEqual(
      expect.objectContaining({ name: 'id', in: 'path', required: true }),
    );

    for (const status of ['200', '404', '422', '500']) {
      expect(shareOperation.responses?.[status]?.content?.['text/html']).toBeDefined();
    }
  });
});
