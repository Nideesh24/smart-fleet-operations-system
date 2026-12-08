// Purpose: Standardize async route errors, not-found responses, and safe HTTP errors.
/**
 * Application HTTP error with status code and optional structured details.
 */
export class HttpError extends Error {
  /**
   * @param {number} statusCode
   * @param {string} message
   * @param {unknown} [details]
   */
  constructor(statusCode, message, details = undefined) {
    super(message);
    this.name = 'HttpError';
    this.statusCode = statusCode;
    this.details = details;
  }
}

/**
 * Wrap an async Express route handler and forward rejections to error middleware.
 *
 * @param {import('express').RequestHandler} fn
 * @returns {import('express').RequestHandler}
 */
export function asyncHandler(fn) {
  return (req, res, next) => {
    Promise.resolve(fn(req, res, next)).catch(next);
  };
}

/**
 * Fallback 404 handler for unmatched API routes.
 */
export function notFoundHandler(req, res) {
  res.status(404).json({
    error: `Route not found: ${req.method} ${req.originalUrl}`,
  });
}

/**
 * Centralized error handler. Never leaks raw SQL errors or stack traces to clients.
 */
export function errorHandler(err, req, res, _next) {
  if (err instanceof HttpError) {
    return res.status(err.statusCode).json({
      error: err.message,
      ...(err.details ? { details: err.details } : {}),
    });
  }

  // Translate common MySQL integrity error codes without exposing internal SQL details
  if (err && typeof err.code === 'string') {
    if (err.code === 'ER_DUP_ENTRY') {
      return res.status(409).json({
        error: 'Duplicate record violates a uniqueness constraint.',
      });
    }
    if (err.code === 'ER_NO_REFERENCED_ROW_2' || err.code === 'ER_ROW_IS_REFERENCED_2') {
      return res.status(409).json({
        error: 'Operation conflicts with linked records.',
      });
    }
    if (err.code === 'ER_CHECK_CONSTRAINT_VIOLATED') {
      return res.status(400).json({
        error: 'Input violates a database validation rule.',
      });
    }
  }

  console.error('[STFOMS API Error]', err);
  return res.status(500).json({
    error: 'An unexpected server error occurred.',
  });
}
