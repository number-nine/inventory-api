import { describe, expect, it } from 'vitest';
import { loadConfig } from './config.js';

describe('loadConfig', () => {
  it('uses defaults when no variables are set', () => {
    expect(loadConfig({})).toEqual({
      port: 3000,
      databaseUrl: './data/inventory.db',
      adminEmail: undefined,
      adminPassword: undefined,
      production: false,
    });
  });

  it('overrides defaults with set variables and parses PORT as a number', () => {
    expect(loadConfig({ PORT: '8080', DATABASE_URL: './other.db' })).toMatchObject({
      port: 8080,
      databaseUrl: './other.db',
    });
  });

  it.each(['abc', '0', '65536', '80.5', '-1', ''])('rejects invalid PORT %j', (port) => {
    expect(() => loadConfig({ PORT: port })).toThrow(/PORT/);
  });

  it('rejects an empty DATABASE_URL', () => {
    expect(() => loadConfig({ DATABASE_URL: '' })).toThrow(/DATABASE_URL/);
  });

  it('reads the admin credentials and normalizes the email', () => {
    const config = loadConfig({
      ADMIN_EMAIL: '  Boss@Example.COM ',
      ADMIN_PASSWORD: 'a-long-enough-password',
    });
    expect(config.adminEmail).toBe('boss@example.com');
    expect(config.adminPassword).toBe('a-long-enough-password');
  });

  it.each(['', 'not-an-email', 'a@b', 'a b@c.d'])('rejects invalid ADMIN_EMAIL %j', (email) => {
    expect(() => loadConfig({ ADMIN_EMAIL: email })).toThrow(/ADMIN_EMAIL/);
  });

  it.each(['', 'short', '12345678901'])('rejects invalid ADMIN_PASSWORD %j', (password) => {
    expect(() => loadConfig({ ADMIN_PASSWORD: password })).toThrow(/ADMIN_PASSWORD/);
  });

  it('accepts a password of exactly 12 characters', () => {
    expect(loadConfig({ ADMIN_PASSWORD: '123456789012' }).adminPassword).toBe('123456789012');
  });

  it('sets production only when NODE_ENV is production', () => {
    expect(loadConfig({ NODE_ENV: 'production' }).production).toBe(true);
    expect(loadConfig({ NODE_ENV: 'development' }).production).toBe(false);
  });
});
