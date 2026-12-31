import request from 'supertest';
import { beforeAll, describe, expect, it } from 'vitest';
import { createApp } from '../../app.js';
import { hashPassword } from '../../shared/auth/password.js';
import type { Db } from '../../shared/db/client.js';
import { employees } from '../../shared/db/schema.js';
import { createTestDb } from '../../shared/db/test-db.js';

const PASSWORD = 'correct horse battery';
const ADMIN = 'admin@example.com';
const KEEPER = 'keeper@example.com';
const MANAGER = 'manager@example.com';

const BOLT = { name: 'Bolt M8', sku: 'BOLT-8', unit: 'piece' };
const FLOUR = { name: 'Flour', sku: 'FL-1', unit: 'kilogram' };
const BOLT_ID = 1;
const FLOUR_ID = 2;

let passwordHash: string;
beforeAll(async () => {
  passwordHash = await hashPassword(PASSWORD);
});

async function signIn(db: Db, email: string): Promise<string> {
  const response = await request(createApp({ db }))
    .post('/auth/login')
    .send({ email, password: PASSWORD });
  const header = response.headers['set-cookie'];
  const cookie = Array.isArray(header) ? header[0] : undefined;
  if (cookie === undefined) throw new Error('Sign-in failed');
  return cookie.split(';')[0]!;
}

function post(db: Db, cookie: string, path: string, body: object) {
  return request(createApp({ db })).post(path).set('Cookie', cookie).send(body);
}

function get(db: Db, cookie: string, path: string) {
  return request(createApp({ db })).get(path).set('Cookie', cookie);
}

// A database with one Employee per Role and two Products: BOLT_ID and FLOUR_ID.
async function createWarehouse() {
  const db = createTestDb();
  db.insert(employees)
    .values([
      { email: ADMIN, name: 'Admin', passwordHash, role: 'admin' },
      { email: KEEPER, name: 'Keeper', passwordHash, role: 'storekeeper' },
      { email: MANAGER, name: 'Manager', passwordHash, role: 'manager' },
    ])
    .run();
  const cookie = await signIn(db, KEEPER);
  await post(db, cookie, '/products', BOLT);
  await post(db, cookie, '/products', FLOUR);
  return { db, cookie };
}

function receipt(...lines: { productId: number; quantity: number }[]) {
  return { kind: 'receipt', lines };
}

describe('POST /movements', () => {
  it('records a Receipt and returns the whole Movement', async () => {
    const { db, cookie } = await createWarehouse();
    const before = Date.now();

    const response = await post(db, cookie, '/movements', {
      ...receipt({ productId: FLOUR_ID, quantity: 1.5 }, { productId: BOLT_ID, quantity: 10 }),
      comment: '  Paper no. 7 ',
    });

    expect(response.status).toBe(201);
    expect(response.body).toEqual({
      id: 1,
      kind: 'receipt',
      recordedAt: expect.stringMatching(/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z$/),
      recordedBy: { id: 2, name: 'Keeper' },
      comment: 'Paper no. 7',
      lines: [
        { productId: FLOUR_ID, ...FLOUR, quantity: 1.5 },
        { productId: BOLT_ID, ...BOLT, quantity: 10 },
      ],
    });
    const recordedAt = Date.parse(response.body.recordedAt);
    expect(recordedAt).toBeGreaterThanOrEqual(before);
    expect(recordedAt).toBeLessThanOrEqual(Date.now());
  });

  it('ignores a recorder and a time in the body', async () => {
    const { db, cookie } = await createWarehouse();

    const response = await post(db, cookie, '/movements', {
      ...receipt({ productId: BOLT_ID, quantity: 1 }),
      recordedBy: { id: 1, name: 'Admin' },
      recordedAt: '2001-01-01T00:00:00.000Z',
    });

    expect(response.status).toBe(201);
    expect(response.body.recordedBy).toEqual({ id: 2, name: 'Keeper' });
    expect(response.body.recordedAt).not.toMatch(/^2001/);
  });

  it.each([
    ['kilograms', FLOUR_ID, 0.1],
    ['kilograms', FLOUR_ID, 0.3],
    ['kilograms', FLOUR_ID, 1.1],
    ['kilograms', FLOUR_ID, 999_999.9],
    ['kilograms', FLOUR_ID, 1_000_000],
    ['pieces', BOLT_ID, 1_000_000],
  ])('accepts %s: Product %i, quantity %d', async (_label, productId, quantity) => {
    const { db, cookie } = await createWarehouse();

    const response = await post(db, cookie, '/movements', receipt({ productId, quantity }));

    expect(response.status).toBe(201);
    expect(response.body.lines[0].quantity).toBe(quantity);
  });

  const bolts = { productId: BOLT_ID, quantity: 1 };

  it.each<[string, object]>([
    ['1.55 kilograms', receipt({ productId: FLOUR_ID, quantity: 1.55 })],
    ['0.01 kilograms', receipt({ productId: FLOUR_ID, quantity: 0.01 })],
    ['2.5 pieces', receipt({ productId: BOLT_ID, quantity: 2.5 })],
    ['a zero quantity', receipt({ productId: BOLT_ID, quantity: 0 })],
    ['a negative quantity', receipt({ productId: BOLT_ID, quantity: -1 })],
    ['1000001 pieces', receipt({ productId: BOLT_ID, quantity: 1_000_001 })],
    ['1000000.1 kilograms', receipt({ productId: FLOUR_ID, quantity: 1_000_000.1 })],
    ['a quantity sent as text', { kind: 'receipt', lines: [{ ...bolts, quantity: '1' }] }],
    ['no lines', receipt()],
    ['missing lines', { kind: 'receipt' }],
    ['a repeated Product', receipt(bolts, { productId: FLOUR_ID, quantity: 1 }, bolts)],
    ['an unknown Product after a valid one', receipt(bolts, { productId: 999, quantity: 1 })],
    ['a wrong step after a valid line', receipt(bolts, { productId: FLOUR_ID, quantity: 1.55 })],
    ['an unknown kind', { kind: 'gift', lines: [bolts] }],
    ['a missing kind', { lines: [bolts] }],
    ['a comment of 1001 characters', { ...receipt(bolts), comment: 'c'.repeat(1001) }],
  ])('refuses %s with a 400 and records nothing', async (_label, body) => {
    const { db, cookie } = await createWarehouse();

    const response = await post(db, cookie, '/movements', body);

    expect(response.status).toBe(400);
    expect(response.body).toEqual({
      error: { code: 'validation_error', message: expect.any(String) },
    });
    expect((await get(db, cookie, '/movements/1')).status).toBe(404);
  });

  it('accepts 100 lines and refuses 101', async () => {
    const { db, cookie } = await createWarehouse();
    for (let id = 3; id <= 101; id++) {
      await post(db, cookie, '/products', { ...BOLT, sku: `BOLT-${id}-X` });
    }
    const lines = Array.from({ length: 101 }, (_, i) => ({ productId: i + 1, quantity: 1 }));

    const refused = await post(db, cookie, '/movements', receipt(...lines));
    const accepted = await post(db, cookie, '/movements', receipt(...lines.slice(0, 100)));

    expect(refused.status).toBe(400);
    expect(refused.body.error.code).toBe('validation_error');
    expect(accepted.status).toBe(201);
    expect(accepted.body.lines).toHaveLength(100);
  });

  it.each([
    ['is missing', undefined],
    ['is empty', ''],
    ['is blank', '   '],
  ])('returns the comment as null when it %s', async (_label, comment) => {
    const { db, cookie } = await createWarehouse();

    const response = await post(db, cookie, '/movements', { ...receipt(bolts), comment });

    expect(response.status).toBe(201);
    expect(response.body.comment).toBeNull();
  });

  it('accepts a comment of 1000 characters after trimming', async () => {
    const { db, cookie } = await createWarehouse();
    const comment = 'c'.repeat(1000);

    const response = await post(db, cookie, '/movements', {
      ...receipt(bolts),
      comment: ` ${comment} `,
    });

    expect(response.status).toBe(201);
    expect(response.body.comment).toBe(comment);
  });
});

