import { Router } from 'express';
import { eq, sql } from 'drizzle-orm';
import { z } from 'zod';
import { MIN_PASSWORD_LENGTH, hashPassword } from '../../shared/auth/password.js';
import { requireRole } from '../../shared/auth/require-role.js';
import type { Db } from '../../shared/db/client.js';
import { ROLES, employees } from '../../shared/db/schema.js';
import { AppError } from '../../shared/http/errors.js';
import { parseBody } from '../../shared/http/validate.js';

const createEmployeeBody = z.object({
  email: z.email().max(254),
  name: z.string().trim().min(1).max(200),
  role: z.enum(ROLES),
  password: z.string().min(MIN_PASSWORD_LENGTH).max(1024),
});

// Columns that are safe to return. The password hash is never among them.
const publicColumns = {
  id: employees.id,
  email: employees.email,
  name: employees.name,
  role: employees.role,
  active: employees.active,
};

// Protected routes: mounted after the authentication middleware. Admin only.
export function createEmployeesRouter(db: Db) {
  const router = Router();
  router.use('/employees', requireRole('admin'));

  router.get('/employees', (_req, res) => {
    res.json(db.select(publicColumns).from(employees).orderBy(employees.id).all());
  });

  router.post('/employees', async (req, res) => {
    const body = parseBody(createEmployeeBody, req.body);
    const email = body.email.trim();
    const passwordHash = await hashPassword(body.password);

    // The database runs synchronously, so no other request can slip in between the
    // check and the insert. The unique index is the final guard.
    const taken = db
      .select({ id: employees.id })
      .from(employees)
      .where(eq(sql`lower(${employees.email})`, email.toLowerCase()))
      .get();
    if (taken !== undefined) {
      throw new AppError(409, 'email_taken', 'An Employee with this email already exists');
    }

    const created = db
      .insert(employees)
      .values({ email, name: body.name, role: body.role, passwordHash })
      .returning(publicColumns)
      .get();
    res.status(201).json(created);
  });

  return router;
}
