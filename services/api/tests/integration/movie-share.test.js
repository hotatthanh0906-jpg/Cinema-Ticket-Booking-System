import { randomUUID } from 'node:crypto';
import pino from 'pino';
import request from 'supertest';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { createApp } from '../../src/app.js';
import { createCatalogTestDb } from '../helpers/catalog-test-db.js';
import {
  decodeHtml,
  getAnchorHrefs,
  getLinkHref,
  getMetaContent,
  hasLiveEventAttribute,
} from '../helpers/movie-share-html.js';

const WEB_ORIGIN = 'https://cinema.example';
const SILENT_LOGGER = pino({ level: 'silent' });

let db;
let trx;
let client;

function createSpyDb() {
  const spyDb = vi.fn(() => {
    throw new Error('Unexpected database query');
  });
  spyDb.raw = vi.fn(() => {
    throw new Error('Unexpected database raw query');
  });
  return spyDb;
}

function createFailingDb(errorMessage) {
  const query = {
    where: () => query,
    leftJoin: () => query,
    groupBy: () => query,
    select: () => query,
    first: () => Promise.reject(new Error(errorMessage)),
  };
  return Object.assign(() => query, {
    raw: () => 'raw',
  });
}

async function seedMovie(overrides = {}, genreNames = ['Hành động', 'Phiêu lưu']) {
  const uniqueSuffix = randomUUID().slice(0, 8);
  const genres = await trx('genres')
    .insert(genreNames.map((name) => ({ name: `${name} ${uniqueSuffix}` })))
    .returning(['id', 'name']);

  const [movie] = await trx('movies')
    .insert({
      title: `Đêm Trắng ${uniqueSuffix}`,
      titleSearch: `dem trang ${uniqueSuffix}`,
      originalTitle: 'White Night',
      synopsis: 'Một hành trình vượt thời gian đầy cảm xúc.',
      durationMinutes: 118,
      releaseDate: '2026-08-20',
      ageRating: 'T13',
      status: 'now_showing',
      posterUrl: '/posters/dem-trang.jpg',
      trailerUrl: 'https://video.example/dem-trang',
      ...overrides,
    })
    .returning('id');

  if (genres.length > 0) {
    await trx('movie_genres').insert(
      genres.map((genre) => ({ movieId: movie.id, genreId: genre.id })),
    );
  }

  return { id: movie.id, genres };
}

beforeAll(() => {
  db = createCatalogTestDb();
});

beforeEach(async () => {
  trx = await db.transaction();
  const app = createApp({
    db: trx,
    webBaseUrl: WEB_ORIGIN,
    logger: SILENT_LOGGER,
    dbCheck: () => trx.raw('SELECT 1 AS ok'),
  });
  client = request(app);
});

afterEach(async () => {
  await trx?.rollback();
});

afterAll(async () => {
  await db?.destroy();
});

