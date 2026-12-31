import { Router } from 'express';
import { and, eq, ne, sql } from 'drizzle-orm';
import { z } from 'zod';
import { requireRole } from '../../shared/auth/require-role.js';
import type { Db } from '../../shared/db/client.js';
import { UNITS, products } from '../../shared/db/schema.js';
import { AppError } from '../../shared/http/errors.js';
import { parseId } from '../../shared/http/parse-id.js';
import { parseBody } from '../../shared/http/validate.js';

const createProductBody = z.object({
  name: z.string().trim().min(1).max(200),
  // Latin letters only: look-alike Cyrillic letters would create a hidden duplicate.
  sku: z
    .string()
    .trim()
    .min(1)
    .max(64)
    .regex(/^[A-Za-z0-9._/-]+$/, 'Only Latin letters, digits, "-", "_", "." and "/" are allowed'),
  unit: z.enum(UNITS),
});

const updateProductBody = createProductBody
  .partial()
  .refine((body) => Object.values(body).some((value) => value !== undefined), {
    message: 'At least one field is required',
  });

function requireProduct(db: Db, idParam: string | string[] | undefined) {
  const id = parseId(idParam);
  const product =
    id === undefined ? undefined : db.select().from(products).where(eq(products.id, id)).get();
  if (product === undefined) {
    throw new AppError(404, 'not_found', 'Product not found');
  }
  return product;
}

// The database runs synchronously, so no other request can slip in between this check
// and the write that follows it. The unique index is the final guard.
function requireFreeSku(db: Db, sku: string, ownId?: number) {
  const taken = db
    .select({ id: products.id })
    .from(products)
    .where(
      and(
        eq(sql`lower(${products.sku})`, sku.toLowerCase()),
        ownId === undefined ? undefined : ne(products.id, ownId),
      ),
    )
    .get();
  if (taken !== undefined) {
    throw new AppError(409, 'sku_taken', 'A Product with this SKU already exists');
  }
}

// Protected routes: mounted after the authentication middleware.
// Every Employee can read Products. Only a Storekeeper can change them.
export function createProductsRouter(db: Db) {
  const router = Router();
  const storekeeperOnly = requireRole('storekeeper');

  router.get('/products', (_req, res) => {
    // Letter case does not distinguish SKUs, so it does not affect the order either.
    res.json(
      db
        .select()
        .from(products)
        .orderBy(sql`lower(${products.sku})`)
        .all(),
    );
  });

  router.get('/products/:id', (req, res) => {
    res.json(requireProduct(db, req.params['id']));
  });

  router.post('/products', storekeeperOnly, (req, res) => {
    const body = parseBody(createProductBody, req.body);
    requireFreeSku(db, body.sku);
    const created = db.insert(products).values(body).returning().get();
    res.status(201).json(created);
  });

  router.patch('/products/:id', storekeeperOnly, (req, res) => {
    const body = parseBody(updateProductBody, req.body);
    const current = requireProduct(db, req.params['id']);
    if (body.sku !== undefined) requireFreeSku(db, body.sku, current.id);

    const updated = db
      .update(products)
      .set(body)
      .where(eq(products.id, current.id))
      .returning()
      .get();
    res.json(updated);
  });

  router.delete('/products/:id', storekeeperOnly, (req, res) => {
    const { id } = requireProduct(db, req.params['id']);
    db.delete(products).where(eq(products.id, id)).run();
    res.status(204).end();
  });

  return router;
}
