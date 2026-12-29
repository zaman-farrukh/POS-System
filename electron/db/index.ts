import path from 'node:path';
import fs from 'node:fs';
import Database from 'better-sqlite3';
import { drizzle, type BetterSQLite3Database } from 'drizzle-orm/better-sqlite3';
import * as schema from './schema';
import { seedProducts } from './seed';

export interface DatabaseContext {
  sqlite: Database.Database;
  db: BetterSQLite3Database<typeof schema>;
  dbPath: string;
}

const BOOTSTRAP_DDL = `
CREATE TABLE IF NOT EXISTS products (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  barcode TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL,
  category TEXT NOT NULL,
  cost_price REAL NOT NULL DEFAULT 0,
  sale_price REAL NOT NULL,
  tax_rate REAL NOT NULL DEFAULT 0,
  stock_qty INTEGER NOT NULL DEFAULT 0,
  is_active INTEGER NOT NULL DEFAULT 1
);

CREATE INDEX IF NOT EXISTS idx_products_barcode ON products (barcode);
CREATE INDEX IF NOT EXISTS idx_products_category ON products (category);
CREATE INDEX IF NOT EXISTS idx_products_active ON products (is_active);

CREATE TABLE IF NOT EXISTS sales (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  invoice_number TEXT NOT NULL UNIQUE,
  subtotal REAL NOT NULL,
  discount_total REAL NOT NULL DEFAULT 0,
  tax_total REAL NOT NULL DEFAULT 0,
  grand_total REAL NOT NULL,
  payment_method TEXT NOT NULL CHECK (payment_method IN ('CASH', 'CARD', 'JAZZCASH', 'EASYPAISA', 'RAAST')),
  amount_tendered REAL NOT NULL,
  change_due REAL NOT NULL DEFAULT 0,
  fbr_invoice_number TEXT,
  sync_status TEXT NOT NULL DEFAULT 'PENDING' CHECK (sync_status IN ('PENDING', 'SYNCED')),
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

CREATE INDEX IF NOT EXISTS idx_sales_invoice_number ON sales (invoice_number);
CREATE INDEX IF NOT EXISTS idx_sales_sync_status ON sales (sync_status);
CREATE INDEX IF NOT EXISTS idx_sales_created_at ON sales (created_at);

CREATE TABLE IF NOT EXISTS sale_items (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  sale_id INTEGER NOT NULL REFERENCES sales (id) ON DELETE CASCADE,
  product_id INTEGER NOT NULL REFERENCES products (id) ON DELETE RESTRICT,
  qty INTEGER NOT NULL CHECK (qty > 0),
  unit_price REAL NOT NULL,
  discount REAL NOT NULL DEFAULT 0,
  tax_amount REAL NOT NULL DEFAULT 0,
  line_total REAL NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_sale_items_sale_id ON sale_items (sale_id);
CREATE INDEX IF NOT EXISTS idx_sale_items_product_id ON sale_items (product_id);

CREATE TABLE IF NOT EXISTS sale_returns (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  return_number TEXT NOT NULL UNIQUE,
  sale_id INTEGER NOT NULL REFERENCES sales (id) ON DELETE RESTRICT,
  invoice_number TEXT NOT NULL,
  reason TEXT NOT NULL DEFAULT 'Customer Return',
  refund_method TEXT NOT NULL CHECK (refund_method IN ('CASH', 'CARD', 'JAZZCASH', 'EASYPAISA', 'RAAST')),
  refund_total REAL NOT NULL,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

CREATE INDEX IF NOT EXISTS idx_sale_returns_sale_id ON sale_returns (sale_id);
CREATE INDEX IF NOT EXISTS idx_sale_returns_created_at ON sale_returns (created_at);

CREATE TABLE IF NOT EXISTS sale_return_items (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  return_id INTEGER NOT NULL REFERENCES sale_returns (id) ON DELETE CASCADE,
  sale_item_id INTEGER NOT NULL REFERENCES sale_items (id) ON DELETE RESTRICT,
  product_id INTEGER NOT NULL REFERENCES products (id) ON DELETE RESTRICT,
  qty INTEGER NOT NULL CHECK (qty > 0),
  refund_amount REAL NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_sale_return_items_return_id ON sale_return_items (return_id);
CREATE INDEX IF NOT EXISTS idx_sale_return_items_sale_item_id ON sale_return_items (sale_item_id);

CREATE TABLE IF NOT EXISTS shifts (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  opened_at TEXT NOT NULL,
  closed_at TEXT,
  opening_cash REAL NOT NULL DEFAULT 0,
  closing_cash_expected REAL,
  closing_cash_actual REAL,
  cash_difference REAL,
  opened_by TEXT NOT NULL DEFAULT 'Default Cashier',
  notes TEXT,
  status TEXT NOT NULL DEFAULT 'OPEN' CHECK (status IN ('OPEN', 'CLOSED'))
);

CREATE INDEX IF NOT EXISTS idx_shifts_status ON shifts (status);
`;

/**
 * Initializes the local SQLite database with crash-safe WAL settings, ensures
 * core tables/indexes exist, and seeds demo retail products on first launch.
 */
export function initDatabase(dbFilePath: string): DatabaseContext {
  const dir = path.dirname(dbFilePath);
  if (!fs.existsSync(dir)) {
    fs.mkdirSync(dir, { recursive: true });
  }

  const sqlite = new Database(dbFilePath);

  // Offline-first durability & concurrency tuning
  sqlite.pragma('journal_mode = WAL');
  sqlite.pragma('synchronous = NORMAL');
  sqlite.pragma('foreign_keys = ON');
  sqlite.pragma('busy_timeout = 5000');

  sqlite.exec(BOOTSTRAP_DDL);

  const db = drizzle(sqlite, { schema });
  const seeded = seedProducts(db);
  if (seeded > 0) {
    console.info(`[DB] Seeded ${seeded} initial retail products into ${dbFilePath}`);
  }

  return { sqlite, db, dbPath: dbFilePath };
}
