import type { ErrorRequestHandler, RequestHandler } from 'express';

export interface ErrorBody {
  error: { code: string; message: string };
}

// An error that carries its HTTP status and the public error code.
export class AppError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
  ) {
    super(message);
  }
}

// The only place that builds the JSON error shape.
export function errorBody(code: string, message: string): ErrorBody {
  return { error: { code, message } };
}

export const notFoundHandler: RequestHandler = (_req, res) => {
  res.status(404).json(errorBody('not_found', 'Resource not found'));
};

export const errorHandler: ErrorRequestHandler = (error: unknown, _req, res, next) => {
  if (res.headersSent) {
    next(error);
    return;
  }
  if (error instanceof AppError) {
    res.status(error.status).json(errorBody(error.code, error.message));
    return;
  }
  const status = (error as { status?: unknown } | null)?.status;
  if (typeof status === 'number' && status >= 400 && status < 500) {
    // Client errors raised by the body parser: malformed JSON, too large, unsupported encoding.
    res.status(status).json(errorBody('invalid_request', 'The request body is not valid'));
    return;
  }
  console.error(error);
  res.status(500).json(errorBody('internal_error', 'Internal server error'));
};
