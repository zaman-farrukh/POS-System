import type { BetterSQLite3Database } from 'drizzle-orm/better-sqlite3';
import { count } from 'drizzle-orm';
import * as schema from './schema';
import { SEED_PRODUCTS } from '../../src/data/seedProducts';

/**
 * Reuses the shared catalog definition from `src/data/seedProducts.ts` so
 * Electron SQLite and the browser web demo stay strictly in sync.
 */
export const INITIAL_PRODUCTS: schema.NewProductRow[] = SEED_PRODUCTS.map(
  ({ id: _id, ...product }) => product
);

/**
 * Idempotently seeds retail products into SQLite when the catalog is empty.
 * Pass `force = true` to upsert missing barcodes without duplicating existing rows.
 */
export function seedProducts(
  db: BetterSQLite3Database<typeof schema>,
  force = false
): number {
  const existingCount = db.select({ value: count() }).from(schema.products).get();
  if (!force && (existingCount?.value ?? 0) > 0) {
    return 0;
  }

  let inserted = 0;
  for (const product of INITIAL_PRODUCTS) {
    const result = db
      .insert(schema.products)
      .values(product)
      .onConflictDoNothing({ target: schema.products.barcode })
      .run();
    inserted += result.changes;
  }

  return inserted;
}
