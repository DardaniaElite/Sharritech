'use strict';

/**
 * Central error handling.
 *
 * Rules this enforces:
 *  - HTTP status codes are decided in exactly one place, so a 413 upload and a
 *    404 product never accidentally both look like a 500.
 *  - The client sees a short, translated message; the log sees the stack and
 *    the request id, and nothing else.
 *  - Errors thrown from `async` handlers reach here. Express 4 does not do that
 *    by itself, so `asyncHandler` is applied to every route below.
 */

const logger = require('./logger');

/** An error with a status code and a message that is safe to show a visitor. */
class AppError extends Error {
  constructor(message, status = 500, code = '') {
    super(message);
    this.name = 'AppError';
    this.status = status;
    this.code = code;
    this.expose = true;
  }
}

/** 404 for a missing record, phrased for a shopper rather than a developer. */
function notFound(what = 'Faqja') {
  return new AppError(`${what} nuk u gjet.`, 404, 'not_found');
}

function badRequest(message) {
  return new AppError(message, 400, 'bad_request');
}

function forbidden(message = 'Nuk keni leje për këtë veprim.') {
  return new AppError(message, 403, 'forbidden');
}

/**
 * Wrap an async route handler so a rejected promise becomes a normal `next(err)`.
 * Without this an async handler that throws leaves the request hanging until the
 * client times out, which is the single most common Express 4 production bug.
 */
function asyncHandler(handler) {
  return function wrapped(req, res, next) {
    Promise.resolve(handler(req, res, next)).catch(next);
  };
}

/** Turn multer/body-parser errors into the right status before rendering. */
function statusFor(err) {
  if (err instanceof AppError) return err.status;
  if (err && err.status) return err.status;
  switch (err && (err.code || err.type)) {
    case 'LIMIT_FILE_SIZE':
      return 413;
    case 'LIMIT_FILE_COUNT':
    case 'LIMIT_UNEXPECTED_FILE':
    case 'LIMIT_FIELD_KEY':
    case 'LIMIT_FIELD_VALUE':
    case 'entity.too.large':
      return 413;
    case 'entity.parse.failed':
    case 'EBADCSRFTOKEN':
      return 400;
    case 'ENOENT':
      return 404;
    default:
      return 500;
  }
}

const MESSAGES = {
  400: 'Kërkesa nuk mund të përpunohet. Kontrolloni të dhënat dhe provoni përsëri.',
  401: 'Duhet të identifikoheni.',
  403: 'Nuk keni leje për këtë veprim.',
  404: 'Faqja ose artikulli nuk u gjet.',
  413: 'Skedari është shumë i madh (max 8 MB për foto).',
  429: 'Shumë kërkesa. Provoni përsëri pas pak.',
  500: 'Diçka shkoi keq. Provoni përsëri.',
  503: 'Shërbimi është përkohësisht i padisponueshëm.',
};

/** The final Express error middleware. */
function errorHandler() {
  // Express identifies error middleware by its four-argument signature.
  return (err, req, res, next) => {
    const status = statusFor(err);

    // 4xx are the client's problem and are logged as warnings without a stack;
    // 5xx are ours and get everything.
    if (status >= 500) {
      (req.log || logger.base).error(
        { err: { message: err.message, stack: err.stack }, path: req.path },
        'unhandled error'
      );
    } else {
      (req.log || logger.base).warn(
        { message: err.message, path: req.path, status },
        'request rejected'
      );
    }

    // If the response already started streaming we cannot change the status.
    if (res.headersSent) return res.end();

    const message = err.expose && err.message ? err.message : MESSAGES[status] || MESSAGES[500];
    const wantsHtml =
      !req.path.startsWith('/api') && req.accepts(['html', 'json']) === 'html';

    if (!wantsHtml) {
      return res.status(status).json({ error: message, requestId: req.id });
    }

    // Admin requests keep the admin chrome so the user can navigate away.
    if (req.user) {
      try {
        const views = require('./views/admin');
        const store = require('./store');
        const user = { ...store.publicUser(req.user), __csrf: req.session?.csrf || '' };
        return res
          .status(status)
          .type('html')
          .send(
            views
              .errorPage({ user, stats: store.dashboardStats(), title: 'Gabim', message })
              .toString()
          );
      } catch (renderErr) {
        (req.log || logger.base).error({ err: renderErr.message }, 'admin error page failed');
      }
    }

    // Public requests get the plain storefront 404 page for 404s, and a short
    // text response otherwise — never a stack trace.
    if (status === 404) {
      const notFoundPage = res.locals.notFoundPage;
      if (typeof notFoundPage === 'function') {
        return res.status(404).type('html').send(notFoundPage(req));
      }
    }
    return res.status(status).type('text').send(message);
  };
}

module.exports = {
  AppError,
  asyncHandler,
  errorHandler,
  statusFor,
  notFound,
  badRequest,
  forbidden,
  MESSAGES,
};
