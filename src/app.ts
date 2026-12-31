import express from 'express';
import { requireSession } from './features/authentication/authentication.middleware.js';
import {
  createAuthRouter,
  createLoginRouter,
} from './features/authentication/authentication.routes.js';
import { createEmployeesRouter } from './features/employees/employees.routes.js';
import { createHealthRouter } from './features/health/health.routes.js';
import { createMovementsRouter } from './features/movements/movements.routes.js';
import { createProductsRouter } from './features/products/products.routes.js';
import type { Db } from './shared/db/client.js';
import { errorHandler, notFoundHandler } from './shared/http/errors.js';

export function createApp({ db, production = false }: { db: Db; production?: boolean }) {
  const app = express();
  app.use(express.json());

  // Public routers first. Everything after requireSession is protected by default.
  app.use(createHealthRouter(db));
  app.use(createLoginRouter(db, { production }));

  app.use(requireSession(db));
  app.use(createAuthRouter(db, { production }));
  app.use(createEmployeesRouter(db));
  app.use(createProductsRouter(db));
  app.use(createMovementsRouter(db));

  app.use(notFoundHandler);
  app.use(errorHandler);
  return app;
}
