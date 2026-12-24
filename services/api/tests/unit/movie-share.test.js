import { describe, expect, it } from 'vitest';
import { registerMoviePaths } from '../../src/modules/catalog/movie.openapi.js';
import { renderMovieShare, renderShareError } from '../../src/modules/catalog/movie-share.view.js';
import {
  decodeHtml,
  getAnchorHrefs,
  getLinkHref,
  getMetaContent,
  hasLiveEventAttribute,
} from '../helpers/movie-share-html.js';

const MOVIE_ID = '8b61d915-5d29-40eb-9a22-19b7a317da32';
const GENRE_A = '59df75df-38f5-4841-984d-5ba3303bfc7d';
const GENRE_B = 'e5649c22-5309-4d03-bcb4-31047a990d1e';
const WEB_ORIGIN = 'https://cinema.example';

const BASE_MOVIE = {
  id: MOVIE_ID,
  title: 'Mùa Hè Trên Phố Cổ',
  originalTitle: 'Summer in the Old Quarter',
  synopsis: 'Một câu chuyện gia đình ấm áp giữa lòng Hà Nội.',
  durationMinutes: 112,
  ageRating: 'T13',
  status: 'now_showing',
  posterUrl: '/posters/mua-he.jpg',
  trailerUrl: 'https://video.example/trailer',
  releaseDate: '2026-07-15',
  genres: [
    { id: GENRE_A, name: 'Gia đình' },
    { id: GENRE_B, name: 'Tâm lý' },
  ],
};

