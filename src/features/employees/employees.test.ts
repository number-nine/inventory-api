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
