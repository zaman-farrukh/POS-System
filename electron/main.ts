import path from 'node:path';
import { app, BrowserWindow, dialog, ipcMain } from 'electron';
import { and, count, desc, eq, like, ne, or, sql } from 'drizzle-orm';
import { initDatabase, type DatabaseContext } from './db';
import {
  PAYMENT_METHOD_ENUM,
  products,
  saleItems,
  sales,
  type ProductRow,
} from './db/schema';
import { printerService } from './services/printer.service';
import { calculateCartTotals, roundCurrency } from '../src/utils/calculations';
import type {
  AdjustStockPayload,
  BulkImportResult,
  CartItem,
  CompletedSaleReceipt,
  CreateProductPayload,
  CreateSalePayload,
  CsvImportRowInput,
  DiscountType,
  PaymentMethod,
  Product,
  SaleRecord,
  UpdateProductPayload,
} from '../src/types/pos';

// Store metadata placeholder — move to a `store_settings` SQLite table in a future iteration
const STORE_INFO = {
  name: 'VELO',
  branch: 'Main Branch — Gulberg III, Lahore',
  address: 'Plot 42-B, Main Boulevard, Gulberg III',
  phone: '+92 42 3571 0042',
  ntn: '42101-1234567-1',
  strn: '32-77-8761-234-19',
  fbrPosId: 'POS-LHR-0001-DEV',
};

let mainWindow: BrowserWindow | null = null;
let dbContext: DatabaseContext | null = null;

function getDb(): DatabaseContext {
  if (!dbContext) {
    throw new Error('Database has not been initialized.');
  }
  return dbContext;
}

function mapProduct(row: ProductRow): Product {
  return {
    id: row.id,
    barcode: row.barcode,
    name: row.name,
    category: row.category,
    cost_price: row.cost_price,
    sale_price: row.sale_price,
    tax_rate: row.tax_rate,
    stock_qty: row.stock_qty,
    is_active: Boolean(row.is_active),
  };
}

function isValidPaymentMethod(value: string): value is PaymentMethod {
  return (PAYMENT_METHOD_ENUM as readonly string[]).includes(value);
}

function isValidDiscountType(value: string): value is DiscountType {
  return value === 'FLAT' || value === 'PERCENT';
}

/**
 * Generates sequential daily invoice numbers (e.g., INV-20261228-0001).
 * Called inside the SQLite write transaction so concurrent sequences never collide.
 */
function generateInvoiceNumber(sqlite: DatabaseContext['sqlite']): string {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  const prefix = `INV-${y}${m}${d}-`;

  const row = sqlite
    .prepare(
      `SELECT invoice_number FROM sales WHERE invoice_number LIKE ? ORDER BY id DESC LIMIT 1`
    )
    .get(`${prefix}%`) as { invoice_number: string } | undefined;

  let nextSeq = 1;
  if (row?.invoice_number) {
    const suffix = row.invoice_number.slice(prefix.length);
    const parsed = Number.parseInt(suffix, 10);
    if (Number.isFinite(parsed) && parsed > 0) {
      nextSeq = parsed + 1;
    }
  }

  return `${prefix}${String(nextSeq).padStart(4, '0')}`;
}

function validateProductFields(input: CreateProductPayload) {
  const barcode = typeof input.barcode === 'string' ? input.barcode.trim() : '';
  const name = typeof input.name === 'string' ? input.name.trim() : '';
  const category =
    typeof input.category === 'string' && input.category.trim()
      ? input.category.trim()
      : 'General';
  const cost_price = roundCurrency(Number(input.cost_price ?? 0));
  const sale_price = roundCurrency(Number(input.sale_price));
  const tax_rate = roundCurrency(Number(input.tax_rate ?? 0));
  const stock_qty = Math.floor(Number(input.stock_qty ?? 0));
  const is_active = input.is_active !== false;

  if (!barcode) throw new Error('Barcode is required.');
  if (!name) throw new Error('Product name is required.');
  if (!Number.isFinite(cost_price) || cost_price < 0) {
    throw new Error('Cost price must be 0 or greater.');
  }
  if (!Number.isFinite(sale_price) || sale_price <= 0) {
    throw new Error('Sale price must be greater than 0.');
  }
  if (!Number.isFinite(tax_rate) || tax_rate < 0 || tax_rate > 100) {
    throw new Error('Tax rate must be between 0% and 100%.');
  }
  if (!Number.isFinite(stock_qty) || stock_qty < 0) {
    throw new Error('Stock quantity must be 0 or greater.');
  }

  return { barcode, name, category, cost_price, sale_price, tax_rate, stock_qty, is_active };
}

