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

function writeOff(...lines: { productId: number; quantity: number }[]) {
  return { kind: 'write_off', lines };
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
      correctsMovementId: null,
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

describe('POST /movements with a Write-off', () => {
  // A warehouse with 10 bolts and 1.5 kg of flour, recorded as Movement 1.
  async function createStockedWarehouse() {
    const { db, cookie } = await createWarehouse();
    const response = await post(
      db,
      cookie,
      '/movements',
      receipt({ productId: BOLT_ID, quantity: 10 }, { productId: FLOUR_ID, quantity: 1.5 }),
    );
    expect(response.status).toBe(201);
    return { db, cookie };
  }

  async function balances(db: Db, cookie: string) {
    const response = await get(db, cookie, '/products');
    return Object.fromEntries(
      response.body.map((product: { sku: string; balance: number }) => [
        product.sku,
        product.balance,
      ]),
    );
  }

  it('records the Write-off and lowers the Balance of each Product in it', async () => {
    const { db, cookie } = await createStockedWarehouse();

    const response = await post(db, cookie, '/movements', {
      ...writeOff({ productId: FLOUR_ID, quantity: 0.4 }, { productId: BOLT_ID, quantity: 3 }),
      comment: ' Damaged ',
    });

    expect(response.status).toBe(201);
    expect(response.body).toEqual({
      id: 2,
      kind: 'write_off',
      recordedAt: expect.any(String),
      recordedBy: { id: 2, name: 'Keeper' },
      comment: 'Damaged',
      correctsMovementId: null,
      lines: [
        { productId: FLOUR_ID, ...FLOUR, quantity: 0.4 },
        { productId: BOLT_ID, ...BOLT, quantity: 3 },
      ],
    });
    expect((await get(db, cookie, '/movements/2')).body).toEqual(response.body);
    expect(await balances(db, cookie)).toEqual({ 'BOLT-8': 7, 'FL-1': 1.1 });
  });

  it('can take exactly the whole Balance, and the Products stay in the list', async () => {
    const { db, cookie } = await createStockedWarehouse();

    const response = await post(
      db,
      cookie,
      '/movements',
      writeOff({ productId: BOLT_ID, quantity: 10 }, { productId: FLOUR_ID, quantity: 1.5 }),
    );

    expect(response.status).toBe(201);
    expect(await balances(db, cookie)).toEqual({ 'BOLT-8': 0, 'FL-1': 0 });
  });

  it('can take exactly 0.3 kilograms received as three times 0.1', async () => {
    const { db, cookie } = await createWarehouse();
    for (let i = 0; i < 3; i++) {
      await post(db, cookie, '/movements', receipt({ productId: FLOUR_ID, quantity: 0.1 }));
    }

    const response = await post(
      db,
      cookie,
      '/movements',
      writeOff({ productId: FLOUR_ID, quantity: 0.3 }),
    );

    expect(response.status).toBe(201);
    expect(await balances(db, cookie)).toEqual({ 'BOLT-8': 0, 'FL-1': 0 });
  });

  it.each([
    ['pieces', BOLT_ID, 11, 'BOLT-8 (requested 11 piece, available 10 piece)'],
    ['kilograms', FLOUR_ID, 1.6, 'FL-1 (requested 1.6 kilogram, available 1.5 kilogram)'],
  ])('refuses one step more than the Balance in %s', async (_label, productId, quantity, text) => {
    const { db, cookie } = await createStockedWarehouse();

    const response = await post(db, cookie, '/movements', writeOff({ productId, quantity }));

    expect(response.status).toBe(409);
    expect(response.body).toEqual({
      error: { code: 'insufficient_stock', message: expect.stringContaining(text) },
    });
    expect(await balances(db, cookie)).toEqual({ 'BOLT-8': 10, 'FL-1': 1.5 });
  });

  it('is refused as a whole and names every short Product, but no other', async () => {
    const { db, cookie } = await createStockedWarehouse();
    await post(db, cookie, '/products', { name: 'Nut M8', sku: 'NUT-8', unit: 'piece' });

    const response = await post(
      db,
      cookie,
      '/movements',
      writeOff(
        { productId: BOLT_ID, quantity: 5 },
        { productId: 3, quantity: 2 },
        { productId: FLOUR_ID, quantity: 20.5 },
      ),
    );

    expect(response.status).toBe(409);
    expect(response.body.error.code).toBe('insufficient_stock');
    const { message } = response.body.error;
    expect(message).toContain('NUT-8 (requested 2 piece, available 0 piece)');
    expect(message).toContain('FL-1 (requested 20.5 kilogram, available 1.5 kilogram)');
    expect(message).not.toContain('BOLT-8');
    expect(await balances(db, cookie)).toEqual({ 'BOLT-8': 10, 'FL-1': 1.5, 'NUT-8': 0 });
    expect((await get(db, cookie, '/movements/2')).status).toBe(404);
  });

  it('follows the same validation rules as a Receipt', async () => {
    const { db, cookie } = await createStockedWarehouse();
    const bolts = { productId: BOLT_ID, quantity: 1 };
    const manyLines = Array.from({ length: 101 }, (_, i) => ({ productId: i + 1, quantity: 1 }));
    // Each body with the start of the message, so that no case passes for another reason.
    const invalid: [object, string][] = [
      [writeOff({ productId: FLOUR_ID, quantity: 1.55 }), 'lines.0.quantity: Does not fit'],
      [writeOff({ productId: BOLT_ID, quantity: 2.5 }), 'lines.0.quantity: Does not fit'],
      [writeOff({ productId: BOLT_ID, quantity: 0 }), 'lines.0.quantity: Too small'],
      [writeOff({ productId: BOLT_ID, quantity: -1 }), 'lines.0.quantity: Too small'],
      [writeOff({ productId: BOLT_ID, quantity: 1_000_001 }), 'lines.0.quantity: Too big'],
      [writeOff(), 'lines: Too small'],
      [writeOff(...manyLines), 'lines: Too big'],
      [writeOff(bolts, bolts), 'lines: A Product can occur only once'],
      [writeOff(bolts, { productId: 999, quantity: 1 }), 'lines.1.productId: Unknown Product'],
      [{ ...writeOff(bolts), comment: 'c'.repeat(1001) }, 'comment: Too big'],
    ];

    for (const [body, reason] of invalid) {
      const response = await post(db, cookie, '/movements', body);
      expect(response.status, reason).toBe(400);
      expect(response.body.error).toEqual({
        code: 'validation_error',
        message: expect.stringContaining(reason),
      });
    }

    expect(await balances(db, cookie)).toEqual({ 'BOLT-8': 10, 'FL-1': 1.5 });
    expect((await get(db, cookie, '/movements/2')).status).toBe(404);
  });
});

describe('POST /movements with a Correction', () => {
  it('fixes the Balance and shows the reference on the Correction only', async () => {
    const { db, cookie } = await createWarehouse();
    const mistaken = await post(
      db,
      cookie,
      '/movements',
      receipt({ productId: BOLT_ID, quantity: 100 }),
    );

    const correction = await post(db, cookie, '/movements', {
      ...writeOff({ productId: BOLT_ID, quantity: 90 }),
      comment: 'Received 10, not 100',
      correctsMovementId: 1,
    });

    expect(correction.status).toBe(201);
    expect(correction.body).toMatchObject({ id: 2, kind: 'write_off', correctsMovementId: 1 });
    expect((await get(db, cookie, '/movements/2')).body).toEqual(correction.body);
    expect((await get(db, cookie, `/products/${BOLT_ID}`)).body.balance).toBe(10);
    const history = await get(db, cookie, `/products/${BOLT_ID}/movements`);
    expect(history.body.items).toMatchObject([
      { movementId: 2, kind: 'write_off', quantity: 90, correctsMovementId: 1 },
      { movementId: 1, kind: 'receipt', quantity: 100, correctsMovementId: null },
    ]);
    expect(mistaken.body.correctsMovementId).toBeNull();
    expect((await get(db, cookie, '/movements/1')).body).toEqual(mistaken.body);
  });

  it.each([
    ['without a comment', undefined],
    ['with an empty comment', ''],
    ['with a blank comment', '   '],
  ])('is refused %s, and nothing is recorded', async (_label, comment) => {
    const { db, cookie } = await createWarehouse();
    const bolts = { productId: BOLT_ID, quantity: 1 };
    await post(db, cookie, '/movements', receipt(bolts));

    for (const movement of [receipt(bolts), writeOff(bolts)]) {
      const response = await post(db, cookie, '/movements', {
        ...movement,
        comment,
        correctsMovementId: 1,
      });
      expect(response.status, movement.kind).toBe(400);
      expect(response.body.error).toEqual({
        code: 'validation_error',
        message: expect.stringContaining('comment: '),
      });
    }

    expect((await get(db, cookie, '/movements/2')).status).toBe(404);
  });

  it.each([
    ['an unknown Movement', 999],
    // The next free id: the Correction would refer to itself.
    ['its own future id', 2],
  ])('is refused when it refers to %s, and nothing is recorded', async (_label, reference) => {
    const { db, cookie } = await createWarehouse();
    const bolts = { productId: BOLT_ID, quantity: 1 };
    await post(db, cookie, '/movements', receipt(bolts));

    for (const movement of [receipt(bolts), writeOff(bolts)]) {
      const response = await post(db, cookie, '/movements', {
        ...movement,
        comment: 'Wrong count',
        correctsMovementId: reference,
      });
      expect(response.status, movement.kind).toBe(400);
      expect(response.body.error).toEqual({
        code: 'validation_error',
        message: 'correctsMovementId: Unknown Movement',
      });
    }

    expect((await get(db, cookie, '/movements/2')).status).toBe(404);
    expect((await get(db, cookie, `/products/${BOLT_ID}`)).body.balance).toBe(1);
  });

  it('can contain other Products and quantities, and can itself be corrected', async () => {
    const { db, cookie } = await createWarehouse();
    await post(db, cookie, '/movements', receipt({ productId: BOLT_ID, quantity: 1 }));

    const first = await post(db, cookie, '/movements', {
      ...receipt({ productId: FLOUR_ID, quantity: 2.5 }),
      comment: 'It was flour',
      correctsMovementId: 1,
    });
    const second = await post(db, cookie, '/movements', {
      ...writeOff({ productId: FLOUR_ID, quantity: 0.5 }),
      comment: 'Weighed again',
      correctsMovementId: 2,
    });

    expect(first.status).toBe(201);
    expect(first.body.correctsMovementId).toBe(1);
    expect(second.status).toBe(201);
    expect(second.body.correctsMovementId).toBe(2);
    expect((await get(db, cookie, '/movements/2')).body).toEqual(first.body);
    expect((await get(db, cookie, `/products/${FLOUR_ID}`)).body.balance).toBe(2);
  });

  it('is refused with a 409 when it would make a Balance negative', async () => {
    const { db, cookie } = await createWarehouse();
    await post(db, cookie, '/movements', receipt({ productId: BOLT_ID, quantity: 100 }));
    await post(db, cookie, '/movements', writeOff({ productId: BOLT_ID, quantity: 20 }));

    const response = await post(db, cookie, '/movements', {
      ...writeOff({ productId: BOLT_ID, quantity: 90 }),
      comment: 'Received 10, not 100',
      correctsMovementId: 1,
    });

    expect(response.status).toBe(409);
    expect(response.body.error.code).toBe('insufficient_stock');
    expect((await get(db, cookie, `/products/${BOLT_ID}`)).body.balance).toBe(80);
    expect((await get(db, cookie, '/movements/3')).status).toBe(404);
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

describe('GET /products/:id/movements', () => {
  it.each([ADMIN, KEEPER, MANAGER])(
    'returns only the Movements of the Product, newest first, to %s',
    async (email) => {
      const { db, cookie } = await createWarehouse();
      const bolts = { productId: BOLT_ID, quantity: 2 };
      const received = await post(db, cookie, '/movements', {
        ...receipt(bolts, { productId: FLOUR_ID, quantity: 1.5 }),
        comment: 'Paper no. 7',
      });
      await post(db, cookie, '/movements', receipt(bolts));
      const writtenOff = await post(
        db,
        cookie,
        '/movements',
        writeOff(bolts, { productId: FLOUR_ID, quantity: 0.4 }),
      );

      const response = await get(db, await signIn(db, email), `/products/${FLOUR_ID}/movements`);

      expect(response.status).toBe(200);
      expect(response.body).toEqual({
        items: [
          {
            movementId: 3,
            kind: 'write_off',
            quantity: 0.4,
            recordedAt: writtenOff.body.recordedAt,
            recordedBy: { id: 2, name: 'Keeper' },
            comment: null,
            correctsMovementId: null,
          },
          {
            movementId: 1,
            kind: 'receipt',
            quantity: 1.5,
            recordedAt: received.body.recordedAt,
            recordedBy: { id: 2, name: 'Keeper' },
            comment: 'Paper no. 7',
            correctsMovementId: null,
          },
        ],
        nextBefore: null,
      });
    },
  );

  // Records Receipts of 1, 2, ... bolts as Movements 1, 3, 5, ...
  // The Movements between them contain only flour.
  async function recordBoltHistory(db: Db, cookie: string, count: number) {
    for (let quantity = 1; quantity <= count; quantity++) {
      const bolts = await post(db, cookie, '/movements', receipt({ productId: BOLT_ID, quantity }));
      expect(bolts.status).toBe(201);
      await post(db, cookie, '/movements', receipt({ productId: FLOUR_ID, quantity: 1 }));
    }
  }

  function quantities(response: { body: { items: { quantity: number }[] } }) {
    return response.body.items.map((item) => item.quantity);
  }

  function countDown(from: number, to: number) {
    return Array.from({ length: from - to + 1 }, (_, i) => from - i);
  }

  it('gives exactly 50 Movements as one last page', async () => {
    const { db, cookie } = await createWarehouse();
    await recordBoltHistory(db, cookie, 50);

    const response = await get(db, cookie, `/products/${BOLT_ID}/movements`);

    expect(quantities(response)).toEqual(countDown(50, 1));
    expect(response.body.nextBefore).toBeNull();
  });

  it('gives 51 Movements as a page of 50 and a last page of 1', async () => {
    const { db, cookie } = await createWarehouse();
    await recordBoltHistory(db, cookie, 51);
    const path = `/products/${BOLT_ID}/movements`;

    const first = await get(db, cookie, path);
    const last = await get(db, cookie, `${path}?before=${first.body.nextBefore}`);

    expect(quantities(first)).toEqual(countDown(51, 2));
    expect(first.body.nextBefore).toEqual(expect.any(Number));
    expect(quantities(last)).toEqual([1]);
    expect(last.body.nextBefore).toBeNull();
  });

  it('does not repeat or skip Movements when one is recorded between two pages', async () => {
    const { db, cookie } = await createWarehouse();
    await recordBoltHistory(db, cookie, 51);
    const path = `/products/${BOLT_ID}/movements`;

    const first = await get(db, cookie, path);
    await post(db, cookie, '/movements', receipt({ productId: BOLT_ID, quantity: 99 }));
    const last = await get(db, cookie, `${path}?before=${first.body.nextBefore}`);

    expect(quantities(last)).toEqual([1]);
  });

  it('is empty for a Product without Movements', async () => {
    const { db, cookie } = await createWarehouse();
    await post(db, cookie, '/movements', receipt({ productId: BOLT_ID, quantity: 1 }));

    const response = await get(db, cookie, `/products/${FLOUR_ID}/movements`);

    expect(response.status).toBe(200);
    expect(response.body).toEqual({ items: [], nextBefore: null });
  });

  it('refuses a "before" that is not a positive integer with a 400', async () => {
    const { db, cookie } = await createWarehouse();
    const invalid = ['', '0', '-1', '1.5', 'abc', '1e2', '0x10', '%201', '1&before=2'];

    for (const before of invalid) {
      const response = await get(db, cookie, `/products/${BOLT_ID}/movements?before=${before}`);
      expect(response.status, before).toBe(400);
      expect(response.body.error).toEqual({
        code: 'validation_error',
        message: expect.stringContaining('before: '),
      });
    }
  });

  it.each(['999', 'abc', '1.5'])('answers 404 for the Product id %s', async (id) => {
    const { db, cookie } = await createWarehouse();

    const response = await get(db, cookie, `/products/${id}/movements`);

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
    ['get', '/products/1/movements'],
    ['post', '/movements'],
  ] as const)('answers 401 to %s %s without a Session', async (method, path) => {
    const response = await request(createApp({ db: createTestDb() }))[method](path);

    expect(response.status).toBe(401);
    expect(response.body.error.code).toBe('unauthorized');
  });

  it.each([
    ['Receipt', ADMIN, receipt],
    ['Receipt', MANAGER, receipt],
    ['Write-off', ADMIN, writeOff],
    ['Write-off', MANAGER, writeOff],
  ])('answers 403 to a %s by %s', async (_label, email, movement) => {
    const { db, cookie } = await createWarehouse();

    const response = await post(
      db,
      await signIn(db, email),
      '/movements',
      movement({ productId: BOLT_ID, quantity: 1 }),
    );

    expect(response.status).toBe(403);
    expect(response.body.error.code).toBe('forbidden');
    expect((await get(db, cookie, '/movements/1')).status).toBe(404);
  });
});
