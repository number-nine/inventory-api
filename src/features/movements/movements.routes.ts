import { Router } from 'express';
import { eq, inArray } from 'drizzle-orm';
import { z } from 'zod';
import { requireRole } from '../../shared/auth/require-role.js';
import type { Db, DbReader } from '../../shared/db/client.js';
import {
  MOVEMENT_KINDS,
  employees,
  movementLines,
  movements,
  products,
} from '../../shared/db/schema.js';
import { AppError } from '../../shared/http/errors.js';
import { parseId } from '../../shared/http/parse-id.js';
import { parseBody } from '../../shared/http/validate.js';
import { findProductsWithBalance } from '../../shared/inventory/balance.js';
import { fromStoredQuantity, toStoredQuantity } from '../../shared/inventory/quantity.js';

const createMovementBody = z.object({
  kind: z.enum(MOVEMENT_KINDS),
  comment: z.string().trim().max(1000).optional(),
  lines: z
    .array(
      z.object({
        productId: z.int().positive(),
        quantity: z.number().positive().max(1_000_000),
      }),
    )
    .min(1)
    .max(100)
    .refine((lines) => new Set(lines.map((line) => line.productId)).size === lines.length, {
      message: 'A Product can occur only once',
    }),
});

type RequestedLine = z.output<typeof createMovementBody>['lines'][number];

function findMovement(db: DbReader, id: number) {
  const movement = db
    .select({
      id: movements.id,
      kind: movements.kind,
      recordedAt: movements.recordedAt,
      recordedBy: { id: employees.id, name: employees.name },
      comment: movements.comment,
    })
    .from(movements)
    .innerJoin(employees, eq(employees.id, movements.recordedBy))
    .where(eq(movements.id, id))
    .get();
  if (movement === undefined) return undefined;

  const lines = db
    .select({
      productId: products.id,
      name: products.name,
      sku: products.sku,
      unit: products.unit,
      quantity: movementLines.quantity,
    })
    .from(movementLines)
    .innerJoin(products, eq(products.id, movementLines.productId))
    .where(eq(movementLines.movementId, id))
    .orderBy(movementLines.id)
    .all()
    .map((line) => ({ ...line, quantity: fromStoredQuantity(line.unit, line.quantity) }));
  return { ...movement, lines };
}

// Converts the quantities to stored steps, which depends on the Unit of each Product.
function toStoredLines(db: DbReader, lines: RequestedLine[]) {
  const ids = lines.map((line) => line.productId);
  const units = new Map(
    db
      .select({ id: products.id, unit: products.unit })
      .from(products)
      .where(inArray(products.id, ids))
      .all()
      .map((product) => [product.id, product.unit]),
  );
  return lines.map(({ productId, quantity }, index) => {
    const unit = units.get(productId);
    if (unit === undefined) {
      throw new AppError(400, 'validation_error', `lines.${index}.productId: Unknown Product`);
    }
    const stored = toStoredQuantity(unit, quantity);
    if (stored === undefined) {
      throw new AppError(
        400,
        'validation_error',
        `lines.${index}.quantity: Does not fit the step of the Unit ${unit}`,
      );
    }
    return { productId, quantity: stored };
  });
}

// Refuses a Write-off that would make any Balance negative and names every short Product.
// Call it in the transaction that inserts the Write-off, after the step check: only then are
// both quantities exact multiples of the step, so that they can be compared in the Unit.
function requireStock(db: DbReader, lines: RequestedLine[]) {
  const ids = lines.map((line) => line.productId);
  const requested = new Map(lines.map((line) => [line.productId, line.quantity]));
  const short = findProductsWithBalance(db, inArray(products.id, ids)).flatMap(
    ({ id, sku, unit, balance }) => {
      const quantity = requested.get(id)!;
      return quantity > balance
        ? [`${sku} (requested ${quantity} ${unit}, available ${balance} ${unit})`]
        : [];
    },
  );
  if (short.length > 0) {
    throw new AppError(409, 'insufficient_stock', `Not enough stock: ${short.join('; ')}`);
  }
}

// Protected routes: mounted after the authentication middleware.
// Every Employee can read Movements. Only a Storekeeper can record them.
// Movements are append-only (ADR 0003): there is no route to change or delete one.
export function createMovementsRouter(db: Db) {
  const router = Router();

  router.get('/movements/:id', (req, res) => {
    const id = parseId(req.params['id']);
    const movement = id === undefined ? undefined : findMovement(db, id);
    if (movement === undefined) {
      throw new AppError(404, 'not_found', 'Movement not found');
    }
    res.json(movement);
  });

  router.post('/movements', requireRole('storekeeper'), (req, res) => {
    const body = parseBody(createMovementBody, req.body);
    const recordedBy = req.employee!.id;

    const recorded = db.transaction((tx) => {
      const lines = toStoredLines(tx, body.lines);
      if (body.kind === 'write_off') requireStock(tx, body.lines);
      const { id } = tx
        .insert(movements)
        .values({
          kind: body.kind,
          recordedBy,
          recordedAt: new Date(),
          // An empty comment counts as absent.
          comment: body.comment || null,
        })
        .returning({ id: movements.id })
        .get();
      tx.insert(movementLines)
        .values(lines.map((line) => ({ ...line, movementId: id })))
        .run();
      return findMovement(tx, id);
    });
    res.status(201).json(recorded);
  });

  return router;
}
