import { migrate } from 'drizzle-orm/better-sqlite3/migrator';
import { createDb } from './client.js';

// In-memory database with all drizzle migrations applied. For tests only.
export function createTestDb() {
  const db = createDb(':memory:');
  migrate(db, { migrationsFolder: './drizzle' });
  return db;
}
