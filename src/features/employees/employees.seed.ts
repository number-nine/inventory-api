import type { Db } from '../../shared/db/client.js';
import { MIN_PASSWORD_LENGTH, hashPassword } from '../../shared/auth/password.js';
import { employees } from '../../shared/db/schema.js';

export interface AdminCredentials {
  adminEmail: string | undefined;
  adminPassword: string | undefined;
}

// Creates the first Admin when the database has no Employees. Does nothing otherwise.
// Throws a clear error when it must create an Admin but a variable is missing.
export async function seedFirstAdmin(db: Db, credentials: AdminCredentials): Promise<void> {
  if (db.select({ id: employees.id }).from(employees).limit(1).get() !== undefined) return;

  const { adminEmail, adminPassword } = credentials;
  if (adminEmail === undefined) {
    throw new Error('The database has no Employees: set ADMIN_EMAIL to create the first Admin');
  }
  if (adminPassword === undefined) {
    throw new Error('The database has no Employees: set ADMIN_PASSWORD to create the first Admin');
  }

  if (adminPassword.length < MIN_PASSWORD_LENGTH) {
    throw new Error(`ADMIN_PASSWORD must be at least ${MIN_PASSWORD_LENGTH} characters`);
  }

  db.insert(employees)
    .values({
      email: adminEmail,
      name: 'Admin',
      passwordHash: await hashPassword(adminPassword),
      role: 'admin',
    })
    .run();
}
