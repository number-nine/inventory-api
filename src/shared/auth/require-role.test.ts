import express from 'express';
import request from 'supertest';
import { describe, expect, it } from 'vitest';
import type { Role } from '../db/schema.js';
import { errorHandler } from '../http/errors.js';
import { requireRole } from './require-role.js';

// A bare app: a fake step sets the Employee, as the authentication middleware does.
function appFor(role: Role | undefined, ...allowed: Role[]) {
  const app = express();
  app.use((req, _res, next) => {
    if (role !== undefined) req.employee = { id: 1, email: 'a@example.com', name: 'A', role };
    next();
  });
  app.get('/x', requireRole(...allowed), (_req, res) => {
    res.json({ ok: true });
  });
  app.use(errorHandler);
  return app;
}

describe('requireRole', () => {
  it('lets through any of several allowed Roles', async () => {
    const manager = await request(appFor('manager', 'admin', 'manager')).get('/x');
    const admin = await request(appFor('admin', 'admin', 'manager')).get('/x');

    expect([manager.status, admin.status]).toEqual([200, 200]);
  });

  it('answers 403 for a valid Session with another Role', async () => {
    const response = await request(appFor('storekeeper', 'admin', 'manager')).get('/x');

    expect(response.status).toBe(403);
  });

  it('answers 401 when there is no Session', async () => {
    const response = await request(appFor(undefined, 'admin')).get('/x');

    expect(response.status).toBe(401);
  });
});
