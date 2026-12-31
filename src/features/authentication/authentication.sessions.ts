import { createHash, randomBytes } from 'node:crypto';
import { and, eq, ne } from 'drizzle-orm';
import type { Db } from '../../shared/db/client.js';
import { employees, sessions } from '../../shared/db/schema.js';
import type { AuthenticatedEmployee } from '../../shared/auth/authenticated-employee.js';
import { SESSION_MAX_AGE_SECONDS } from './authentication.cookie.js';

function hashToken(token: string): string {
  return createHash('sha256').update(token).digest('hex');
}

// Creates a Session that expires seven days from now. Returns the raw token.
// Only the hash of the token is stored.
export function createSession(db: Db, employeeId: number): string {
  const token = randomBytes(32).toString('base64url');
  db.insert(sessions)
    .values({
      tokenHash: hashToken(token),
      employeeId,
      expiresAt: new Date(Date.now() + SESSION_MAX_AGE_SECONDS * 1000),
    })
    .run();
  return token;
}

export function deleteSession(db: Db, sessionId: number): void {
  db.delete(sessions).where(eq(sessions.id, sessionId)).run();
}

// Deletes every Session of an Employee except the one given.
export function deleteOtherSessions(
  db: Pick<Db, 'delete'>,
  employeeId: number,
  keepSessionId: number,
): void {
  db.delete(sessions)
    .where(and(eq(sessions.employeeId, employeeId), ne(sessions.id, keepSessionId)))
    .run();
}

// Finds the Employee of a valid Session. Deletes the Session row when it is expired.
// A Session of a deactivated Employee is not valid.
export function findSession(
  db: Db,
  token: string,
): { sessionId: number; employee: AuthenticatedEmployee } | undefined {
  const row = db
    .select({
      sessionId: sessions.id,
      expiresAt: sessions.expiresAt,
      active: employees.active,
      id: employees.id,
      email: employees.email,
      name: employees.name,
      role: employees.role,
    })
    .from(sessions)
    .innerJoin(employees, eq(employees.id, sessions.employeeId))
    .where(eq(sessions.tokenHash, hashToken(token)))
    .get();
  if (row === undefined) return undefined;
  if (row.expiresAt.getTime() <= Date.now()) {
    db.delete(sessions).where(eq(sessions.id, row.sessionId)).run();
    return undefined;
  }
  if (!row.active) return undefined;
  const { id, email, name, role } = row;
  return { sessionId: row.sessionId, employee: { id, email, name, role } };
}
