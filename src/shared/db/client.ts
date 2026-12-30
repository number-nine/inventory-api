import Database from 'better-sqlite3';
import { drizzle } from 'drizzle-orm/better-sqlite3';
import * as schema from './schema.js';

export function createDb(path: string) {
  return drizzle(new Database(path), { schema });
}

export type Db = ReturnType<typeof createDb>;
