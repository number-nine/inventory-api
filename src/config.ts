export interface Config {
  port: number;
  databaseUrl: string;
}

function parsePort(value: string | undefined): number {
  if (value === undefined) return 3000;
  const port = Number(value);
  if (value === '' || !Number.isInteger(port) || port < 1 || port > 65535) {
    throw new Error(`PORT must be an integer from 1 to 65535, got "${value}"`);
  }
  return port;
}

function parseDatabaseUrl(value: string | undefined): string {
  if (value === undefined) return './data/inventory.db';
  if (value === '') throw new Error('DATABASE_URL must not be empty');
  return value;
}

export function loadConfig(env: Record<string, string | undefined>): Config {
  return {
    port: parsePort(env.PORT),
    databaseUrl: parseDatabaseUrl(env.DATABASE_URL),
  };
}
