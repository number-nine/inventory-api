import express from 'express';
import { createHealthRouter } from './features/health/health.routes.js';
import type { Db } from './shared/db/client.js';

export function createApp({ db }: { db: Db }) {
  const app = express();
  app.use(createHealthRouter(db));
  return app;
}
