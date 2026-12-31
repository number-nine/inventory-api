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

let passwordHash: string;
beforeAll(async () => {
  passwordHash = await hashPassword(PASSWORD);
});

function createDbWithStaff() {
  const db = createTestDb();
  db.insert(employees)
    .values([
      { email: ADMIN, name: 'Admin', passwordHash, role: 'admin' },
      { email: KEEPER, name: 'Keeper', passwordHash, role: 'storekeeper' },
      { email: MANAGER, name: 'Manager', passwordHash, role: 'manager' },
    ])
    .run();
  return db;
}

async function signIn(db: Db, email: string): Promise<string> {
  const response = await request(createApp({ db }))
    .post('/auth/login')
    .send({ email, password: PASSWORD });
  const header = response.headers['set-cookie'];
  const cookie = Array.isArray(header) ? header[0] : undefined;
  if (cookie === undefined) throw new Error('Sign-in failed');
  return cookie.split(';')[0]!;
}

const bolt = { name: 'Bolt M8', sku: 'BOLT-8', unit: 'piece' };

const invalidFields: [string, object][] = [
  ['an empty name', { name: '  ' }],
  ['a name of 201 characters', { name: 'n'.repeat(201) }],
  ['an empty SKU', { sku: '  ' }],
  ['an SKU of 65 characters', { sku: 'S'.repeat(65) }],
  ['an SKU with Cyrillic letters', { sku: '\u0412OLT-8' }],
  ['an SKU with a space inside', { sku: 'BOLT 8' }],
  ['an unknown Unit', { unit: 'litre' }],
];

function post(db: Db, cookie: string, body: object) {
  return request(createApp({ db })).post('/products').set('Cookie', cookie).send(body);
}

describe('POST /products', () => {
  it('creates a Product for a Storekeeper and returns it', async () => {
    const db = createDbWithStaff();
    const cookie = await signIn(db, KEEPER);

    const response = await post(db, cookie, bolt);

    expect(response.status).toBe(201);
    expect(response.body).toEqual({
      id: 1,
      name: 'Bolt M8',
      sku: 'BOLT-8',
      unit: 'piece',
      balance: 0,
    });
  });

  it('trims the name and SKU and keeps the SKU as typed', async () => {
    const db = createDbWithStaff();
    const cookie = await signIn(db, KEEPER);

    const response = await post(db, cookie, {
      name: '  Flour ',
      sku: ' aB-1_2.3/4 ',
      unit: 'kilogram',
    });

    expect(response.status).toBe(201);
    expect(response.body).toEqual({
      id: 1,
      name: 'Flour',
      sku: 'aB-1_2.3/4',
      unit: 'kilogram',
      balance: 0,
    });
  });

  it('accepts a name of 200 and an SKU of 64 characters', async () => {
    const db = createDbWithStaff();
    const cookie = await signIn(db, KEEPER);

    const response = await post(db, cookie, {
      ...bolt,
      name: 'n'.repeat(200),
      sku: 'S'.repeat(64),
    });

    expect(response.status).toBe(201);
  });

  it.each(invalidFields)('refuses %s with a 400', async (_label, change) => {
    const db = createDbWithStaff();
    const cookie = await signIn(db, KEEPER);

    const response = await post(db, cookie, { ...bolt, ...change });

    expect(response.status).toBe(400);
    expect(response.body).toEqual({
      error: { code: 'validation_error', message: expect.any(String) },
    });
  });

  it.each(['name', 'sku', 'unit'])('refuses a missing %s with a 400', async (field) => {
    const db = createDbWithStaff();
    const cookie = await signIn(db, KEEPER);

    const response = await post(db, cookie, { ...bolt, [field]: undefined });

    expect(response.status).toBe(400);
  });

  it.each(['BOLT-8', 'bolt-8'])('refuses the taken SKU BOLT-8 sent as %s', async (sku) => {
    const db = createDbWithStaff();
    const cookie = await signIn(db, KEEPER);
    await post(db, cookie, bolt);

    const response = await post(db, cookie, { ...bolt, sku });

    expect(response.status).toBe(409);
    expect(response.body).toEqual({ error: { code: 'sku_taken', message: expect.any(String) } });
  });
});

describe('GET /products', () => {
  it.each([ADMIN, KEEPER, MANAGER])('lists all Products ordered by SKU for %s', async (email) => {
    const db = createDbWithStaff();
    const keeper = await signIn(db, KEEPER);
    await post(db, keeper, { name: 'Third', sku: 'C-1', unit: 'piece' });
    await post(db, keeper, { name: 'Second', sku: 'b-1', unit: 'kilogram' });
    await post(db, keeper, { name: 'First', sku: 'A-1', unit: 'piece' });
    const cookie = await signIn(db, email);

    const response = await request(createApp({ db })).get('/products').set('Cookie', cookie);

    expect(response.status).toBe(200);
    expect(response.body).toEqual([
      { id: 3, name: 'First', sku: 'A-1', unit: 'piece', balance: 0 },
      { id: 2, name: 'Second', sku: 'b-1', unit: 'kilogram', balance: 0 },
      { id: 1, name: 'Third', sku: 'C-1', unit: 'piece', balance: 0 },
    ]);
  });
});

