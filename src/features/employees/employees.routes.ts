import { Router } from 'express';
import { and, eq, ne, sql } from 'drizzle-orm';
import { z } from 'zod';
import { MIN_PASSWORD_LENGTH, hashPassword } from '../../shared/auth/password.js';
import { requireRole } from '../../shared/auth/require-role.js';
import type { Db } from '../../shared/db/client.js';
import { ROLES, employees, sessions } from '../../shared/db/schema.js';
import { AppError } from '../../shared/http/errors.js';
import { parseBody } from '../../shared/http/validate.js';

const createEmployeeBody = z.object({
  email: z.email().max(254),
  name: z.string().trim().min(1).max(200),
  role: z.enum(ROLES),
  password: z.string().min(MIN_PASSWORD_LENGTH).max(1024),
});

const updateEmployeeBody = z
  .object({
    name: z.string().trim().min(1).max(200),
    role: z.enum(ROLES),
    active: z.boolean(),
    password: z.string().min(MIN_PASSWORD_LENGTH).max(1024),
  })
  .partial()
  .refine((body) => Object.values(body).some((value) => value !== undefined), {
    message: 'At least one field is required',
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

  router.patch('/employees/:id', async (req, res) => {
    const idParam = req.params['id'] ?? '';
    const id = /^\d+$/.test(idParam) ? Number(idParam) : undefined;
    const body = parseBody(updateEmployeeBody, req.body);
    // Hash before touching the database, so the database work below stays synchronous.
    const passwordHash =
      body.password === undefined ? undefined : await hashPassword(body.password);

    const updated = db.transaction((tx) => {
      const current =
        id === undefined
          ? undefined
          : tx.select().from(employees).where(eq(employees.id, id)).get();
      if (current === undefined) {
        throw new AppError(404, 'not_found', 'Employee not found');
      }

      const nextRole = body.role ?? current.role;
      const nextActive = body.active ?? current.active;
      const losesAdmin = current.role === 'admin' && current.active;
      if (losesAdmin && (nextRole !== 'admin' || !nextActive)) {
        const otherActiveAdmin = tx
          .select({ id: employees.id })
          .from(employees)
          .where(
            and(
              eq(employees.role, 'admin'),
              eq(employees.active, true),
              ne(employees.id, current.id),
            ),
          )
          .get();
        if (otherActiveAdmin === undefined) {
          throw new AppError(409, 'last_admin', 'The system must keep at least one active Admin');
        }
      }

      const result = tx
        .update(employees)
        .set({
          ...(body.name !== undefined && { name: body.name }),
          role: nextRole,
          active: nextActive,
          ...(passwordHash !== undefined && { passwordHash }),
        })
        .where(eq(employees.id, current.id))
        .returning(publicColumns)
        .get();

      if (
        passwordHash !== undefined ||
        nextRole !== current.role ||
        nextActive !== current.active
      ) {
        tx.delete(sessions).where(eq(sessions.employeeId, current.id)).run();
      }
      return result;
    });
    res.json(updated);
  });

  return router;
}
