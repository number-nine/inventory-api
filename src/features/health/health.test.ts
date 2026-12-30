import request from 'supertest';
import { describe, expect, it } from 'vitest';
import { createApp } from '../../app.js';
import { createDb } from '../../shared/db/client.js';

describe('GET /health', () => {
  it('returns 200 and status ok when the database works', async () => {
    const app = createApp({ db: createDb(':memory:') });

    const response = await request(app).get('/health');

    expect(response.status).toBe(200);
    expect(response.body).toEqual({ status: 'ok' });
  });

  it('returns 503 when the database fails', async () => {
    const db = createDb(':memory:');
    db.run = () => {
      throw new Error('database is down');
    };
    const app = createApp({ db });

    const response = await request(app).get('/health');

    expect(response.status).toBe(503);
    expect(response.body).toEqual({ status: 'error' });
  });
});
