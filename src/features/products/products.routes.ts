import { Router } from 'express';
import { and, eq, ne, sql } from 'drizzle-orm';
import { z } from 'zod';
import { requireRole } from '../../shared/auth/require-role.js';
import type { Db, DbReader } from '../../shared/db/client.js';
import { UNITS, movementLines, products } from '../../shared/db/schema.js';
import { AppError } from '../../shared/http/errors.js';
import { parseId } from '../../shared/http/parse-id.js';
import { parseBody } from '../../shared/http/validate.js';
import { findProductsWithBalance } from '../../shared/inventory/balance.js';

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

function requireProduct(db: DbReader, idParam: string | string[] | undefined) {
  const id = parseId(idParam);
  const product =
    id === undefined ? undefined : findProductsWithBalance(db, eq(products.id, id))[0];
  if (product === undefined) {
    throw new AppError(404, 'not_found', 'Product not found');
  }
  return product;
}

// The database runs synchronously, so no other request can slip in between this check
// and the write that follows it. The unique index is the final guard.
function requireFreeSku(db: DbReader, sku: string, ownId?: number) {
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

function hasMovements(db: DbReader, productId: number): boolean {
  const line = db
    .select({ id: movementLines.id })
    .from(movementLines)
    .where(eq(movementLines.productId, productId))
    .limit(1)
    .get();
  return line !== undefined;
}

// Protected routes: mounted after the authentication middleware.
// Every Employee can read Products. Only a Storekeeper can change them.
export function createProductsRouter(db: Db) {
  const router = Router();
  const storekeeperOnly = requireRole('storekeeper');

  router.get('/products', (_req, res) => {
    res.json(findProductsWithBalance(db));
  });

  router.get('/products/:id', (req, res) => {
    res.json(requireProduct(db, req.params['id']));
  });

  router.post('/products', storekeeperOnly, (req, res) => {
    const body = parseBody(createProductBody, req.body);
    requireFreeSku(db, body.sku);
    const created = db.insert(products).values(body).returning().get();
    res.status(201).json({ ...created, balance: 0 });
  });

  router.patch('/products/:id', storekeeperOnly, (req, res) => {
    const body = parseBody(updateProductBody, req.body);
    const updated = db.transaction((tx) => {
      const current = requireProduct(tx, req.params['id']);
      if (body.sku !== undefined) requireFreeSku(tx, body.sku, current.id);
      // The stored quantities are steps of the Unit, so a new Unit would change their meaning.
      if (body.unit !== undefined && body.unit !== current.unit && hasMovements(tx, current.id)) {
        throw new AppError(
          409,
          'unit_locked',
          'The Unit of a Product with Movements cannot be changed',
        );
      }

      const changed = tx
        .update(products)
        .set(body)
        .where(eq(products.id, current.id))
        .returning()
        .get();
      return { ...changed, balance: current.balance };
    });
    res.json(updated);
  });

  router.delete('/products/:id', storekeeperOnly, (req, res) => {
    db.transaction((tx) => {
      const { id } = requireProduct(tx, req.params['id']);
      if (hasMovements(tx, id)) {
        throw new AppError(
          409,
          'product_has_movements',
          'A Product with Movements cannot be deleted',
        );
      }
      tx.delete(products).where(eq(products.id, id)).run();
    });
    res.status(204).end();
  });

  return router;
}
