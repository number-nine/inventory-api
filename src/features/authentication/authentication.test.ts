import request from 'supertest';
import { eq } from 'drizzle-orm';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { createApp } from '../../app.js';
import { hashPassword } from '../../shared/auth/password.js';
import type { Db } from '../../shared/db/client.js';
import { employees, sessions } from '../../shared/db/schema.js';
import { createTestDb } from '../../shared/db/test-db.js';

const PASSWORD = 'correct horse battery';
const DAY_MS = 24 * 60 * 60 * 1000;

let passwordHash: string;
beforeAll(async () => {
  passwordHash = await hashPassword(PASSWORD);
});

afterEach(() => {
  vi.useRealTimers();
});

function createDbWithAdmin(overrides: Partial<typeof employees.$inferInsert> = {}) {
  const db = createTestDb();
  db.insert(employees)
    .values({
      email: 'admin@example.com',
      name: 'Admin',
      passwordHash,
      role: 'admin',
      ...overrides,
    })
    .run();
  return db;
}

function login(db: Db, email = 'admin@example.com', password = PASSWORD, production = false) {
  return request(createApp({ db, production })).post('/auth/login').send({ email, password });
}

function cookieOf(response: request.Response): string {
  const header = response.headers['set-cookie'];
  const cookie = Array.isArray(header) ? header[0] : undefined;
  if (cookie === undefined) throw new Error('No Set-Cookie header');
  return cookie.split(';')[0]!;
}

describe('default deny', () => {
  it('keeps GET /health open without a Session', async () => {
    const response = await request(createApp({ db: createTestDb() })).get('/health');

    expect(response.status).toBe(200);
  });

  it('answers 401 for a path that does not exist', async () => {
    const response = await request(createApp({ db: createTestDb() })).get('/no/such/route');

    expect(response.status).toBe(401);
  });

  it('protects a route added after the authentication middleware', async () => {
    const app = createApp({ db: createTestDb() });
    app.get('/secret', (_req, res) => {
      res.json({ secret: true });
    });

    const response = await request(app).get('/secret');

    expect(response.status).toBe(401);
  });

  it('answers 401 for an unknown token', async () => {
    const response = await request(createApp({ db: createTestDb() }))
      .get('/auth/me')
      .set('Cookie', 'session=not-a-real-token');

    expect(response.status).toBe(401);
  });
});

describe('POST /auth/login', () => {
  it('signs in and sets a cookie with the required flags', async () => {
    const response = await login(createDbWithAdmin());

    expect(response.status).toBe(200);
    const header = response.headers['set-cookie']?.[0] ?? '';
    expect(header).toMatch(/^session=[A-Za-z0-9_-]{43};/);
    expect(header).toContain('HttpOnly');
    expect(header).toContain('SameSite=Lax');
    expect(header).toContain('Path=/');
    expect(header).toContain('Max-Age=604800');
    expect(header).not.toContain('Secure');
  });

  it('sets Secure in production', async () => {
    const response = await login(createDbWithAdmin(), undefined, undefined, true);

    expect(response.headers['set-cookie']?.[0]).toContain('Secure');
  });

  it('does not store the token itself', async () => {
    const db = createDbWithAdmin();
    const response = await login(db);

    const token = cookieOf(response).slice('session='.length);
    const stored = db.select().from(sessions).all();
    expect(stored).toHaveLength(1);
    expect(JSON.stringify(stored)).not.toContain(token);
  });

  it('ignores letter case in the email', async () => {
    const response = await login(createDbWithAdmin(), 'ADMIN@Example.COM');

    expect(response.status).toBe(200);
  });

  it('gives the same 401 for unknown email, wrong password and deactivated Employee', async () => {
    const db = createDbWithAdmin();
    db.insert(employees)
      .values({
        email: 'gone@example.com',
        name: 'Gone',
        passwordHash,
        role: 'manager',
        active: false,
      })
      .run();

    const unknown = await login(db, 'nobody@example.com');
    const wrong = await login(db, 'admin@example.com', 'wrong password!!');
    const deactivated = await login(db, 'gone@example.com');

    for (const response of [unknown, wrong, deactivated]) {
      expect(response.status).toBe(401);
      expect(response.body).toEqual(unknown.body);
      expect(response.headers['set-cookie']).toBeUndefined();
    }
  });

  it('rejects a body without a password with the common error format', async () => {
    const response = await request(createApp({ db: createTestDb() }))
      .post('/auth/login')
      .send({ email: 'admin@example.com' });

    expect(response.status).toBe(400);
    expect(response.body).toEqual({
      error: { code: 'validation_error', message: expect.stringContaining('password') },
    });
  });

  it('rejects malformed JSON with the common error format', async () => {
    const response = await request(createApp({ db: createTestDb() }))
      .post('/auth/login')
      .set('Content-Type', 'application/json')
      .send('{not json');

    expect(response.status).toBe(400);
    expect(response.body).toEqual({
      error: { code: 'invalid_request', message: expect.any(String) },
    });
  });
});

