import { sql } from 'drizzle-orm';
import { integer, sqliteTable, text, uniqueIndex } from 'drizzle-orm/sqlite-core';

export const ROLES = ['admin', 'storekeeper', 'manager'] as const;
export type Role = (typeof ROLES)[number];

export const UNITS = ['piece', 'kilogram'] as const;

export const employees = sqliteTable(
  'employees',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    email: text('email').notNull(),
    name: text('name').notNull(),
    passwordHash: text('password_hash').notNull(),
    role: text('role', { enum: ROLES }).notNull(),
    active: integer('active', { mode: 'boolean' }).notNull().default(true),
  },
  (table) => [uniqueIndex('employees_email_unique').on(sql`lower(${table.email})`)],
);

export const sessions = sqliteTable('sessions', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  tokenHash: text('token_hash').notNull().unique(),
  employeeId: integer('employee_id')
    .notNull()
    .references(() => employees.id),
  expiresAt: integer('expires_at', { mode: 'timestamp' }).notNull(),
});

export const products = sqliteTable(
  'products',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    name: text('name').notNull(),
    sku: text('sku').notNull(),
    unit: text('unit', { enum: UNITS }).notNull(),
  },
  (table) => [uniqueIndex('products_sku_unique').on(sql`lower(${table.sku})`)],
);
