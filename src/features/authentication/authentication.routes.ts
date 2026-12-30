import { Router } from 'express';
import { eq, sql } from 'drizzle-orm';
import { z } from 'zod';
import { verifyPassword } from '../../shared/auth/password.js';
import type { Db } from '../../shared/db/client.js';
import { employees } from '../../shared/db/schema.js';
import { AppError } from '../../shared/http/errors.js';
import { parseBody } from '../../shared/http/validate.js';
import { sessionCookie } from './authentication.cookie.js';
import { createSession } from './authentication.sessions.js';

const loginBody = z.object({
  email: z.string().min(1).max(254),
  password: z.string().min(1).max(1024),
});

// Fixed hash of a throwaway password, made with the same cost as real hashes.
// Verified when the email is unknown, so the response time does not reveal whether
// the email exists. It is a constant, so the first request is not slower than later ones.
const DUMMY_HASH =
  'scrypt$131072$8$1$2lY3hB0fQilPjFRjiAcWqQ==$z0/7N3/cT7eNhxi1/wTqEoMPTtXwktV/pb+w8rN0Fzi/eMYssMahx1cF9h7uJLKijQ8F2WtOKhsXjW5PkH3caA==';

const invalidCredentials = () =>
  new AppError(401, 'invalid_credentials', 'Email or password is wrong');

// Public routes: mounted before the authentication middleware.
export function createLoginRouter(db: Db, { production }: { production: boolean }) {
  const router = Router();

  router.post('/auth/login', async (req, res) => {
    const { email, password } = parseBody(loginBody, req.body);
    const employee = db
      .select()
      .from(employees)
      .where(eq(sql`lower(${employees.email})`, email.trim().toLowerCase()))
      .get();

    const passwordOk = await verifyPassword(password, employee?.passwordHash ?? DUMMY_HASH);
    if (employee === undefined || !passwordOk || !employee.active) throw invalidCredentials();

    res.setHeader('Set-Cookie', sessionCookie(createSession(db, employee.id), production));
    res.status(200).json({
      id: employee.id,
      email: employee.email,
      name: employee.name,
      role: employee.role,
    });
  });

  return router;
}

// Protected routes: mounted after the authentication middleware.
export function createAuthRouter() {
  const router = Router();

  router.get('/auth/me', (req, res) => {
    const { id, email, name, role } = req.employee!;
    res.json({ id, email, name, role });
  });

  return router;
}
