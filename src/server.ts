import { mkdirSync } from 'node:fs';
import { dirname } from 'node:path';
import { migrate } from 'drizzle-orm/better-sqlite3/migrator';
import { createApp } from './app.js';
import { loadConfig } from './config.js';
import { seedFirstAdmin } from './features/employees/employees.seed.js';
import { createDb } from './shared/db/client.js';

async function main() {
  const config = loadConfig(process.env);

  mkdirSync(dirname(config.databaseUrl), { recursive: true });
  const db = createDb(config.databaseUrl);
  migrate(db, { migrationsFolder: './drizzle' });
  await seedFirstAdmin(db, config);

  createApp({ db, production: config.production }).listen(config.port, () => {
    console.log(`Listening on port ${config.port}`);
  });
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
});