describe('Session lifetime', () => {
  it('lasts seven days from sign-in and is not extended by use', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    const db = createDbWithAdmin();
    const app = createApp({ db });
    const cookie = cookieOf(
      await request(app).post('/auth/login').send({
        email: 'admin@example.com',
        password: PASSWORD,
      }),
    );

    vi.setSystemTime(Date.now() + 6 * DAY_MS);
    expect((await request(app).get('/auth/me').set('Cookie', cookie)).status).toBe(200);

    vi.setSystemTime(Date.now() + 1 * DAY_MS + 1000);
    expect((await request(app).get('/auth/me').set('Cookie', cookie)).status).toBe(401);
  });

  it('deletes an expired Session when it is found', async () => {
    const db = createDbWithAdmin();
    const app = createApp({ db });
    const cookie = cookieOf(
      await request(app).post('/auth/login').send({
        email: 'admin@example.com',
        password: PASSWORD,
      }),
    );
    db.update(sessions)
      .set({ expiresAt: new Date(Date.now() - 1000) })
      .run();

    const response = await request(app).get('/auth/me').set('Cookie', cookie);

    expect(response.status).toBe(401);
    expect(db.select().from(sessions).all()).toHaveLength(0);
  });

  it('stops working for an Employee who is deactivated', async () => {
    const db = createDbWithAdmin();
    const app = createApp({ db });
    const cookie = cookieOf(
      await request(app).post('/auth/login').send({
        email: 'admin@example.com',
        password: PASSWORD,
      }),
    );
    db.update(employees)
      .set({ active: false })
      .where(eq(employees.email, 'admin@example.com'))
      .run();

    const response = await request(app).get('/auth/me').set('Cookie', cookie);

    expect(response.status).toBe(401);
  });
});

describe('GET /auth/me', () => {
  it('returns id, email, name and Role, and no password hash', async () => {
    const db = createDbWithAdmin();
    const app = createApp({ db });
    const cookie = cookieOf(
      await request(app).post('/auth/login').send({
        email: 'admin@example.com',
        password: PASSWORD,
      }),
    );

    const response = await request(app).get('/auth/me').set('Cookie', cookie);

    expect(response.status).toBe(200);
    expect(response.body).toEqual({
      id: expect.any(Number),
      email: 'admin@example.com',
      name: 'Admin',
      role: 'admin',
    });
  });

  it('finds the cookie among other cookies', async () => {
    const db = createDbWithAdmin();
    const app = createApp({ db });
    const cookie = cookieOf(
      await request(app).post('/auth/login').send({
        email: 'admin@example.com',
        password: PASSWORD,
      }),
    );

    const response = await request(app)
      .get('/auth/me')
      .set('Cookie', `theme=dark; ${cookie}; other=1`);

    expect(response.status).toBe(200);
  });
});

describe('error format', () => {
  it('uses the common shape for 401 on a protected route', async () => {
    const response = await request(createApp({ db: createTestDb() })).get('/auth/me');

    expect(response.status).toBe(401);
    expect(response.body).toEqual({
      error: { code: 'unauthorized', message: expect.any(String) },
    });
  });

  it('uses the common shape for 404 when signed in', async () => {
    const db = createDbWithAdmin();
    const app = createApp({ db });
    const cookie = cookieOf(
      await request(app).post('/auth/login').send({
        email: 'admin@example.com',
        password: PASSWORD,
      }),
    );

    const response = await request(app).get('/no/such/route').set('Cookie', cookie);

    expect(response.status).toBe(404);
    expect(response.body).toEqual({
      error: { code: 'not_found', message: expect.any(String) },
    });
  });
});