function registerIpcHandlers(): void {
  // ── Products ────────────────────────────────────────────────────────────────
  ipcMain.handle('products:list', (_event, query?: string): Product[] => {
    const { db } = getDb();
    const trimmed = typeof query === 'string' ? query.trim() : '';

    if (!trimmed) {
      const rows = db
        .select()
        .from(products)
        .where(eq(products.is_active, true))
        .orderBy(products.name)
        .all();
      return rows.map(mapProduct);
    }

    const pattern = `%${trimmed}%`;
    const rows = db
      .select()
      .from(products)
      .where(
        and(
          eq(products.is_active, true),
          or(
            like(products.name, pattern),
            like(products.barcode, pattern),
            like(products.category, pattern)
          )
        )
      )
      .orderBy(products.name)
      .limit(50)
      .all();

    return rows.map(mapProduct);
  });

  ipcMain.handle('products:listAll', (_event, query?: string): Product[] => {
    const { db } = getDb();
    const trimmed = typeof query === 'string' ? query.trim() : '';

    if (!trimmed) {
      return db.select().from(products).orderBy(products.name).all().map(mapProduct);
    }

    const pattern = `%${trimmed}%`;
    return db
      .select()
      .from(products)
      .where(
        or(
          like(products.name, pattern),
          like(products.barcode, pattern),
          like(products.category, pattern)
        )
      )
      .orderBy(products.name)
      .all()
      .map(mapProduct);
  });

  ipcMain.handle(
    'products:getByBarcode',
    (_event, barcode: string): Product | null => {
      const { db } = getDb();
      const cleaned = typeof barcode === 'string' ? barcode.trim() : '';
      if (!cleaned) return null;

      const row = db
        .select()
        .from(products)
        .where(and(eq(products.barcode, cleaned), eq(products.is_active, true)))
        .get();

      return row ? mapProduct(row) : null;
    }
  );

  ipcMain.handle(
    'products:create',
    (_event, payload: CreateProductPayload): Product => {
      const { db } = getDb();
      const clean = validateProductFields(payload);

      const existing = db
        .select({ id: products.id })
        .from(products)
        .where(eq(products.barcode, clean.barcode))
        .get();

      if (existing) {
        throw new Error(`Barcode "${clean.barcode}" already exists in inventory.`);
      }

      const inserted = db.insert(products).values(clean).returning().get();
      if (!inserted) {
        throw new Error('Failed to insert new product.');
      }
      return mapProduct(inserted);
    }
  );

  ipcMain.handle(
    'products:update',
    (_event, payload: UpdateProductPayload): Product => {
      const { db } = getDb();
      const id = Number(payload.id);
      if (!Number.isFinite(id) || id <= 0) {
        throw new Error('Invalid product ID.');
      }

      const clean = validateProductFields(payload);

      const target = db
        .select({ id: products.id })
        .from(products)
        .where(eq(products.id, id))
        .get();
      if (!target) {
        throw new Error('Product not found.');
      }

      const conflict = db
        .select({ id: products.id })
        .from(products)
        .where(and(eq(products.barcode, clean.barcode), ne(products.id, id)))
        .get();
      if (conflict) {
        throw new Error(
          `Another product already uses barcode "${clean.barcode}".`
        );
      }

      const updated = db
        .update(products)
        .set(clean)
        .where(eq(products.id, id))
        .returning()
        .get();
      if (!updated) {
        throw new Error('Failed to update product.');
      }
      return mapProduct(updated);
    }
  );

  ipcMain.handle(
    'products:adjustStock',
    (_event, payload: AdjustStockPayload): Product => {
      const { db, sqlite } = getDb();
      const id = Number(payload.id);
      const delta = Math.trunc(Number(payload.delta));
      if (!Number.isFinite(id) || id <= 0) {
        throw new Error('Invalid product ID.');
      }
      if (!Number.isFinite(delta) || delta === 0) {
        throw new Error('Stock adjustment quantity must be non-zero.');
      }

      const tx = sqlite.transaction((): Product => {
        const current = db
          .select()
          .from(products)
          .where(eq(products.id, id))
          .get();
        if (!current) throw new Error('Product not found.');

        const nextQty = current.stock_qty + delta;
        if (nextQty < 0) {
          throw new Error(
            `Cannot deduct ${Math.abs(delta)} unit(s) — only ${current.stock_qty} available.`
          );
        }

        const updated = db
          .update(products)
          .set({ stock_qty: nextQty })
          .where(eq(products.id, id))
          .returning()
          .get();
        if (!updated) throw new Error('Failed to adjust stock.');
        return mapProduct(updated);
      });

      return tx();
    }
  );

  ipcMain.handle(
    'products:setActive',
    (_event, id: number, isActive: boolean): Product => {
      const { db } = getDb();
      const updated = db
        .update(products)
        .set({ is_active: Boolean(isActive) })
        .where(eq(products.id, Number(id)))
        .returning()
        .get();
      if (!updated) throw new Error('Product not found.');
      return mapProduct(updated);
    }
  );

  ipcMain.handle(
    'products:bulkImport',
    (_event, rows: CsvImportRowInput[]): BulkImportResult => {
      const { db, sqlite } = getDb();
      if (!Array.isArray(rows) || rows.length === 0) {
        throw new Error('No product rows provided for import.');
      }

      const tx = sqlite.transaction((): BulkImportResult => {
        let inserted = 0;
        let skippedDuplicates = 0;
        const errors: string[] = [];

        rows.forEach((raw, idx) => {
          try {
            const clean = validateProductFields({ ...raw, is_active: true });
            const res = db
              .insert(products)
              .values(clean)
              .onConflictDoNothing({ target: products.barcode })
              .run();
            if (res.changes > 0) {
              inserted += 1;
            } else {
              skippedDuplicates += 1;
            }
          } catch (err) {
            errors.push(
              `Row ${idx + 1}: ${err instanceof Error ? err.message : 'Invalid row'}`
            );
          }
        });

        return { inserted, skippedDuplicates, errors };
      });

      return tx();
    }
  );

  // ── Sales (Atomic Transaction) ──────────────────────────────────────────────
  ipcMain.handle(
    'sales:create',
    (_event, payload: CreateSalePayload): CompletedSaleReceipt => {
      const { db, sqlite } = getDb();

      if (!payload || !Array.isArray(payload.items) || payload.items.length === 0) {
        throw new Error('Cannot complete a sale with an empty cart.');
      }

      if (!isValidPaymentMethod(payload.payment_method)) {
        throw new Error(`Unsupported payment method: ${String(payload.payment_method)}`);
      }

      const cartDiscountType: DiscountType = isValidDiscountType(
        payload.cart_discount_type
      )
        ? payload.cart_discount_type
        : 'FLAT';
      const cartDiscountValue = Number.isFinite(payload.cart_discount_value)
        ? Math.max(0, payload.cart_discount_value)
        : 0;
      const cashierName =
        typeof payload.cashier_name === 'string' && payload.cashier_name.trim()
          ? payload.cashier_name.trim()
          : 'Default Cashier';

      // Wrap validation, sale creation, line items, and stock decrement atomically
      const executeSaleTransaction = sqlite.transaction((): CompletedSaleReceipt => {
        const authoritativeCartItems: CartItem[] = [];

        for (const reqItem of payload.items) {
          const qty = Math.floor(Number(reqItem.qty));
          if (!Number.isFinite(qty) || qty <= 0) {
            throw new Error(`Invalid quantity for product ID ${reqItem.product_id}.`);
          }

          const productRow = db
            .select()
            .from(products)
            .where(
              and(
                eq(products.id, Number(reqItem.product_id)),
                eq(products.is_active, true)
              )
            )
            .get();

          if (!productRow) {
            throw new Error(`Product ID ${reqItem.product_id} not found or inactive.`);
          }

          if (productRow.stock_qty < qty) {
            throw new Error(
              `Insufficient stock for "${productRow.name}". Available: ${productRow.stock_qty}, requested: ${qty}.`
            );
          }

          authoritativeCartItems.push({
            product: mapProduct(productRow),
            qty,
            discountType: isValidDiscountType(reqItem.discount_type)
              ? reqItem.discount_type
              : 'FLAT',
            discountValue: Number.isFinite(reqItem.discount_value)
              ? Math.max(0, reqItem.discount_value)
              : 0,
          });
        }

        // Recalculate totals strictly from DB prices (never trust client totals)
        const totals = calculateCartTotals(
          authoritativeCartItems,
          cartDiscountType,
          cartDiscountValue
        );

        const isCash = payload.payment_method === 'CASH';
        const amountTendered = isCash
          ? roundCurrency(Number(payload.amount_tendered))
          : totals.grandTotal;

        if (!Number.isFinite(amountTendered) || amountTendered < totals.grandTotal) {
          throw new Error(
            `Amount tendered (Rs. ${amountTendered.toFixed(2)}) is less than grand total (Rs. ${totals.grandTotal.toFixed(2)}).`
          );
        }

        const changeDue = isCash
          ? roundCurrency(amountTendered - totals.grandTotal)
          : 0;
        const invoiceNumber = generateInvoiceNumber(sqlite);
        const createdAt = new Date().toISOString();

        const insertedSale = db
          .insert(sales)
          .values({
            invoice_number: invoiceNumber,
            subtotal: totals.subtotal,
            discount_total: totals.discountTotal,
            tax_total: totals.taxTotal,
            grand_total: totals.grandTotal,
            payment_method: payload.payment_method,
            amount_tendered: amountTendered,
            change_due: changeDue,
            fbr_invoice_number: null, // Populated once FBR IMS fiscalization integrates
            sync_status: 'PENDING',
            created_at: createdAt,
          })
          .returning()
          .get();

        if (!insertedSale) {
          throw new Error('Failed to create sale record.');
        }

        const receiptItems: CompletedSaleReceipt['items'] = [];

        for (const line of totals.lines) {
          const insertedItem = db
            .insert(saleItems)
            .values({
              sale_id: insertedSale.id,
              product_id: line.productId,
              qty: line.qty,
              unit_price: line.unitPrice,
              discount: line.totalDiscount,
              tax_amount: line.taxAmount,
              line_total: line.lineTotal,
            })
            .returning()
            .get();

          if (!insertedItem) {
            throw new Error(`Failed to persist sale line for "${line.name}".`);
          }

          // Atomically decrement stock inside the same transaction
          const updateResult = db
            .update(products)
            .set({
              stock_qty: sql`${products.stock_qty} - ${line.qty}`,
            })
            .where(eq(products.id, line.productId))
            .run();

          if (updateResult.changes !== 1) {
            throw new Error(`Failed to decrement stock for "${line.name}".`);
          }

          receiptItems.push({
            ...insertedItem,
            product_name: line.name,
            product_barcode: line.barcode,
            tax_rate: line.taxRate,
          });
        }

        return {
          sale: {
            ...insertedSale,
            payment_method: insertedSale.payment_method as PaymentMethod,
          },
          items: receiptItems,
          store: STORE_INFO,
          cashierName,
        };
      });

      return executeSaleTransaction();
    }
  );

  ipcMain.handle('sales:getRecent', (_event, limit = 20): SaleRecord[] => {
    const { db } = getDb();
    const safeLimit = Math.min(100, Math.max(1, Math.floor(Number(limit) || 20)));
    const rows = db
      .select()
      .from(sales)
      .orderBy(desc(sales.id))
      .limit(safeLimit)
      .all();

    return rows.map((row) => ({
      ...row,
      payment_method: row.payment_method as PaymentMethod,
    }));
  });

  ipcMain.handle(
    'sales:getById',
    (_event, id: number): CompletedSaleReceipt | null => {
      const { db } = getDb();
      const saleRow = db
        .select()
        .from(sales)
        .where(eq(sales.id, Number(id)))
        .get();

      if (!saleRow) return null;

      const joinedItems = db
        .select({
          id: saleItems.id,
          sale_id: saleItems.sale_id,
          product_id: saleItems.product_id,
          qty: saleItems.qty,
          unit_price: saleItems.unit_price,
          discount: saleItems.discount,
          tax_amount: saleItems.tax_amount,
          line_total: saleItems.line_total,
          product_name: products.name,
          product_barcode: products.barcode,
          tax_rate: products.tax_rate,
        })
        .from(saleItems)
        .innerJoin(products, eq(saleItems.product_id, products.id))
        .where(eq(saleItems.sale_id, saleRow.id))
        .all();

      return {
        sale: {
          ...saleRow,
          payment_method: saleRow.payment_method as PaymentMethod,
        },
        items: joinedItems,
        store: STORE_INFO,
        cashierName: 'Default Cashier',
      };
    }
  );

  ipcMain.handle('sales:getPendingSyncCount', (): number => {
    const { db } = getDb();
    const row = db
      .select({ value: count() })
      .from(sales)
      .where(eq(sales.sync_status, 'PENDING'))
      .get();
    return row?.value ?? 0;
  });

  // ── Thermal Printer ─────────────────────────────────────────────────────────
  ipcMain.handle(
    'printer:printReceipt',
    async (_event, receipt: CompletedSaleReceipt) => {
      return printerService.printReceipt(receipt);
    }
  );

  ipcMain.handle('printer:kickDrawer', async () => {
    return printerService.kickCashDrawer();
  });

  ipcMain.handle('printer:getStatus', () => {
    return printerService.getStatus();
  });

  // ── System Info ─────────────────────────────────────────────────────────────
  ipcMain.handle('system:getAppInfo', () => {
    const { db, dbPath } = getDb();
    const pendingRow = db
      .select({ value: count() })
      .from(sales)
      .where(eq(sales.sync_status, 'PENDING'))
      .get();

    return {
      appVersion: app.getVersion(),
      dbPath,
      pendingSyncCount: pendingRow?.value ?? 0,
      platform: process.platform,
      isPackaged: app.isPackaged,
    };
  });
}

