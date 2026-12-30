import { MIN_PASSWORD_LENGTH } from './shared/auth/password.js';

export interface Config {
  port: number;
  databaseUrl: string;
  adminEmail: string | undefined;
  adminPassword: string | undefined;
  production: boolean;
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

function parseAdminEmail(value: string | undefined): string | undefined {
  if (value === undefined) return undefined;
  const email = value.trim().toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    throw new Error('ADMIN_EMAIL must be a valid email address');
  }
  return email;
}

function parseAdminPassword(value: string | undefined): string | undefined {
  if (value === undefined) return undefined;
  if (value.length < MIN_PASSWORD_LENGTH) {
    throw new Error(`ADMIN_PASSWORD must be at least ${MIN_PASSWORD_LENGTH} characters`);
  }
  return value;
}

export function loadConfig(env: Record<string, string | undefined>): Config {
  return {
    port: parsePort(env.PORT),
    databaseUrl: parseDatabaseUrl(env.DATABASE_URL),
    adminEmail: parseAdminEmail(env.ADMIN_EMAIL),
    adminPassword: parseAdminPassword(env.ADMIN_PASSWORD),
    production: env.NODE_ENV === 'production',
  };
}