describe('renderMovieShare', () => {
  it('renders Vietnamese HTML with Open Graph, canonical URL, detail link and movie details', () => {
    const html = renderMovieShare(BASE_MOVIE, WEB_ORIGIN);

    expect(html).toMatch(/<!doctype html>/i);
    expect(html).toMatch(/<html\b[^>]*\blang=["']vi["']/i);
    expect(getMetaContent(html, 'og:type')).toBe('video.movie');
    expect(getMetaContent(html, 'og:url')).toBe(`${WEB_ORIGIN}/share/movies/${MOVIE_ID}`);
    expect(getLinkHref(html, 'canonical')).toBe(`${WEB_ORIGIN}/share/movies/${MOVIE_ID}`);
    expect(decodeHtml(getMetaContent(html, 'og:title') ?? '')).toContain(BASE_MOVIE.title);
    expect(decodeHtml(getMetaContent(html, 'og:description') ?? '')).toContain(BASE_MOVIE.synopsis);
    expect(getAnchorHrefs(html)).toContain(`${WEB_ORIGIN}/movies/${MOVIE_ID}`);

    const decoded = decodeHtml(html);
    expect(decoded).toContain(BASE_MOVIE.title);
    expect(decoded).toContain(BASE_MOVIE.originalTitle);
    expect(decoded).toContain('Gia đình');
    expect(decoded).toContain('Tâm lý');
    expect(decoded).toContain(BASE_MOVIE.synopsis);
  });

  it('resolves root-relative posterUrl against trusted webBaseUrl without duplicate slashes', () => {
    const html = renderMovieShare(BASE_MOVIE, `${WEB_ORIGIN}/`);
    const expectedPoster = `${WEB_ORIGIN}/posters/mua-he.jpg`;

    expect(getMetaContent(html, 'og:image')).toBe(expectedPoster);
    expect(getMetaContent(html, 'og:url')).toBe(`${WEB_ORIGIN}/share/movies/${MOVIE_ID}`);
    expect(getAnchorHrefs(html)).toContain(`${WEB_ORIGIN}/movies/${MOVIE_ID}`);
  });

  it('keeps absolute HTTP(S) posterUrl and escapes ampersands in attributes', () => {
    const posterUrl = 'https://cdn.example/posters/night.jpg?w=600&h=900&fit=cover';
    const html = renderMovieShare({ ...BASE_MOVIE, posterUrl }, WEB_ORIGIN);
    const rawOgImage = getMetaContent(html, 'og:image');

    expect(rawOgImage).toBeDefined();
    expect(rawOgImage).toContain('&amp;');
    expect(decodeHtml(rawOgImage)).toBe(posterUrl);
  });

  it.each([null, undefined, '', '   '])(
    'omits og:image when posterUrl is missing (%j)',
    (poster) => {
      const html = renderMovieShare({ ...BASE_MOVIE, posterUrl: poster }, WEB_ORIGIN);

      expect(getMetaContent(html, 'og:image')).toBeUndefined();
      expect(html).not.toMatch(/\bnull\b|\bundefined\b/i);
    },
  );

  it.each([
    'javascript:alert(1)',
    'data:image/png;base64,AAAA',
    '//evil.example/poster.jpg',
    'ftp://evil.example/poster.jpg',
    'https:example.com',
    'https:///foo',
    'https://user:pass@evil.example/poster.jpg',
    'not-a-valid-path',
    'https://cdn.example/poster with space.jpg',
  ])('omits og:image and unsafe image sources when posterUrl is invalid (%s)', (unsafePoster) => {
    const html = renderMovieShare({ ...BASE_MOVIE, posterUrl: unsafePoster }, WEB_ORIGIN);

    expect(getMetaContent(html, 'og:image')).toBeUndefined();
    expect(html).not.toContain('javascript:');
    expect(html).not.toContain('data:image/');
    expect(html).not.toContain('evil.example');
    expect(html).not.toContain('user:pass');
  });

  it('always renders a static fallback behind a valid but possibly missing poster', () => {
    const expectedPoster = `${WEB_ORIGIN}/posters/missing.jpg`;
    const html = renderMovieShare({ ...BASE_MOVIE, posterUrl: '/posters/missing.jpg' }, WEB_ORIGIN);
    const figure = /<figure class="poster">([\s\S]*?)<\/figure>/.exec(html)[1];
    const coverMatch = /<span class="cover" style="([^"]+)"><\/span>/.exec(figure);
    const label = `Áp phích phim ${BASE_MOVIE.title}`;

    expect(getMetaContent(html, 'og:image')).toBe(expectedPoster);
    expect(getMetaContent(html, 'referrer', 'name')).toBe('no-referrer');
    expect(figure).toMatch(/<div class="art" role="img" aria-label="[^"]+">/);
    expect(figure.indexOf('class="fallback"')).toBeGreaterThan(-1);
    expect(coverMatch).not.toBeNull();
    expect(figure.indexOf('class="fallback"')).toBeLessThan(figure.indexOf('<span class="cover"'));
    expect(figure).toMatch(/class="fallback" aria-hidden="true"/);
    expect(figure).toContain(BASE_MOVIE.title);
    expect(decodeHtml(coverMatch[1])).toBe(`background-image:url("${expectedPoster}")`);
    expect(html).not.toContain('<img');
    expect(figure).not.toContain('chưa có áp phích');
    expect(figure).not.toContain('Chưa có áp phích');
    expect(decodeHtml(figure.match(/aria-label="([^"]+)"/)[1])).toBe(label);
    expect(figure.match(/aria-label=/g)).toHaveLength(1);
    expect(figure.match(/role="img"/g)).toHaveLength(1);
    expect(hasLiveEventAttribute(html)).toBe(false);
    expect(html).not.toMatch(/<script|<object|<iframe|onerror|onload/i);
  });

  it('keeps the existing labelled fallback for missing or unsafe posters', () => {
    for (const posterUrl of [null, 'javascript:alert(1)']) {
      const html = renderMovieShare({ ...BASE_MOVIE, posterUrl }, WEB_ORIGIN);
      const figure = /<figure class="poster">([\s\S]*?)<\/figure>/.exec(html)[1];

      expect(figure).not.toContain('<img');
      expect(figure).not.toContain('class="cover"');
      expect(figure).toContain('Chưa có áp phích');
      expect(figure.match(/role="img"/g)).toHaveLength(1);
      expect(figure.match(/aria-label=/g)).toHaveLength(1);
    }
  });

  it('safely escapes valid poster URLs containing quotes, ampersands and parentheses', () => {
    const posterUrl = 'https://cdn.example/posters/film\'(1).jpg?q="a"&x=(2);onclick=alert(1)';
    const expectedHref = new URL(posterUrl).href;
    const html = renderMovieShare({ ...BASE_MOVIE, posterUrl }, WEB_ORIGIN);
    const figure = /<figure class="poster">([\s\S]*?)<\/figure>/.exec(html)[1];
    const coverMatch = /<span class="cover" style="([^"]+)"><\/span>/.exec(figure);
    const rawOgImage = getMetaContent(html, 'og:image');

    expect(expectedHref).toContain('%22');
    expect(expectedHref).not.toContain('"');
    expect(rawOgImage).toBeDefined();
    expect(rawOgImage).toContain('&amp;');
    expect(rawOgImage).toContain('&#39;');
    expect(decodeHtml(rawOgImage)).toBe(expectedHref);
    expect(coverMatch).not.toBeNull();
    expect(coverMatch[1]).toContain('&quot;');
    expect(coverMatch[1]).toContain('&amp;');
    expect(coverMatch[1]).toContain('&#39;');
    expect(decodeHtml(coverMatch[1])).toBe(`background-image:url("${expectedHref}")`);
    expect(html).not.toContain('<img');
    expect(hasLiveEventAttribute(html)).toBe(false);
    expect(html).not.toMatch(/<script|<object|<iframe/i);
  });

  it('escapes HTML markup and attribute quotes in title, originalTitle, genres and synopsis', () => {
    const malicious = {
      ...BASE_MOVIE,
      title: 'Phim "<script>alert(1)</script>" & \'Bí Ẩn\'',
      originalTitle: 'Title " onmouseover="alert(2)',
      synopsis: '<img src=x onerror=alert(3)> Nội dung "nhạy cảm" & \'mới\'',
      genres: [{ id: GENRE_A, name: '<b>Hành động</b> "VIP" & \'Hot\'' }],
    };

    const html = renderMovieShare(malicious, WEB_ORIGIN);

    expect(html).not.toContain('<script>');
    expect(html).not.toContain('<img src=x');
    expect(html).not.toContain('<b>Hành động</b>');
    expect(hasLiveEventAttribute(html)).toBe(false);
    expect(html).toContain('&lt;script&gt;alert(1)&lt;/script&gt;');
    expect(html).toContain('&lt;img src=x onerror=alert(3)&gt;');

    const ogTitle = getMetaContent(html, 'og:title');
    const ogDescription = getMetaContent(html, 'og:description');
    expect(ogTitle).toBeDefined();
    expect(ogDescription).toBeDefined();
    expect(decodeHtml(ogTitle)).toContain(malicious.title);
    expect(decodeHtml(ogDescription)).toContain(malicious.synopsis);

    const decoded = decodeHtml(html);
    expect(decoded).toContain(malicious.originalTitle);
    expect(decoded).toContain(malicious.genres[0].name);
  });

  it('keeps valid Unicode and escaping when truncating synopsis with surrogate-pair emoji', () => {
    const synopsis = `${'a'.repeat(158)}🎬🎬`;
    const html = renderMovieShare({ ...BASE_MOVIE, synopsis }, WEB_ORIGIN);
    const ogDescription = getMetaContent(html, 'og:description');

    expect(ogDescription).toBeDefined();
    expect(html.isWellFormed()).toBe(true);
    expect(ogDescription.isWellFormed()).toBe(true);
    expect(ogDescription).not.toContain('\uFFFD');
    expect(decodeHtml(html)).toContain(synopsis);
  });

  it('renders cleanly with no literal null or undefined when optional fields are absent', () => {
    const minimal = {
      id: MOVIE_ID,
      title: 'Phim Tối Giản',
      originalTitle: null,
      synopsis: null,
      durationMinutes: 95,
      ageRating: 'P',
      status: 'coming_soon',
      posterUrl: null,
      trailerUrl: null,
      releaseDate: null,
      genres: [],
    };

    const html = renderMovieShare(minimal, WEB_ORIGIN);

    expect(html).not.toMatch(/\bnull\b|\bundefined\b/i);
    expect(getMetaContent(html, 'og:type')).toBe('video.movie');
    expect(getMetaContent(html, 'og:image')).toBeUndefined();
    expect(getAnchorHrefs(html)).toContain(`${WEB_ORIGIN}/movies/${MOVIE_ID}`);
  });

  it.each([
    undefined,
    null,
    '',
    '   ',
    'not-a-url',
    '/relative/only',
    '//cinema.example',
    'javascript:alert(1)',
    'ftp://cinema.example',
    'https:example.com',
    'https:///foo',
    'https://user:pass@cinema.example',
  ])('throws when webBaseUrl is missing or invalid (%j)', (badOrigin) => {
    expect(() => renderMovieShare(BASE_MOVIE, badOrigin)).toThrow();
  });
});

