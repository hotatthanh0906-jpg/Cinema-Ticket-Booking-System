import { describe, expect, it } from 'vitest';
import { registerPriceRulePaths } from '../../src/modules/catalog/price-rule.openapi.js';
import { registerComboPaths } from '../../src/modules/catalog/combo.openapi.js';
import {
  comboListQuerySchema,
  createComboSchema,
  createPriceRuleSchema,
  idParamsSchema,
  priceRuleListQuerySchema,
  updateComboSchema,
  updatePriceRuleSchema,
} from '../../src/modules/catalog/schema.js';

const RULE_ID = '4a89d6c2-5f12-4c9a-9a43-1d3e6f7a8b90';
const CINEMA_ID = '8b61d915-5d29-40eb-9a22-19b7a317da32';
const COMBO_ID = '7f3a2b10-9c44-4c62-a74d-2e81b6f3d019';
const BEARER = [{ BearerAuth: [] }];

function collectOperations() {
  const operations = [];
  const registry = {
    registerPath(definition) {
      operations.push(definition);
    },
  };
  registerPriceRulePaths(registry);
  registerComboPaths(registry);
  return operations;
}

function findOp(operations, method, path) {
  return operations.find((op) => op.method === method && op.path === path);
}

function responseSchema(op, status) {
  return op.responses[status]?.content?.['application/json']?.schema;
}