describe('GET /products/:id', () => {
  it.each([ADMIN, KEEPER, MANAGER])('returns one Product for %s', async (email) => {
    const db = createDbWithStaff();
    await post(db, await signIn(db, KEEPER), bolt);
    const cookie = await signIn(db, email);

    const response = await request(createApp({ db })).get('/products/1').set('Cookie', cookie);

    expect(response.status).toBe(200);
    expect(response.body).toEqual({ id: 1, ...bolt, balance: 0 });
  });

  it.each(['999', 'abc', '1.5'])('answers 404 for the id %s', async (id) => {
    const db = createDbWithStaff();
    const cookie = await signIn(db, KEEPER);
    await post(db, cookie, bolt);

    const response = await request(createApp({ db })).get(`/products/${id}`).set('Cookie', cookie);

    expect(response.status).toBe(404);
    expect(response.body.error.code).toBe('not_found');
  });
});

describe('PATCH /products/:id', () => {
  function patch(db: Db, cookie: string, id: number | string, body: object) {
    return request(createApp({ db })).patch(`/products/${id}`).set('Cookie', cookie).send(body);
  }

  async function createDbWithBolt() {
    const db = createDbWithStaff();
    const cookie = await signIn(db, KEEPER);
    await post(db, cookie, bolt);
    return { db, cookie };
  }

  it.each([
    ['the name', { name: 'Bolt M10' }],
    ['the SKU', { sku: 'BOLT-10' }],
    ['the Unit', { unit: 'kilogram' }],
    ['all fields', { name: 'Flour', sku: 'FL-1', unit: 'kilogram' }],
    ['the letter case of its own SKU', { sku: 'bolt-8' }],
    ['nothing when the current values are sent', bolt],
  ])('changes %s', async (_label, change) => {
    const { db, cookie } = await createDbWithBolt();

    const response = await patch(db, cookie, 1, change);

    expect(response.status).toBe(200);
    expect(response.body).toEqual({ id: 1, ...bolt, ...change, balance: 0 });
    const later = await request(createApp({ db })).get('/products/1').set('Cookie', cookie);
    expect(later.body).toEqual({ id: 1, ...bolt, ...change, balance: 0 });
  });

  it('trims the name and SKU', async () => {
    const { db, cookie } = await createDbWithBolt();

    const response = await patch(db, cookie, 1, { name: '  Nut ', sku: ' nUt-8 ' });

    expect(response.status).toBe(200);
    expect(response.body).toEqual({ id: 1, name: 'Nut', sku: 'nUt-8', unit: 'piece', balance: 0 });
  });

  it.each([['an empty body', {}] as [string, object], ...invalidFields])(
    'refuses %s with a 400',
    async (_label, body) => {
      const { db, cookie } = await createDbWithBolt();

      const response = await patch(db, cookie, 1, body);

      expect(response.status).toBe(400);
      expect(response.body.error.code).toBe('validation_error');
    },
  );

  it.each(['NUT-8', 'nut-8'])('refuses the taken SKU NUT-8 sent as %s', async (sku) => {
    const { db, cookie } = await createDbWithBolt();
    await post(db, cookie, { name: 'Nut M8', sku: 'NUT-8', unit: 'piece' });

    const response = await patch(db, cookie, 1, { name: 'Changed', sku });

    expect(response.status).toBe(409);
    expect(response.body.error.code).toBe('sku_taken');
    const later = await request(createApp({ db })).get('/products/1').set('Cookie', cookie);
    expect(later.body).toEqual({ id: 1, ...bolt, balance: 0 });
  });

  it.each(['999', 'abc'])('answers 404 for the id %s', async (id) => {
    const { db, cookie } = await createDbWithBolt();

    const response = await patch(db, cookie, id, { name: 'X' });

    expect(response.status).toBe(404);
    expect(response.body.error.code).toBe('not_found');
  });
});

describe('DELETE /products/:id', () => {
  it('deletes the Product, so that later requests do not find it', async () => {
    const db = createDbWithStaff();
    const cookie = await signIn(db, KEEPER);
    await post(db, cookie, bolt);
    await post(db, cookie, { ...bolt, sku: 'BOLT-10' });

    const response = await request(createApp({ db })).delete('/products/1').set('Cookie', cookie);

    expect(response.status).toBe(204);
    const one = await request(createApp({ db })).get('/products/1').set('Cookie', cookie);
    expect(one.status).toBe(404);
    const list = await request(createApp({ db })).get('/products').set('Cookie', cookie);
    expect(list.body).toEqual([{ id: 2, ...bolt, sku: 'BOLT-10', balance: 0 }]);
  });

  it.each(['999', 'abc'])('answers 404 for the id %s', async (id) => {
    const db = createDbWithStaff();
    const cookie = await signIn(db, KEEPER);

    const response = await request(createApp({ db }))
      .delete(`/products/${id}`)
      .set('Cookie', cookie);

    expect(response.status).toBe(404);
    expect(response.body.error.code).toBe('not_found');
  });
});

