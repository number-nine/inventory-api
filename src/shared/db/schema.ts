import { sql } from 'drizzle-orm';
import {
  type AnySQLiteColumn,
  check,
  index,
  integer,
  sqliteTable,
  text,
  uniqueIndex,
} from 'drizzle-orm/sqlite-core';

export const ROLES = ['admin', 'storekeeper', 'manager'] as const;
export type Role = (typeof ROLES)[number];

export const UNITS = ['piece', 'kilogram'] as const;
export type Unit = (typeof UNITS)[number];

export const MOVEMENT_KINDS = ['receipt', 'write_off'] as const;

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

export const movements = sqliteTable('movements', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  kind: text('kind', { enum: MOVEMENT_KINDS }).notNull(),
  recordedBy: integer('recorded_by')
    .notNull()
    .references(() => employees.id),
  recordedAt: integer('recorded_at', { mode: 'timestamp_ms' }).notNull(),
  comment: text('comment'),
  // Set only on a Correction: the mistaken Movement that it fixes.
  correctsMovementId: integer('corrects_movement_id').references(
    (): AnySQLiteColumn => movements.id,
  ),
});

export const movementLines = sqliteTable(
  'movement_lines',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    movementId: integer('movement_id')
      .notNull()
      .references(() => movements.id),
    productId: integer('product_id')
      .notNull()
      .references(() => products.id),
    // In the smallest step of the Unit: whole pieces or tenths of a kilogram (ADR 0003).
    quantity: integer('quantity').notNull(),
  },
  (table) => [
    uniqueIndex('movement_lines_movement_product_unique').on(table.movementId, table.productId),
    index('movement_lines_product_index').on(table.productId),
    check('movement_lines_quantity_positive', sql`${table.quantity} > 0`),
  ],
);
