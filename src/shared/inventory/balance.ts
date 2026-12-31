import { eq, sql, type SQL } from 'drizzle-orm';
import type { DbReader } from '../db/client.js';
import { movementLines, movements, products } from '../db/schema.js';
import { fromStoredQuantity } from './quantity.js';

// The Balance is never stored. It is the sum of the Movement Lines (ADR 0003).
// Products without Movements have a Balance of 0. Letter case does not distinguish SKUs,
// so it does not affect the order either.
export function findProductsWithBalance(db: DbReader, where?: SQL) {
  return db
    .select({
      id: products.id,
      name: products.name,
      sku: products.sku,
      unit: products.unit,
      balance: sql<number>`coalesce(sum(case ${movements.kind}
        when 'receipt' then ${movementLines.quantity}
        when 'write_off' then -${movementLines.quantity}
      end), 0)`,
    })
    .from(products)
    .leftJoin(movementLines, eq(movementLines.productId, products.id))
    .leftJoin(movements, eq(movements.id, movementLines.movementId))
    .where(where)
    .groupBy(products.id)
    .orderBy(sql`lower(${products.sku})`)
    .all()
    .map((product) => ({
      ...product,
      balance: fromStoredQuantity(product.unit, product.balance),
    }));
}