describe('pricing and combo OpenAPI registration', () => {
  const operations = collectOperations();

  it('registers exactly 8 unique operations without GET by ID', () => {
    expect(operations).toHaveLength(8);

    const ids = operations.map((op) => op.operationId);
    expect(new Set(ids).size).toBe(8);

    const routes = operations.map((op) => `${op.method.toUpperCase()} ${op.path}`);
    expect(new Set(routes).size).toBe(8);
    expect(routes).toEqual([
      'GET /api/v1/price-rules',
      'POST /api/v1/price-rules',
      'PATCH /api/v1/price-rules/{id}',
      'DELETE /api/v1/price-rules/{id}',
      'GET /api/v1/combos',
      'POST /api/v1/combos',
      'PATCH /api/v1/combos/{id}',
      'DELETE /api/v1/combos/{id}',
    ]);

    expect(findOp(operations, 'get', '/api/v1/price-rules/{id}')).toBeUndefined();
    expect(findOp(operations, 'get', '/api/v1/combos/{id}')).toBeUndefined();
  });

  it('sets public security only on GET /combos and BearerAuth on all other operations', () => {
    for (const op of operations) {
      if (op.method === 'get' && op.path === '/api/v1/combos') {
        expect(op.security).toEqual([]);
      } else {
        expect(op.security).toEqual(BEARER);
      }
      expect(typeof op.summary).toBe('string');
      expect(op.summary.length).toBeGreaterThan(0);
      expect(typeof op.description).toBe('string');
      expect(op.description.length).toBeGreaterThan(0);
    }
  });

  it.each([
    ['get', '/api/v1/price-rules', ['200', '401', '403', '422']],
    ['post', '/api/v1/price-rules', ['201', '401', '403', '409', '422']],
    ['patch', '/api/v1/price-rules/{id}', ['200', '401', '403', '404', '409', '422']],
    ['delete', '/api/v1/price-rules/{id}', ['204', '401', '403', '404', '409', '422']],
    ['get', '/api/v1/combos', ['200', '422']],
    ['post', '/api/v1/combos', ['201', '401', '403', '422']],
    ['patch', '/api/v1/combos/{id}', ['200', '401', '403', '404', '422']],
    ['delete', '/api/v1/combos/{id}', ['204', '401', '403', '404', '409', '422']],
  ])('declares expected status codes for %s %s', (method, path, expectedStatuses) => {
    const op = findOp(operations, method, path);
    expect(op).toBeDefined();
    expect(Object.keys(op.responses).sort()).toEqual([...expectedStatuses].sort());

    for (const [status, response] of Object.entries(op.responses)) {
      expect(typeof response.description).toBe('string');
      expect(response.description.length).toBeGreaterThan(0);
      if (status === '204') {
        expect(response.content).toBeUndefined();
      } else {
        expect(responseSchema(op, status)).toBeDefined();
      }
      if (status === '201') {
        expect(response.headers?.Location?.schema).toEqual({ type: 'string' });
      }
    }
  });

  it('references the exact Zod request schemas from catalog schema.js', () => {
    const listRules = findOp(operations, 'get', '/api/v1/price-rules');
    const createRule = findOp(operations, 'post', '/api/v1/price-rules');
    const updateRule = findOp(operations, 'patch', '/api/v1/price-rules/{id}');
    const deleteRule = findOp(operations, 'delete', '/api/v1/price-rules/{id}');

    expect(listRules.request.query).toBe(priceRuleListQuerySchema);
    expect(createRule.request.body.required).toBe(true);
    expect(createRule.request.body.content['application/json'].schema).toBe(createPriceRuleSchema);
    expect(updateRule.request.params).toBe(idParamsSchema);
    expect(updateRule.request.body.required).toBe(true);
    expect(updateRule.request.body.content['application/json'].schema).toBe(updatePriceRuleSchema);
    expect(deleteRule.request.params).toBe(idParamsSchema);

    const listCombos = findOp(operations, 'get', '/api/v1/combos');
    const createCombo = findOp(operations, 'post', '/api/v1/combos');
    const updateCombo = findOp(operations, 'patch', '/api/v1/combos/{id}');
    const deleteCombo = findOp(operations, 'delete', '/api/v1/combos/{id}');

    expect(listCombos.request.query).toBe(comboListQuerySchema);
    expect(createCombo.request.body.required).toBe(true);
    expect(createCombo.request.body.content['application/json'].schema).toBe(createComboSchema);
    expect(updateCombo.request.params).toBe(idParamsSchema);
    expect(updateCombo.request.body.required).toBe(true);
    expect(updateCombo.request.body.content['application/json'].schema).toBe(updateComboSchema);
    expect(deleteCombo.request.params).toBe(idParamsSchema);
  });

  it('validates success DTOs, pagination envelopes, and error envelopes', () => {
    const rule = {
      id: RULE_ID,
      cinemaId: CINEMA_ID,
      format: '2D',
      seatType: 'standard',
      dayType: 'weekday',
      price: 75000,
    };
    const combo = {
      id: COMBO_ID,
      name: 'Combo 1 người',
      description: '1 bắp lớn và 1 nước ngọt.',
      price: 79000,
      imageUrl: '/images/combos/combo-1.jpg',
      isActive: true,
    };
    const meta = { page: 1, pageSize: 20, total: 1, totalPages: 1 };
    const errorPayload = {
      error: {
        code: 'INVALID_STATE',
        message: 'Giá cho tổ hợp này đã tồn tại.',
        requestId: 'req-1',
        details: [],
      },
    };

    const ruleListSchema = responseSchema(findOp(operations, 'get', '/api/v1/price-rules'), 200);
    const ruleItemSchema = responseSchema(findOp(operations, 'post', '/api/v1/price-rules'), 201);
    const comboListSchema = responseSchema(findOp(operations, 'get', '/api/v1/combos'), 200);
    const comboItemSchema = responseSchema(findOp(operations, 'patch', '/api/v1/combos/{id}'), 200);
    const conflictSchema = responseSchema(findOp(operations, 'post', '/api/v1/price-rules'), 409);

    expect(ruleListSchema.safeParse({ data: [rule], meta }).success).toBe(true);
    expect(ruleItemSchema.safeParse({ data: rule }).success).toBe(true);
    expect(
      ruleItemSchema.safeParse({ data: { ...rule, createdAt: '2026-12-20T00:00:00Z' } }).success,
    ).toBe(false);

    expect(comboListSchema.safeParse({ data: [combo], meta }).success).toBe(true);
    expect(comboItemSchema.safeParse({ data: combo }).success).toBe(true);
    expect(
      comboItemSchema.safeParse({ data: { ...combo, updatedAt: '2026-12-20T00:00:00Z' } }).success,
    ).toBe(false);

    expect(conflictSchema.safeParse(errorPayload).success).toBe(true);
    expect(conflictSchema.safeParse({ error: { code: 'INVALID_STATE' } }).success).toBe(false);
  });
});
