import { describe, expect, it } from 'vitest';
import { loadConfig } from './config.js';

describe('loadConfig', () => {
  it('uses defaults when no variables are set', () => {
    expect(loadConfig({})).toEqual({ port: 3000, databaseUrl: './data/inventory.db' });
  });

  it('overrides defaults with set variables and parses PORT as a number', () => {
    expect(loadConfig({ PORT: '8080', DATABASE_URL: './other.db' })).toEqual({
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
});
