import request from 'supertest';
import { beforeAll, describe, expect, it } from 'vitest';
import { createApp } from '../../app.js';
import { hashPassword } from '../../shared/auth/password.js';
import type { Db } from '../../shared/db/client.js';
import { employees } from '../../shared/db/schema.js';
import { createTestDb } from '../../shared/db/test-db.js';

const PASSWORD = 'correct horse battery';

let passwordHash: string;
beforeAll(async () => {
  passwordHash = await hashPassword(PASSWORD);
});

function createDbWithStaff() {
  const db = createTestDb();
  db.insert(employees)
    .values([
      { email: 'admin@example.com', name: 'Admin', passwordHash, role: 'admin' },
      { email: 'keeper@example.com', name: 'Keeper', passwordHash, role: 'storekeeper' },
      { email: 'manager@example.com', name: 'Manager', passwordHash, role: 'manager' },
    ])
    .run();
  return db;
}

async function signIn(db: Db, email: string, password = PASSWORD): Promise<string> {
  const response = await request(createApp({ db })).post('/auth/login').send({ email, password });
  const header = response.headers['set-cookie'];
  const cookie = Array.isArray(header) ? header[0] : undefined;
  if (cookie === undefined) throw new Error('Sign-in failed');
  return cookie.split(';')[0]!;
}

const newEmployee = {
  email: 'new@example.com',
  name: 'New Person',
  role: 'storekeeper',
  password: 'a-long-initial-password',
};

describe('GET /employees', () => {
  it('lists all Employees for an Admin, without password hashes', async () => {
    const db = createDbWithStaff();
    const cookie = await signIn(db, 'admin@example.com');

    const response = await request(createApp({ db })).get('/employees').set('Cookie', cookie);

    expect(response.status).toBe(200);
    expect(response.body).toEqual([
      { id: 1, email: 'admin@example.com', name: 'Admin', role: 'admin', active: true },
      { id: 2, email: 'keeper@example.com', name: 'Keeper', role: 'storekeeper', active: true },
      { id: 3, email: 'manager@example.com', name: 'Manager', role: 'manager', active: true },
    ]);
    expect(JSON.stringify(response.body)).not.toContain('scrypt');
  });

  it('answers 401 without a Session', async () => {
    const response = await request(createApp({ db: createDbWithStaff() })).get('/employees');

    expect(response.status).toBe(401);
  });

  it.each(['keeper@example.com', 'manager@example.com'])('answers 403 for %s', async (email) => {
    const db = createDbWithStaff();
    const cookie = await signIn(db, email);

    const response = await request(createApp({ db })).get('/employees').set('Cookie', cookie);

    expect(response.status).toBe(403);
    expect(response.body.error.code).toBe('forbidden');
  });
});

describe('POST /employees', () => {
  it('creates an Employee for an Admin and returns it without the password hash', async () => {
    const db = createDbWithStaff();
    const cookie = await signIn(db, 'admin@example.com');

    const response = await request(createApp({ db }))
      .post('/employees')
      .set('Cookie', cookie)
      .send(newEmployee);

    expect(response.status).toBe(201);
    expect(response.body).toEqual({
      id: 4,
      email: 'new@example.com',
      name: 'New Person',
      role: 'storekeeper',
      active: true,
    });
  });

  it('lets the new Employee sign in with the given password', async () => {
    const db = createDbWithStaff();
    const cookie = await signIn(db, 'admin@example.com');
    await request(createApp({ db })).post('/employees').set('Cookie', cookie).send(newEmployee);

    const response = await request(createApp({ db }))
      .post('/auth/login')
      .send({ email: 'new@example.com', password: newEmployee.password });

    expect(response.status).toBe(200);
  });

  it('answers 401 without a Session', async () => {
    const response = await request(createApp({ db: createDbWithStaff() }))
      .post('/employees')
      .send(newEmployee);

    expect(response.status).toBe(401);
  });

  it.each(['keeper@example.com', 'manager@example.com'])(
    'answers 403 for %s and creates nothing',
    async (email) => {
      const db = createDbWithStaff();
      const cookie = await signIn(db, email);

      const response = await request(createApp({ db }))
        .post('/employees')
        .set('Cookie', cookie)
        .send(newEmployee);

      expect(response.status).toBe(403);
      const admin = await signIn(db, 'admin@example.com');
      const list = await request(createApp({ db })).get('/employees').set('Cookie', admin);
      expect(list.body).toHaveLength(3);
    },
  );

  it.each([
    ['an exact duplicate email', 'keeper@example.com'],
    ['a duplicate email in other letter case', 'KEEPER@Example.COM'],
  ])('refuses %s with a 409 in the common error format', async (_label, email) => {
    const db = createDbWithStaff();
    const cookie = await signIn(db, 'admin@example.com');

    const response = await request(createApp({ db }))
      .post('/employees')
      .set('Cookie', cookie)
      .send({ ...newEmployee, email });

    expect(response.status).toBe(409);
    expect(response.body).toEqual({
      error: { code: 'email_taken', message: expect.any(String) },
    });
  });

  it.each([
    ['an invalid email', { email: 'not-an-email' }],
    ['an unknown Role', { role: 'owner' }],
    ['a password of 11 characters', { password: '12345678901' }],
    ['a missing name', { name: undefined }],
  ])('refuses %s with a 400 in the common error format', async (_label, change) => {
    const db = createDbWithStaff();
    const cookie = await signIn(db, 'admin@example.com');

    const response = await request(createApp({ db }))
      .post('/employees')
      .set('Cookie', cookie)
      .send({ ...newEmployee, ...change });

    expect(response.status).toBe(400);
    expect(response.body).toEqual({
      error: { code: 'validation_error', message: expect.any(String) },
    });
  });
});