function createWindow(): void {
  mainWindow = new BrowserWindow({
    width: 1366,
    height: 820,
    minWidth: 1024,
    minHeight: 680,
    show: false,
    backgroundColor: '#090d16',
    autoHideMenuBar: true,
    title: 'VELO — Offline-First Point of Sale',
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      spellcheck: false,
    },
  });

  mainWindow.once('ready-to-show', () => {
    mainWindow?.show();
  });

  const devServerUrl = process.env['VITE_DEV_SERVER_URL'];
  if (devServerUrl) {
    void mainWindow.loadURL(devServerUrl);
  } else {
    void mainWindow.loadFile(path.join(__dirname, '../dist/index.html'));
  }

  mainWindow.on('closed', () => {
    mainWindow = null;
  });
}

// Enforce single-instance lock so two POS terminals cannot compete over SQLite/printer
const gotLock = app.requestSingleInstanceLock();
if (!gotLock) {
  app.quit();
} else {
  app.on('second-instance', () => {
    if (mainWindow) {
      if (mainWindow.isMinimized()) mainWindow.restore();
      mainWindow.focus();
    }
  });

  app
    .whenReady()
    .then(() => {
      const dbPath = path.join(app.getPath('userData'), 'pos-local.db');
      dbContext = initDatabase(dbPath);
      registerIpcHandlers();
      createWindow();

      app.on('activate', () => {
        if (BrowserWindow.getAllWindows().length === 0) {
          createWindow();
        }
      });
    })
    .catch((err: unknown) => {
      const message =
        err instanceof Error ? err.stack || err.message : String(err);
      console.error('[MAIN] Fatal startup error:', message);
      dialog.showErrorBox('VELO POS Startup Error', message);
      app.quit();
    });

  app.on('window-all-closed', () => {
    if (process.platform !== 'darwin') {
      app.quit();
    }
  });

  app.on('before-quit', () => {
    if (dbContext) {
      dbContext.sqlite.close();
      dbContext = null;
    }
  });
}