describe('renderShareError', () => {
  it.each([404, 422, 500])('renders a Vietnamese HTML document for status %i', (status) => {
    const html = renderShareError(status, status === 500 ? 'req-500-ok' : undefined);

    expect(html).toMatch(/<!doctype html>/i);
    expect(html).toMatch(/<html\b[^>]*\blang=["']vi["']/i);
    expect(html).toMatch(/[À-ỹ]/u);
    expect(html).not.toMatch(/\bnull\b|\bundefined\b/i);
  });

  it('includes and escapes requestId on 500 error page', () => {
    const requestId = 'req-<script>"\'&500';
    const html = renderShareError(500, requestId);

    expect(html).not.toContain('<script>');
    expect(hasLiveEventAttribute(html)).toBe(false);
    expect(decodeHtml(html)).toContain(requestId);
  });
});

describe('registerMoviePaths OpenAPI contract for SSR share', () => {
  it('registers GET /share/movies/{id} outside /api/v1 with text/html responses for 200/404/422/500', () => {
    const paths = [];
    const registry = {
      registerPath(definition) {
        paths.push(definition);
      },
    };

    registerMoviePaths(registry);

    const sharePath = paths.find(
      (entry) => entry.method?.toLowerCase() === 'get' && entry.path === '/share/movies/{id}',
    );
    expect(sharePath).toBeDefined();
    expect(sharePath.security ?? []).toEqual([]);

    const apiSharePath = paths.find((entry) => entry.path === '/api/v1/share/movies/{id}');
    expect(apiSharePath).toBeUndefined();

    expect(sharePath.request?.params?.safeParse({ id: MOVIE_ID }).success).toBe(true);
    expect(sharePath.request?.params?.safeParse({ id: 'invalid-id' }).success).toBe(false);

    for (const status of [200, 404, 422, 500]) {
      const response = sharePath.responses?.[status] ?? sharePath.responses?.[String(status)];
      expect(response, `missing OpenAPI response for ${status}`).toBeDefined();
      expect(response.content?.['text/html'], `missing text/html for ${status}`).toBeDefined();
    }
  });
});
