import { mkdirSync } from 'node:fs';
import { dirname } from 'node:path';
import { migrate } from 'drizzle-orm/better-sqlite3/migrator';
import { createApp } from './app.js';
import { loadConfig } from './config.js';
import { createDb } from './shared/db/client.js';

const config = loadConfig(process.env);

mkdirSync(dirname(config.databaseUrl), { recursive: true });
const db = createDb(config.databaseUrl);
migrate(db, { migrationsFolder: './drizzle' });

createApp({ db }).listen(config.port, () => {
  console.log(`Listening on port ${config.port}`);
});
