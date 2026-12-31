import type { RequestHandler } from 'express';
import type { Role } from '../db/schema.js';
import { AppError } from '../http/errors.js';

// Allows only Employees that have one of the given Roles.
// Mount it after the authentication middleware, which sets `req.employee`.
export function requireRole(...roles: Role[]): RequestHandler {
  return (req, _res, next) => {
    if (req.employee === undefined) {
      next(new AppError(401, 'unauthorized', 'Authentication is required'));
      return;
    }
    if (!roles.includes(req.employee.role)) {
      next(new AppError(403, 'forbidden', 'You do not have the Role for this action'));
      return;
    }
    next();
  };
}