describe('PATCH /employees/:id', () => {
  const KEEPER_ID = 2;
  const ADMIN_ID = 1;

  function patch(db: Db, cookie: string, id: number | string, body: unknown) {
    return request(createApp({ db }))
      .patch(`/employees/${id}`)
      .set('Cookie', cookie)
      .send(body as object);
  }

  async function cookieStatus(db: Db, cookie: string) {
    const response = await request(createApp({ db })).get('/auth/me').set('Cookie', cookie);
    return response.status;
  }

  it('changes name, Role and active flag and returns the Employee without the hash', async () => {
    const db = createDbWithStaff();
    const cookie = await signIn(db, 'admin@example.com');

    const response = await patch(db, cookie, KEEPER_ID, {
      name: 'Renamed',
      role: 'manager',
      active: false,
    });

    expect(response.status).toBe(200);
    expect(response.body).toEqual({
      id: KEEPER_ID,
      email: 'keeper@example.com',
      name: 'Renamed',
      role: 'manager',
      active: false,
    });
    expect(JSON.stringify(response.body)).not.toContain('scrypt');
  });

  it('answers 404 for an unknown id', async () => {
    const db = createDbWithStaff();
    const cookie = await signIn(db, 'admin@example.com');

    const response = await patch(db, cookie, 999, { name: 'X' });

    expect(response.status).toBe(404);
    expect(response.body.error.code).toBe('not_found');
  });

  it('answers 404 for an id that is not a number', async () => {
    const db = createDbWithStaff();
    const cookie = await signIn(db, 'admin@example.com');

    const response = await patch(db, cookie, 'abc', { name: 'X' });

    expect(response.status).toBe(404);
  });

  it.each([
    ['an unknown Role', { role: 'owner' }],
    ['a password of 11 characters', { password: '12345678901' }],
    ['an empty name', { name: '  ' }],
    ['a non-boolean active flag', { active: 'no' }],
  ])('refuses %s with a 400 in the common error format', async (_label, body) => {
    const db = createDbWithStaff();
    const cookie = await signIn(db, 'admin@example.com');

    const response = await patch(db, cookie, KEEPER_ID, body);

    expect(response.status).toBe(400);
    expect(response.body).toEqual({
      error: { code: 'validation_error', message: expect.any(String) },
    });
  });

  it('deletes all Sessions of the Employee when they are deactivated', async () => {
    const db = createDbWithStaff();
    const adminCookie = await signIn(db, 'admin@example.com');
    const keeperCookie = await signIn(db, 'keeper@example.com');
    const keeperCookie2 = await signIn(db, 'keeper@example.com');

    await patch(db, adminCookie, KEEPER_ID, { active: false });

    expect(await cookieStatus(db, keeperCookie)).toBe(401);
    expect(await cookieStatus(db, keeperCookie2)).toBe(401);
    expect(await cookieStatus(db, adminCookie)).toBe(200);
  });

  it('deletes all Sessions of the Employee when their Role changes', async () => {
    const db = createDbWithStaff();
    const adminCookie = await signIn(db, 'admin@example.com');
    const keeperCookie = await signIn(db, 'keeper@example.com');

    await patch(db, adminCookie, KEEPER_ID, { role: 'manager' });

    expect(await cookieStatus(db, keeperCookie)).toBe(401);
  });

  it('deletes all Sessions and sets the new password when the password changes', async () => {
    const db = createDbWithStaff();
    const adminCookie = await signIn(db, 'admin@example.com');
    const keeperCookie = await signIn(db, 'keeper@example.com');

    const response = await patch(db, adminCookie, KEEPER_ID, { password: 'a-brand-new-password' });

    expect(response.status).toBe(200);
    expect(await cookieStatus(db, keeperCookie)).toBe(401);
    const oldLogin = await request(createApp({ db }))
      .post('/auth/login')
      .send({ email: 'keeper@example.com', password: PASSWORD });
    expect(oldLogin.status).toBe(401);
    const newLogin = await request(createApp({ db }))
      .post('/auth/login')
      .send({ email: 'keeper@example.com', password: 'a-brand-new-password' });
    expect(newLogin.status).toBe(200);
  });

  it('keeps the Sessions of the Employee when only the name changes', async () => {
    const db = createDbWithStaff();
    const adminCookie = await signIn(db, 'admin@example.com');
    const keeperCookie = await signIn(db, 'keeper@example.com');

    await patch(db, adminCookie, KEEPER_ID, { name: 'Renamed' });

    expect(await cookieStatus(db, keeperCookie)).toBe(200);
  });

  it('keeps the Sessions when the sent Role and active flag equal the current ones', async () => {
    const db = createDbWithStaff();
    const adminCookie = await signIn(db, 'admin@example.com');
    const keeperCookie = await signIn(db, 'keeper@example.com');

    await patch(db, adminCookie, KEEPER_ID, { name: 'Same', role: 'storekeeper', active: true });

    expect(await cookieStatus(db, keeperCookie)).toBe(200);
  });

  it('blocks sign-in of a deactivated Employee and allows it again after reactivation', async () => {
    const db = createDbWithStaff();
    const adminCookie = await signIn(db, 'admin@example.com');
    const login = () =>
      request(createApp({ db }))
        .post('/auth/login')
        .send({ email: 'keeper@example.com', password: PASSWORD });

    await patch(db, adminCookie, KEEPER_ID, { active: false });
    expect((await login()).status).toBe(401);

    await patch(db, adminCookie, KEEPER_ID, { active: true });
    expect((await login()).status).toBe(200);
  });

  describe('last active Admin protection', () => {
    it.each([
      ['deactivating', { active: false }],
      ['demoting', { role: 'manager' }],
    ])('refuses %s the only active Admin (self) with 409', async (_label, body) => {
      const db = createDbWithStaff();
      const cookie = await signIn(db, 'admin@example.com');

      const response = await patch(db, cookie, ADMIN_ID, body);

      expect(response.status).toBe(409);
      expect(response.body.error.code).toBe('last_admin');
      expect(await cookieStatus(db, cookie)).toBe(200);
    });

    it('still counts an inactive Admin as no Admin', async () => {
      const db = createDbWithStaff();
      db.insert(employees)
        .values({
          email: 'old@example.com',
          name: 'Old',
          passwordHash,
          role: 'admin',
          active: false,
        })
        .run();
      const cookie = await signIn(db, 'admin@example.com');

      const response = await patch(db, cookie, ADMIN_ID, { role: 'manager' });

      expect(response.status).toBe(409);
    });

    it.each([
      ['deactivate', { active: false }],
      ['demote', { role: 'storekeeper' }],
    ])('lets an Admin %s themselves while another active Admin exists', async (_label, body) => {
      const db = createDbWithStaff();
      db.insert(employees)
        .values({ email: 'admin2@example.com', name: 'Admin 2', passwordHash, role: 'admin' })
        .run();
      const cookie = await signIn(db, 'admin@example.com');

      const response = await patch(db, cookie, ADMIN_ID, body);

      expect(response.status).toBe(200);
      expect(await cookieStatus(db, cookie)).toBe(401);
    });

    it('allows changes that keep the only Admin active', async () => {
      const db = createDbWithStaff();
      const cookie = await signIn(db, 'admin@example.com');

      const response = await patch(db, cookie, ADMIN_ID, { name: 'Boss', role: 'admin' });

      expect(response.status).toBe(200);
    });
  });

  it('answers 401 without a Session', async () => {
    const response = await request(createApp({ db: createDbWithStaff() }))
      .patch('/employees/2')
      .send({ name: 'X' });

    expect(response.status).toBe(401);
  });

  it.each(['keeper@example.com', 'manager@example.com'])('answers 403 for %s', async (email) => {
    const db = createDbWithStaff();
    const cookie = await signIn(db, email);

    const response = await patch(db, cookie, KEEPER_ID, { name: 'X' });

    expect(response.status).toBe(403);
  });

  it('has no endpoint that deletes an Employee', async () => {
    const db = createDbWithStaff();
    const cookie = await signIn(db, 'admin@example.com');

    const response = await request(createApp({ db }))
      .delete(`/employees/${KEEPER_ID}`)
      .set('Cookie', cookie);

    expect(response.status).toBe(404);
    const list = await request(createApp({ db })).get('/employees').set('Cookie', cookie);
    expect(list.body).toHaveLength(3);
  });
});
