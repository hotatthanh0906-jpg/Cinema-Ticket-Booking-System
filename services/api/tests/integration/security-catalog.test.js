import { randomUUID } from 'node:crypto';
import request from 'supertest';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { createCatalogTestDb } from '../helpers/catalog-test-db.js';
import { catalogApp } from '../helpers/catalog-app.js';

// Real PostgreSQL and repository; catalogApp supplies the existing role fixture.
// These checks verify query input handling, not the production authentication wiring.
let db;
let trx;
let guest;

beforeAll(() => {
  db = createCatalogTestDb();
});
beforeEach(async () => {
  trx = await db.transaction();
  const [genre] = await trx('genres')
    .insert({ name: `Task 7.5 ${randomUUID()}` })
    .returning('id');
  const admin = request(catalogApp(trx, 'admin'));
  guest = request(catalogApp(trx));
  await admin
    .post('/api/v1/movies')
    .send({
      title: `Task 7.5 ${randomUUID()}`,
      durationMinutes: 100,
      releaseDate: '2026-12-01',
      ageRating: 'P',
      status: 'now_showing',
      genreIds: [genre.id],
    })
    .expect(201);
});
afterEach(async () => {
  await trx?.rollback();
});
afterAll(async () => {
  await db?.destroy();
});

describe('7.5 SQL input and pagination boundaries', () => {
  it('treats a SQL-looking search term as data instead of returning all movies', async () => {
    const response = await guest.get('/api/v1/movies').query({ q: "' OR 1=1 --" }).expect(200);
    expect(response.body.data).toEqual([]);
    expect(response.body.meta.total).toBe(0);
    expect((await trx('movies').count('* as count').first()).count).not.toBe('0');
  });

  it('rejects SQL-looking sort before it reaches the repository', async () => {
    const response = await guest
      .get('/api/v1/movies')
      .query({ sort: 'title:asc; SELECT 1' })
      .expect(422);
    expect(response.body.error.code).toBe('VALIDATION_ERROR');
    expect(response.body.error.details.some((detail) => detail.field.includes('sort'))).toBe(true);
  });

  it('accepts pageSize 100 and rejects 101', async () => {
    const allowed = await guest.get('/api/v1/movies').query({ pageSize: 100 }).expect(200);
    expect(allowed.body.meta.pageSize).toBe(100);
    const rejected = await guest.get('/api/v1/movies').query({ pageSize: 101 }).expect(422);
    expect(rejected.body.error.code).toBe('VALIDATION_ERROR');
  });
});
