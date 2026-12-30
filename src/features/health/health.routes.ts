import { Router } from 'express';
import { sql } from 'drizzle-orm';
import type { Db } from '../../shared/db/client.js';

export function createHealthRouter(db: Db) {
  const router = Router();

  router.get('/health', (_req, res) => {
    try {
      db.run(sql`select 1`);
      res.status(200).json({ status: 'ok' });
    } catch {
      res.status(503).json({ status: 'error' });
    }
  });

  return router;
}