describe('access to Products', () => {
  it.each([
    ['get', '/products'],
    ['get', '/products/1'],
    ['post', '/products'],
    ['patch', '/products/1'],
    ['delete', '/products/1'],
  ] as const)('answers 401 to %s %s without a Session', async (method, path) => {
    const response = await request(createApp({ db: createDbWithStaff() }))[method](path);

    expect(response.status).toBe(401);
    expect(response.body.error.code).toBe('unauthorized');
  });

  it.each([ADMIN, MANAGER])('answers 403 to every change by %s', async (email) => {
    const db = createDbWithStaff();
    await post(db, await signIn(db, KEEPER), bolt);
    const cookie = await signIn(db, email);
    const app = createApp({ db });

    const responses = [
      await post(db, cookie, { ...bolt, sku: 'BOLT-10' }),
      await request(app).patch('/products/1').set('Cookie', cookie).send({ name: 'X' }),
      await request(app).delete('/products/1').set('Cookie', cookie),
    ];

    expect(responses.map((response) => response.status)).toEqual([403, 403, 403]);
    const list = await request(app).get('/products').set('Cookie', cookie);
    expect(list.body).toEqual([{ id: 1, ...bolt, balance: 0 }]);
  });
});

describe('a Product with Movements', () => {
  const flour = { name: 'Flour', sku: 'FL-1', unit: 'kilogram' };

  // Bolts (Product 1) have a Balance of 10. Flour (Product 2) has no Movements.
  async function createDbWithReceipt() {
    const db = createDbWithStaff();
    const cookie = await signIn(db, KEEPER);
    await post(db, cookie, bolt);
    await post(db, cookie, flour);
    await receive(db, cookie, { productId: 1, quantity: 10 });
    return { db, cookie, app: createApp({ db }) };
  }

  async function receive(
    db: Db,
    cookie: string,
    ...lines: { productId: number; quantity: number }[]
  ) {
    const response = await request(createApp({ db }))
      .post('/movements')
      .set('Cookie', cookie)
      .send({ kind: 'receipt', lines });
    expect(response.status).toBe(201);
  }

  it.each([ADMIN, KEEPER, MANAGER])('shows its Balance to %s', async (email) => {
    const { db, cookie: keeper, app } = await createDbWithReceipt();
    await receive(db, keeper, { productId: 1, quantity: 5 }, { productId: 2, quantity: 1.1 });
    const cookie = await signIn(db, email);

    const list = await request(app).get('/products').set('Cookie', cookie);
    const one = await request(app).get('/products/2').set('Cookie', cookie);

    expect(list.body).toEqual([
      { id: 1, ...bolt, balance: 15 },
      { id: 2, ...flour, balance: 1.1 },
    ]);
    expect(one.body).toEqual({ id: 2, ...flour, balance: 1.1 });
  });

  it('has a Balance of exactly 0.3 after three Receipts of 0.1', async () => {
    const { db, cookie, app } = await createDbWithReceipt();
    for (let i = 0; i < 3; i++) await receive(db, cookie, { productId: 2, quantity: 0.1 });

    const response = await request(app).get('/products/2').set('Cookie', cookie);

    expect(response.body.balance).toBe(0.3);
  });

  it('refuses a Unit change with a 409 and changes nothing', async () => {
    const { cookie, app } = await createDbWithReceipt();

    const response = await request(app)
      .patch('/products/1')
      .set('Cookie', cookie)
      .send({ name: 'Changed', unit: 'kilogram' });

    expect(response.status).toBe(409);
    expect(response.body).toEqual({ error: { code: 'unit_locked', message: expect.any(String) } });
    const later = await request(app).get('/products/1').set('Cookie', cookie);
    expect(later.body).toEqual({ id: 1, ...bolt, balance: 10 });
  });

  it('can still change its name and SKU, also with the current Unit in the body', async () => {
    const { cookie, app } = await createDbWithReceipt();
    const change = { name: 'Bolt M10', sku: 'BOLT-10', unit: 'piece' };

    const response = await request(app).patch('/products/1').set('Cookie', cookie).send(change);

    expect(response.status).toBe(200);
    expect(response.body).toEqual({ id: 1, ...change, balance: 10 });
  });

  it('does not lock the Unit or the deletion of another Product', async () => {
    const { cookie, app } = await createDbWithReceipt();

    const changed = await request(app)
      .patch('/products/2')
      .set('Cookie', cookie)
      .send({ unit: 'piece' });
    const deleted = await request(app).delete('/products/2').set('Cookie', cookie);

    expect(changed.status).toBe(200);
    expect(deleted.status).toBe(204);
  });

  it('cannot be deleted', async () => {
    const { cookie, app } = await createDbWithReceipt();

    const response = await request(app).delete('/products/1').set('Cookie', cookie);

    expect(response.status).toBe(409);
    expect(response.body).toEqual({
      error: { code: 'product_has_movements', message: expect.any(String) },
    });
    const later = await request(app).get('/products/1').set('Cookie', cookie);
    expect(later.body).toEqual({ id: 1, ...bolt, balance: 10 });
  });
});
