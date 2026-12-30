import type { RequestHandler } from 'express';
import type { Db } from '../../shared/db/client.js';
import { AppError } from '../../shared/http/errors.js';
import { SESSION_COOKIE, readCookie } from './authentication.cookie.js';
import { findSession } from './authentication.sessions.js';

// Everything mounted after this middleware needs a valid Session.
export function requireSession(db: Db): RequestHandler {
  return (req, _res, next) => {
    const token = readCookie(req.headers.cookie, SESSION_COOKIE);
    const found = token === undefined ? undefined : findSession(db, token);
    if (found === undefined) {
      next(new AppError(401, 'unauthorized', 'Authentication is required'));
      return;
    }
    req.employee = found.employee;
    req.sessionId = found.sessionId;
    next();
  };
}