describe('GET /movements/:id', () => {
  it.each([ADMIN, KEEPER, MANAGER])('returns the recorded Movement to %s', async (email) => {
    const { db, cookie } = await createWarehouse();
    const recorded = await post(
      db,
      cookie,
      '/movements',
      receipt({ productId: FLOUR_ID, quantity: 0.3 }, { productId: BOLT_ID, quantity: 2 }),
    );

    const response = await get(db, await signIn(db, email), `/movements/${recorded.body.id}`);

    expect(response.status).toBe(200);
    expect(response.body).toEqual(recorded.body);
  });

  it.each(['999', 'abc', '1.5'])('answers 404 for the id %s', async (id) => {
    const { db, cookie } = await createWarehouse();
    await post(db, cookie, '/movements', receipt({ productId: BOLT_ID, quantity: 1 }));

    const response = await get(db, cookie, `/movements/${id}`);

    expect(response.status).toBe(404);
    expect(response.body.error.code).toBe('not_found');
  });
});

describe('a recorded Movement', () => {
  it('still shows the name of an Employee who was deactivated later', async () => {
    const { db, cookie } = await createWarehouse();
    await post(db, cookie, '/movements', receipt({ productId: BOLT_ID, quantity: 1 }));
    const admin = await signIn(db, ADMIN);
    const deactivated = await request(createApp({ db }))
      .patch('/employees/2')
      .set('Cookie', admin)
      .send({ active: false });
    expect(deactivated.status).toBe(200);

    const response = await get(db, admin, '/movements/1');

    expect(response.status).toBe(200);
    expect(response.body.recordedBy).toEqual({ id: 2, name: 'Keeper' });
  });

  it.each(['put', 'patch', 'delete'] as const)('cannot be changed with %s', async (method) => {
    const { db, cookie } = await createWarehouse();
    const recorded = await post(
      db,
      cookie,
      '/movements',
      receipt({ productId: BOLT_ID, quantity: 1 }),
    );

    const response = await request(createApp({ db }))
      [method]('/movements/1')
      .set('Cookie', cookie)
      .send(receipt({ productId: BOLT_ID, quantity: 5 }));

    expect(response.status).toBe(404);
    expect((await get(db, cookie, '/movements/1')).body).toEqual(recorded.body);
  });
});

describe('access to Movements', () => {
  it.each([
    ['get', '/movements/1'],
    ['post', '/movements'],
  ] as const)('answers 401 to %s %s without a Session', async (method, path) => {
    const response = await request(createApp({ db: createTestDb() }))[method](path);

    expect(response.status).toBe(401);
    expect(response.body.error.code).toBe('unauthorized');
  });

  it.each([ADMIN, MANAGER])('answers 403 to a Receipt by %s', async (email) => {
    const { db, cookie } = await createWarehouse();

    const response = await post(
      db,
      await signIn(db, email),
      '/movements',
      receipt({ productId: BOLT_ID, quantity: 1 }),
    );

    expect(response.status).toBe(403);
    expect(response.body.error.code).toBe('forbidden');
    expect((await get(db, cookie, '/movements/1')).status).toBe(404);
  });
});
