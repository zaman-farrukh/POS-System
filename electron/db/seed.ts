import type { BetterSQLite3Database } from 'drizzle-orm/better-sqlite3';
import { count } from 'drizzle-orm';
import * as schema from './schema';

/**
 * 15 realistic Pakistani retail/supermart products using GS1 Pakistan (896) EAN-13
 * barcode prefixes, PKR wholesale/retail pricing, and GST rates (0% exempt essentials
 * vs. 18% standard sales tax).
 */
export const INITIAL_PRODUCTS: schema.NewProductRow[] = [
  {
    barcode: '8961001001014',
    name: 'Tapal Danedar Black Tea 900g',
    category: 'Beverages & Tea',
    cost_price: 1520,
    sale_price: 1750,
    tax_rate: 18,
    stock_qty: 48,
    is_active: true,
  },
  {
    barcode: '8961001001021',
    name: 'Dalda Cooking Oil Pouch 1L',
    category: 'Oils & Ghee',
    cost_price: 515,
    sale_price: 580,
    tax_rate: 0,
    stock_qty: 84,
    is_active: true,
  },
  {
    barcode: '8961001001038',
    name: "Olper's Full Cream Milk 1L",
    category: 'Dairy',
    cost_price: 270,
    sale_price: 310,
    tax_rate: 0,
    stock_qty: 120,
    is_active: true,
  },
  {
    barcode: '8961001001045',
    name: 'Guard Ultimate Basmati Rice 5kg',
    category: 'Staples & Grains',
    cost_price: 1680,
    sale_price: 1950,
    tax_rate: 0,
    stock_qty: 32,
    is_active: true,
  },
  {
    barcode: '8961001001052',
    name: 'Shan Sindhi Biryani Masala 60g',
    category: 'Spices & Masala',
    cost_price: 95,
    sale_price: 130,
    tax_rate: 18,
    stock_qty: 150,
    is_active: true,
  },
  {
    barcode: '8961001001069',
    name: 'Habib Fine White Sugar 1kg',
    category: 'Staples & Grains',
    cost_price: 142,
    sale_price: 165,
    tax_rate: 0,
    stock_qty: 95,
    is_active: true,
  },
  {
    barcode: '8961001001076',
    name: 'National Tomato Ketchup 800g',
    category: 'Condiments',
    cost_price: 365,
    sale_price: 440,
    tax_rate: 18,
    stock_qty: 40,
    is_active: true,
  },
  {
    barcode: '8961001001083',
    name: 'Peek Freans Sooper Family Pack',
    category: 'Snacks & Bakery',
    cost_price: 118,
    sale_price: 150,
    tax_rate: 18,
    stock_qty: 90,
    is_active: true,
  },
  {
    barcode: '8961001001090',
    name: 'Surf Excel Matic Detergent 1kg',
    category: 'Household Care',
    cost_price: 540,
    sale_price: 650,
    tax_rate: 18,
    stock_qty: 52,
    is_active: true,
  },
  {
    barcode: '8961001001106',
    name: 'Lifebuoy Total 10 Soap 140g',
    category: 'Personal Care',
    cost_price: 120,
    sale_price: 155,
    tax_rate: 18,
    stock_qty: 110,
    is_active: true,
  },
  {
    barcode: '8961001001113',
    name: 'Nestle Pure Life Water 1.5L',
    category: 'Beverages & Tea',
    cost_price: 78,
    sale_price: 110,
    tax_rate: 18,
    stock_qty: 200,
    is_active: true,
  },
  {
    barcode: '8961001001120',
    name: "K&N's Chicken Nuggets 500g",
    category: 'Frozen Foods',
    cost_price: 790,
    sale_price: 920,
    tax_rate: 18,
    stock_qty: 28,
    is_active: true,
  },
  {
    barcode: '8961001001137',
    name: "Mitchell's Mixed Fruit Jam 440g",
    category: 'Breakfast',
    cost_price: 380,
    sale_price: 460,
    tax_rate: 18,
    stock_qty: 36,
    is_active: true,
  },
  {
    barcode: '8961001001144',
    name: 'Dawn Milky Bread Large',
    category: 'Snacks & Bakery',
    cost_price: 190,
    sale_price: 230,
    tax_rate: 0,
    stock_qty: 25,
    is_active: true,
  },
  {
    barcode: '8961001001151',
    name: 'Coca-Cola PET Bottle 1.5L',
    category: 'Beverages & Tea',
    cost_price: 175,
    sale_price: 220,
    tax_rate: 18,
    stock_qty: 75,
    is_active: true,
  },
];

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