describe('GET /share/movies/:id', () => {
  it('renders public Vietnamese SSR HTML with security headers, Open Graph, canonical URL and detail link', async () => {
    const seeded = await seedMovie();

    const res = await client.get(`/share/movies/${seeded.id}`).expect(200);

    expect(res.headers['content-type']).toMatch(/^text\/html\b/i);
    expect(res.headers['x-request-id']).toBeTruthy();
    expect(res.headers['cache-control']).toMatch(/\bno-store\b/i);
    expect(res.headers['x-content-type-options']).toBe('nosniff');
    expect(res.headers['content-security-policy']).toBeTruthy();

    expect(res.text).toMatch(/<!doctype html>/i);
    expect(res.text).toMatch(/<html\b[^>]*\blang=["']vi["']/i);
    expect(getMetaContent(res.text, 'og:type')).toBe('video.movie');
    expect(getMetaContent(res.text, 'og:url')).toBe(`${WEB_ORIGIN}/share/movies/${seeded.id}`);
    expect(getLinkHref(res.text, 'canonical')).toBe(`${WEB_ORIGIN}/share/movies/${seeded.id}`);
    expect(getMetaContent(res.text, 'og:image')).toBe(`${WEB_ORIGIN}/posters/dem-trang.jpg`);
    expect(getAnchorHrefs(res.text)).toContain(`${WEB_ORIGIN}/movies/${seeded.id}`);

    const decoded = decodeHtml(res.text);
    for (const genre of seeded.genres) {
      expect(decoded).toContain(genre.name);
    }
    expect(decoded).toContain('Một hành trình vượt thời gian đầy cảm xúc.');
  });

  it('escapes HTML markup and attribute quotes in title, originalTitle, genre and synopsis from the database', async () => {
    const title = 'Phim "<script>alert(1)</script>" & \'Bóng Đêm\'';
    const originalTitle = 'Night " onmouseover="alert(9)';
    const synopsis = '<img src=x onerror=alert(2)> Tóm tắt "đặc biệt" & \'mới\'';
    const genreName = '<b>Kinh dị</b> "18+" & \'Đêm\'';
    const seeded = await seedMovie({ title, originalTitle, synopsis }, [genreName]);

    const res = await client.get(`/share/movies/${seeded.id}`).expect(200);

    expect(res.headers['content-type']).toMatch(/^text\/html\b/i);
    expect(res.text).not.toContain('<script>');
    expect(res.text).not.toContain('<img src=x');
    expect(res.text).not.toContain('<b>Kinh dị</b>');
    expect(hasLiveEventAttribute(res.text)).toBe(false);
    expect(res.text).toContain('&lt;img src=x onerror=alert(2)&gt;');

    expect(decodeHtml(getMetaContent(res.text, 'og:title') ?? '')).toContain(title);
    expect(decodeHtml(getMetaContent(res.text, 'og:description') ?? '')).toContain(synopsis);

    const decoded = decodeHtml(res.text);
    expect(decoded).toContain(originalTitle);
    expect(decoded).toContain(seeded.genres[0].name);
  });

  it('supports absolute poster URLs containing & and omits og:image when poster is missing or unsafe', async () => {
    const absolutePoster = 'https://cdn.example/poster.jpg?w=600&h=900';
    const withAbsolute = await seedMovie({ posterUrl: absolutePoster });

    const resAbsolute = await client.get(`/share/movies/${withAbsolute.id}`).expect(200);
    const rawOgImage = getMetaContent(resAbsolute.text, 'og:image');
    expect(rawOgImage).toContain('&amp;');
    expect(decodeHtml(rawOgImage)).toBe(absolutePoster);

    const withMissing = await seedMovie({
      posterUrl: null,
      originalTitle: null,
      synopsis: null,
      releaseDate: null,
      trailerUrl: null,
    });
    const resMissing = await client.get(`/share/movies/${withMissing.id}`).expect(200);
    expect(getMetaContent(resMissing.text, 'og:image')).toBeUndefined();
    expect(resMissing.text).not.toMatch(/\bnull\b|\bundefined\b/i);

    const withUnsafe = await seedMovie({ posterUrl: 'https://user:pass@evil.example/a.jpg' });
    const resUnsafe = await client.get(`/share/movies/${withUnsafe.id}`).expect(200);
    expect(getMetaContent(resUnsafe.text, 'og:image')).toBeUndefined();
    expect(resUnsafe.text).not.toContain('user:pass');
  });

  it('ignores untrusted Host and X-Forwarded-Host headers when building URLs', async () => {
    const seeded = await seedMovie();

    const res = await client
      .get(`/share/movies/${seeded.id}`)
      .set('Host', 'evil.example')
      .set('X-Forwarded-Host', 'evil.example')
      .set('X-Forwarded-Proto', 'http')
      .expect(200);

    expect(getMetaContent(res.text, 'og:url')).toBe(`${WEB_ORIGIN}/share/movies/${seeded.id}`);
    expect(getLinkHref(res.text, 'canonical')).toBe(`${WEB_ORIGIN}/share/movies/${seeded.id}`);
    expect(getMetaContent(res.text, 'og:image')).toBe(`${WEB_ORIGIN}/posters/dem-trang.jpg`);
    expect(getAnchorHrefs(res.text)).toContain(`${WEB_ORIGIN}/movies/${seeded.id}`);
    expect(res.text).not.toContain('evil.example');
  });

  it.each(['not-a-uuid', '%ZZ'])(
    'returns 422 Vietnamese HTML for an invalid movie parameter (%s)',
    async (badId) => {
      const res = await client.get(`/share/movies/${badId}`).expect(422);

      expect(res.headers['content-type']).toMatch(/^text\/html\b/i);
      expect(res.headers['x-request-id']).toBeTruthy();
      expect(res.text).toMatch(/<!doctype html>/i);
      expect(res.text).toMatch(/[À-ỹ]/u);
    },
  );

  it('returns 404 Vietnamese HTML for an unknown movie UUID', async () => {
    const res = await client.get(`/share/movies/${randomUUID()}`).expect(404);

    expect(res.headers['content-type']).toMatch(/^text\/html\b/i);
    expect(res.headers['x-request-id']).toBeTruthy();
    expect(res.text).toMatch(/<!doctype html>/i);
    expect(res.text).toMatch(/[À-ỹ]/u);
  });

  it.each([
    '/share/movies',
    '/share/movies/',
    `/share/movies/${randomUUID()}/extra`,
    '/share/movies/not-a-uuid/extra',
    `/share/movies/${randomUUID()}/%ZZ`,
    '/share/movies/%ZZ/extra',
  ])(
    'returns 404 Vietnamese HTML with security headers and no DB query for GET %s',
    async (path) => {
      const spyDb = createSpyDb();
      const spyApp = createApp({
        db: spyDb,
        webBaseUrl: WEB_ORIGIN,
        logger: SILENT_LOGGER,
      });

      const res = await request(spyApp).get(path).expect(404);

      expect(res.headers['content-type']).toMatch(/^text\/html\b/i);
      expect(res.headers['x-request-id']).toBeTruthy();
      expect(res.headers['cache-control']).toMatch(/\bno-store\b/i);
      expect(res.headers['x-content-type-options']).toBe('nosniff');
      expect(res.headers['content-security-policy']).toBeTruthy();
      expect(res.text).toMatch(/<!doctype html>/i);
      expect(res.text).toMatch(/<html\b[^>]*\blang=["']vi["']/i);
      expect(res.text).toMatch(/[À-ỹ]/u);
      expect(res.text).not.toContain('Cannot GET');
      expect(spyDb).not.toHaveBeenCalled();
      expect(spyDb.raw).not.toHaveBeenCalled();
    },
  );

  it.each([
    '/share/movies',
    '/share/movies/',
    `/share/movies/${randomUUID()}/extra`,
    '/share/movies/%ZZ/extra',
  ])('returns 404 with security headers, empty body and no DB query for HEAD %s', async (path) => {
    const spyDb = createSpyDb();
    const spyApp = createApp({
      db: spyDb,
      webBaseUrl: WEB_ORIGIN,
      logger: SILENT_LOGGER,
    });

    const res = await request(spyApp).head(path).expect(404);

    expect(res.headers['content-type']).toMatch(/^text\/html\b/i);
    expect(res.headers['x-request-id']).toBeTruthy();
    expect(res.headers['cache-control']).toMatch(/\bno-store\b/i);
    expect(res.headers['x-content-type-options']).toBe('nosniff');
    expect(res.headers['content-security-policy']).toBeTruthy();
    expect(res.text ?? '').toBe('');
    expect(spyDb).not.toHaveBeenCalled();
    expect(spyDb.raw).not.toHaveBeenCalled();
  });

  it('returns 500 Vietnamese HTML with escaped requestId and no internal leak on DB failure', async () => {
    const secretError = 'DB_INTERNAL_SECRET_DETAIL_991';
    const failingApp = createApp({
      db: createFailingDb(secretError),
      webBaseUrl: WEB_ORIGIN,
      logger: SILENT_LOGGER,
    });
    const requestId = 'req-<script>"\'&db';

    const res = await request(failingApp)
      .get(`/share/movies/${randomUUID()}`)
      .set('X-Request-Id', requestId)
      .expect(500);

    expect(res.headers['content-type']).toMatch(/^text\/html\b/i);
    expect(res.headers['x-request-id']).toBe(requestId);
    expect(res.text).toMatch(/<!doctype html>/i);
    expect(res.text).toMatch(/[À-ỹ]/u);
    expect(res.text).not.toContain('<script>');
    expect(hasLiveEventAttribute(res.text)).toBe(false);
    expect(res.text).not.toContain(secretError);
    expect(decodeHtml(res.text)).toContain(requestId);
  });

  it('returns 500 Vietnamese HTML with escaped requestId when webBaseUrl is invalid', async () => {
    const seeded = await seedMovie();
    const brokenOriginApp = createApp({
      db: trx,
      webBaseUrl: 'https:example.com',
      logger: SILENT_LOGGER,
    });
    const requestId = 'req-<script>"\'&origin';

    const res = await request(brokenOriginApp)
      .get(`/share/movies/${seeded.id}`)
      .set('X-Request-Id', requestId)
      .expect(500);

    expect(res.headers['content-type']).toMatch(/^text\/html\b/i);
    expect(res.headers['x-request-id']).toBe(requestId);
    expect(res.text).toMatch(/<!doctype html>/i);
    expect(res.text).toMatch(/[À-ỹ]/u);
    expect(res.text).not.toContain('<script>');
    expect(hasLiveEventAttribute(res.text)).toBe(false);
    expect(res.text).not.toContain('https:example.com');
    expect(decodeHtml(res.text)).toContain(requestId);
  });

  it('does not mount the SSR share route under /api/v1 and leaves /health unaffected', async () => {
    const seeded = await seedMovie();

    await client.get(`/api/v1/share/movies/${seeded.id}`).expect(404);

    const health = await client.get('/health').expect(200);
    expect(health.headers['x-request-id']).toBeTruthy();
    expect(health.body).toEqual({
      data: {
        status: 'ok',
        service: 'api',
        database: 'up',
      },
    });
  });
});
