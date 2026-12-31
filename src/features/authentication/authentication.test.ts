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

describe('POST /auth/logout', () => {
  it('ends the Session, clears the cookie and makes the old cookie useless', async () => {
    const db = createDbWithAdmin();
    const app = createApp({ db });
    const cookie = cookieOf(await login(db));

    const response = await request(app).post('/auth/logout').set('Cookie', cookie);

    expect(response.status).toBe(204);
    const header = response.headers['set-cookie']?.[0] ?? '';
    expect(header).toMatch(/^session=;/);
    expect(header).toContain('Max-Age=0');
    expect(header).toContain('HttpOnly');
    expect(header).toContain('Path=/');
    expect((await request(app).get('/auth/me').set('Cookie', cookie)).status).toBe(401);
  });

  it('sets Secure on the cleared cookie in production', async () => {
    const db = createDbWithAdmin();
    const cookie = cookieOf(await login(db, undefined, undefined, true));

    const response = await request(createApp({ db, production: true }))
      .post('/auth/logout')
      .set('Cookie', cookie);

    expect(response.headers['set-cookie']?.[0]).toContain('Secure');
  });

  it('keeps the other Sessions of the Employee', async () => {
    const db = createDbWithAdmin();
    const app = createApp({ db });
    const first = cookieOf(await login(db));
    const second = cookieOf(await login(db));

    await request(app).post('/auth/logout').set('Cookie', first);

    expect((await request(app).get('/auth/me').set('Cookie', second)).status).toBe(200);
  });

  it('answers 401 without a Session', async () => {
    const response = await request(createApp({ db: createTestDb() })).post('/auth/logout');

    expect(response.status).toBe(401);
  });
});

describe('POST /auth/change-password', () => {
  const NEW_PASSWORD = 'a brand new password';

  function changePassword(
    app: ReturnType<typeof createApp>,
    cookie: string,
    body: Record<string, unknown>,
  ) {
    return request(app).post('/auth/change-password').set('Cookie', cookie).send(body);
  }

  it('changes the password: the new one signs in and the old one does not', async () => {
    const db = createDbWithAdmin();
    const app = createApp({ db });
    const cookie = cookieOf(await login(db));

    const response = await changePassword(app, cookie, {
      oldPassword: PASSWORD,
      newPassword: NEW_PASSWORD,
    });

    expect(response.status).toBe(204);
    expect((await login(db, 'admin@example.com', NEW_PASSWORD)).status).toBe(200);
    expect((await login(db, 'admin@example.com', PASSWORD)).status).toBe(401);
  });

  it('refuses a wrong old password and changes nothing', async () => {
    const db = createDbWithAdmin();
    const app = createApp({ db });
    const cookie = cookieOf(await login(db));

    const response = await changePassword(app, cookie, {
      oldPassword: 'not the old password',
      newPassword: NEW_PASSWORD,
    });

    expect(response.status).toBe(400);
    expect(response.body).toEqual({
      error: { code: 'wrong_old_password', message: expect.any(String) },
    });
    expect((await login(db)).status).toBe(200);
    expect((await login(db, 'admin@example.com', NEW_PASSWORD)).status).toBe(401);
    expect((await request(app).get('/auth/me').set('Cookie', cookie)).status).toBe(200);
  });

  it('refuses a new password shorter than 12 characters with the common error format', async () => {
    const db = createDbWithAdmin();
    const app = createApp({ db });
    const cookie = cookieOf(await login(db));

    const response = await changePassword(app, cookie, {
      oldPassword: PASSWORD,
      newPassword: 'short-11-ch',
    });

    expect(response.status).toBe(400);
    expect(response.body).toEqual({
      error: { code: 'validation_error', message: expect.stringContaining('newPassword') },
    });
    expect((await login(db)).status).toBe(200);
  });

  it('refuses a body without the old password', async () => {
    const db = createDbWithAdmin();
    const cookie = cookieOf(await login(db));

    const response = await changePassword(createApp({ db }), cookie, {
      newPassword: NEW_PASSWORD,
    });

    expect(response.status).toBe(400);
    expect(response.body.error.code).toBe('validation_error');
  });

  it('ends the other Sessions of the Employee and keeps the current one', async () => {
    const db = createDbWithAdmin();
    const app = createApp({ db });
    const current = cookieOf(await login(db));
    const other = cookieOf(await login(db));

    await changePassword(app, current, { oldPassword: PASSWORD, newPassword: NEW_PASSWORD });

    expect((await request(app).get('/auth/me').set('Cookie', current)).status).toBe(200);
    expect((await request(app).get('/auth/me').set('Cookie', other)).status).toBe(401);
  });

  it('does not affect the Sessions of other Employees', async () => {
    const db = createDbWithAdmin();
    db.insert(employees)
      .values({ email: 'worker@example.com', name: 'Worker', passwordHash, role: 'storekeeper' })
      .run();
    const app = createApp({ db });
    const admin = cookieOf(await login(db));
    const worker = cookieOf(await login(db, 'worker@example.com'));

    await changePassword(app, admin, { oldPassword: PASSWORD, newPassword: NEW_PASSWORD });

    expect((await request(app).get('/auth/me').set('Cookie', worker)).status).toBe(200);
    expect((await login(db, 'worker@example.com')).status).toBe(200);
  });

  it('answers 401 without a Session', async () => {
    const response = await request(createApp({ db: createTestDb() }))
      .post('/auth/change-password')
      .send({ oldPassword: PASSWORD, newPassword: NEW_PASSWORD });

    expect(response.status).toBe(401);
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
