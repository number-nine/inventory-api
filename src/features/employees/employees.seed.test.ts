import { describe, expect, it } from 'vitest';
import { verifyPassword } from '../../shared/auth/password.js';
import { createTestDb } from '../../shared/db/test-db.js';
import { employees } from '../../shared/db/schema.js';
import { seedFirstAdmin } from './employees.seed.js';

const credentials = { adminEmail: 'boss@example.com', adminPassword: 'a-long-enough-password' };

describe('seedFirstAdmin', () => {
  it('creates an active Admin who can verify the configured password when the database is empty', async () => {
    const db = createTestDb();

    await seedFirstAdmin(db, credentials);

    const rows = db.select().from(employees).all();
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ email: 'boss@example.com', role: 'admin', active: true });
    expect(await verifyPassword(credentials.adminPassword, rows[0]!.passwordHash)).toBe(true);
  });

  it('does nothing when an Employee already exists, even without credentials', async () => {
    const db = createTestDb();
    await seedFirstAdmin(db, credentials);

    await seedFirstAdmin(db, { adminEmail: undefined, adminPassword: undefined });
    await seedFirstAdmin(db, {
      adminEmail: 'other@example.com',
      adminPassword: 'another-long-password',
    });

    const rows = db.select().from(employees).all();
    expect(rows).toHaveLength(1);
    expect(rows[0]!.email).toBe('boss@example.com');
  });

  it('fails naming ADMIN_EMAIL when the database is empty and the email is missing', async () => {
    const db = createTestDb();

    await expect(
      seedFirstAdmin(db, { adminEmail: undefined, adminPassword: credentials.adminPassword }),
    ).rejects.toThrow(/ADMIN_EMAIL/);
    expect(db.select().from(employees).all()).toHaveLength(0);
  });

  it('fails naming ADMIN_PASSWORD when the database is empty and the password is missing', async () => {
    const db = createTestDb();

    await expect(
      seedFirstAdmin(db, { adminEmail: credentials.adminEmail, adminPassword: undefined }),
    ).rejects.toThrow(/ADMIN_PASSWORD/);
  });
});

describe('seedFirstAdmin with a weak password', () => {
  it('refuses a password shorter than 12 characters', async () => {
    const db = createTestDb();

    await expect(
      seedFirstAdmin(db, { adminEmail: 'boss@example.com', adminPassword: 'short' }),
    ).rejects.toThrow(/ADMIN_PASSWORD/);
    expect(db.select().from(employees).all()).toHaveLength(0);
  });
});
