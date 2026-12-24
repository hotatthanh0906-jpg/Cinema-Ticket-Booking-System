import { Router } from 'express';
import { createMovieRepository } from './movie.repository.js';
import { renderMovieShare, renderShareError } from './movie-share.view.js';
import { idParamsSchema } from './schema.js';

const SHARE_CSP =
  "default-src 'none'; img-src http: https:; style-src 'unsafe-inline'; base-uri 'none'; frame-ancestors 'none'";

function sendHtml(res, status, html) {
  res
    .status(status)
    .set({
      'Content-Type': 'text/html; charset=utf-8',
      'Cache-Control': 'no-store',
      'X-Content-Type-Options': 'nosniff',
      'Content-Security-Policy': SHARE_CSP,
    })
    .send(html);
}

export function createMovieShareRouter({ db, webBaseUrl }) {
  const router = Router();
  const movies = createMovieRepository(db);

  router.get('/:id', async (req, res) => {
    const parsed = idParamsSchema.safeParse(req.params);
    if (!parsed.success) {
      sendHtml(res, 422, renderShareError(422, req.id));
      return;
    }

    try {
      const movie = await movies.findById(parsed.data.id);
      if (!movie) {
        sendHtml(res, 404, renderShareError(404, req.id));
        return;
      }

      const html = renderMovieShare(movie, webBaseUrl);
      sendHtml(res, 200, html);
    } catch (err) {
      req.log?.error({ err }, 'Movie share page failed');
      sendHtml(res, 500, renderShareError(500, req.id));
    }
  });

  // Scoped GET/HEAD fallback for /share/movies, /share/movies/, and extra path segments
  // (including malformed percent-encoding) without decoding params or touching other routes.
  router.use((req, res, next) => {
    if (req.method !== 'GET' && req.method !== 'HEAD') {
      next();
      return;
    }
    sendHtml(res, 404, renderShareError(404, req.id));
  });

  // Catch malformed percent-encoding in /:id without affecting other routes.
  router.use((err, req, res, next) => {
    if (res.headersSent) {
      next(err);
      return;
    }
    if (err instanceof URIError) {
      sendHtml(res, 422, renderShareError(422, req.id));
      return;
    }
    req.log?.error({ err }, 'Movie share route error');
    sendHtml(res, 500, renderShareError(500, req.id));
  });

  return router;
}
