export class AppError extends Error {
  constructor(status, code, message, details) {
    super(message);
    this.name = 'AppError';
    this.status = status;
    this.code = code;
    this.details = details;
  }
}

export const badRequest = (message, details) =>
  new AppError(400, 'VALIDATION_ERROR', message, details);
export const unauthorized = (message = 'Authentication required.') =>
  new AppError(401, 'UNAUTHORIZED', message);
export const forbidden = (message = 'You do not have permission to do that.') =>
  new AppError(403, 'FORBIDDEN', message);
export const notFound = (code = 'NOT_FOUND', message = 'Resource not found.') =>
  new AppError(404, code, message);
export const conflict = (code, message, details) =>
  new AppError(409, code, message, details);

export function asyncHandler(handler) {
  return (req, res, next) => Promise.resolve(handler(req, res, next)).catch(next);
}

const SEQUELIZE_UNIQUE = 'SequelizeUniqueConstraintError';
const SEQUELIZE_VALIDATION = 'SequelizeValidationError';

export function errorHandler(err, req, res, _next) {
  if (err instanceof AppError) {
    return res.status(err.status).json({
      error: {
        code: err.code,
        message: err.message,
        ...(err.details ? { details: err.details } : {}),
      },
    });
  }

  if (err?.name === SEQUELIZE_UNIQUE) {
    return res.status(409).json({
      error: { code: 'CONFLICT', message: 'That value is already in use.' },
    });
  }

  if (err?.name === SEQUELIZE_VALIDATION) {
    return res.status(400).json({
      error: {
        code: 'VALIDATION_ERROR',
        message: 'The request could not be validated.',
        details: err.errors?.map((item) => ({
          field: item.path,
          message: item.message,
        })),
      },
    });
  }

  if (err?.type === 'entity.parse.failed') {
    return res.status(400).json({
      error: { code: 'INVALID_JSON', message: 'Request body must be valid JSON.' },
    });
  }

  // Never echo internals to clients, and never log request bodies (they may carry passwords).
  console.error(`[${new Date().toISOString()}] ${req.method} ${req.path}:`, err.message);
  if (process.env.NODE_ENV !== 'production') console.error(err.stack);

  return res.status(500).json({
    error: { code: 'INTERNAL_ERROR', message: 'An unexpected error occurred.' },
  });
}
