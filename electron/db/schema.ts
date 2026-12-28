import { sql } from 'drizzle-orm';
import {
  index,
  integer,
  real,
  sqliteTable,
  text,
} from 'drizzle-orm/sqlite-core';

/**
 * Core Drizzle SQLite Schema for Offline-First Retail POS.
 *
 * Monetary values are stored in PKR rounded strictly to 2 decimal places via
 * `roundCurrency()` before persistence. SQLite booleans use integer mode
 * (`1` = true, `0` = false).
 *
 * Future extensions can add `shifts`, `inventory_adjustments`, and `sync_queue`
 * tables alongside these core billing tables.
 */

export const PAYMENT_METHOD_ENUM = [
  'CASH',
  'CARD',
  'JAZZCASH',
  'EASYPAISA',
  'RAAST',
] as const;

export const SYNC_STATUS_ENUM = ['PENDING', 'SYNCED'] as const;

export const products = sqliteTable(
  'products',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    barcode: text('barcode').notNull().unique(),
    name: text('name').notNull(),
    category: text('category').notNull(),
    cost_price: real('cost_price').notNull().default(0),
    sale_price: real('sale_price').notNull(),
    tax_rate: real('tax_rate').notNull().default(0),
    stock_qty: integer('stock_qty').notNull().default(0),
    is_active: integer('is_active', { mode: 'boolean' }).notNull().default(true),
  },
  (table) => [
    index('idx_products_barcode').on(table.barcode),
    index('idx_products_category').on(table.category),
    index('idx_products_active').on(table.is_active),
  ]
);

export const sales = sqliteTable(
  'sales',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    invoice_number: text('invoice_number').notNull().unique(),
    subtotal: real('subtotal').notNull(),
    discount_total: real('discount_total').notNull().default(0),
    tax_total: real('tax_total').notNull().default(0),
    grand_total: real('grand_total').notNull(),
    payment_method: text('payment_method', {
      enum: PAYMENT_METHOD_ENUM,
    }).notNull(),
    amount_tendered: real('amount_tendered').notNull(),
    change_due: real('change_due').notNull().default(0),
    fbr_invoice_number: text('fbr_invoice_number'),
    sync_status: text('sync_status', { enum: SYNC_STATUS_ENUM })
      .notNull()
      .default('PENDING'),
    created_at: text('created_at')
      .notNull()
      .default(sql`(strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))`),
  },
  (table) => [
    index('idx_sales_invoice_number').on(table.invoice_number),
    index('idx_sales_sync_status').on(table.sync_status),
    index('idx_sales_created_at').on(table.created_at),
  ]
);

export const saleItems = sqliteTable(
  'sale_items',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    sale_id: integer('sale_id')
      .notNull()
      .references(() => sales.id, { onDelete: 'cascade' }),
    product_id: integer('product_id')
      .notNull()
      .references(() => products.id, { onDelete: 'restrict' }),
    qty: integer('qty').notNull(),
    unit_price: real('unit_price').notNull(),
    discount: real('discount').notNull().default(0),
    tax_amount: real('tax_amount').notNull().default(0),
    line_total: real('line_total').notNull(),
  },
  (table) => [
    index('idx_sale_items_sale_id').on(table.sale_id),
    index('idx_sale_items_product_id').on(table.product_id),
  ]
);

export type ProductRow = typeof products.$inferSelect;
export type NewProductRow = typeof products.$inferInsert;

export type SaleRow = typeof sales.$inferSelect;
export type NewSaleRow = typeof sales.$inferInsert;

export type SaleItemRow = typeof saleItems.$inferSelect;
export type NewSaleItemRow = typeof saleItems.$inferInsert;
