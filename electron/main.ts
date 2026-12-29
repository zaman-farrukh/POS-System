import path from 'node:path';
import { app, BrowserWindow, dialog, ipcMain } from 'electron';
import { and, count, desc, eq, like, ne, or, sql } from 'drizzle-orm';
import { initDatabase, type DatabaseContext } from './db';
import {
  PAYMENT_METHOD_ENUM,
  products,
  saleItems,
  saleReturnItems,
  saleReturns,
  sales,
  shifts,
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
  CreateReturnPayload,
  CreateSalePayload,
  CsvImportRowInput,
  DiscountType,
  PaymentMethod,
  PaymentMethodTotal,
  Product,
  SaleRecord,
  SaleReturnRecord,
  SalesHistoryFilters,
  SaleSummaryRecord,
  ShiftRecord,
  UpdateProductPayload,
  ZReportSummary,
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

function generateReturnNumber(sqlite: DatabaseContext['sqlite']): string {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  const prefix = `RET-${y}${m}${d}-`;

  const row = sqlite
    .prepare(
      `SELECT return_number FROM sale_returns WHERE return_number LIKE ? ORDER BY id DESC LIMIT 1`
    )
    .get(`${prefix}%`) as { return_number: string } | undefined;

  let nextSeq = 1;
  if (row?.return_number) {
    const parsed = Number.parseInt(row.return_number.slice(prefix.length), 10);
    if (Number.isFinite(parsed) && parsed > 0) nextSeq = parsed + 1;
  }
  return `${prefix}${String(nextSeq).padStart(4, '0')}`;
}

function toLocalDateKey(isoString: string): string {
  const dt = new Date(isoString);
  if (Number.isNaN(dt.getTime())) return isoString.slice(0, 10);
  const y = dt.getFullYear();
  const m = String(dt.getMonth() + 1).padStart(2, '0');
  const d = String(dt.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function computeZReportForDate(targetDate?: string): ZReportSummary {
  const { db } = getDb();
  const dateKey =
    typeof targetDate === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(targetDate)
      ? targetDate
      : toLocalDateKey(new Date().toISOString());

  const allSales = db.select().from(sales).all();
  const daySales = allSales.filter((s) => toLocalDateKey(s.created_at) === dateKey);
  const allReturns = db.select().from(saleReturns).all();
  const dayReturns = allReturns.filter(
    (r) => toLocalDateKey(r.created_at) === dateKey
  );

  const methodMap = new Map<PaymentMethod, PaymentMethodTotal>();
  for (const method of PAYMENT_METHOD_ENUM) {
    methodMap.set(method, {
      method,
      sales_total: 0,
      returns_total: 0,
      net_total: 0,
      invoice_count: 0,
    });
  }

  let grossSales = 0;
  let discountTotal = 0;
  let taxTotal = 0;

  for (const s of daySales) {
    grossSales = roundCurrency(grossSales + s.grand_total);
    discountTotal = roundCurrency(discountTotal + s.discount_total);
    taxTotal = roundCurrency(taxTotal + s.tax_total);
    const bucket = methodMap.get(s.payment_method as PaymentMethod);
    if (bucket) {
      bucket.sales_total = roundCurrency(bucket.sales_total + s.grand_total);
      bucket.invoice_count += 1;
    }
  }

  let refundsTotal = 0;
  for (const r of dayReturns) {
    refundsTotal = roundCurrency(refundsTotal + r.refund_total);
    const bucket = methodMap.get(r.refund_method as PaymentMethod);
    if (bucket) {
      bucket.returns_total = roundCurrency(bucket.returns_total + r.refund_total);
    }
  }

  const byPaymentMethod = PAYMENT_METHOD_ENUM.map((method) => {
    const b = methodMap.get(method)!;
    b.net_total = roundCurrency(b.sales_total - b.returns_total);
    return b;
  });

  const netCash = methodMap.get('CASH')?.net_total ?? 0;

  return {
    date: dateKey,
    invoice_count: daySales.length,
    return_count: dayReturns.length,
    gross_sales: grossSales,
    discount_total: discountTotal,
    tax_total: taxTotal,
    refunds_total: refundsTotal,
    net_sales: roundCurrency(grossSales - refundsTotal),
    by_payment_method: byPaymentMethod,
    net_cash_sales: netCash,
  };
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

  ipcMain.handle(
    'sales:search',
    (_event, filters?: SalesHistoryFilters): SaleSummaryRecord[] => {
      const { db } = getDb();
      const q = (filters?.query ?? '').trim().toLowerCase();
      const methodFilter = filters?.payment_method ?? 'ALL';
      const dateFrom = filters?.date_from?.trim() || '';
      const dateTo = filters?.date_to?.trim() || '';
      const limit = Math.min(300, Math.max(1, Math.floor(filters?.limit ?? 150)));

      const allSales = db.select().from(sales).orderBy(desc(sales.id)).all();
      const allReturns = db.select().from(saleReturns).all();

      const refundedBySale = new Map<number, number>();
      for (const ret of allReturns) {
        refundedBySale.set(
          ret.sale_id,
          roundCurrency((refundedBySale.get(ret.sale_id) ?? 0) + ret.refund_total)
        );
      }

      const filtered = allSales.filter((sale) => {
        if (q && !sale.invoice_number.toLowerCase().includes(q)) return false;
        if (methodFilter !== 'ALL' && sale.payment_method !== methodFilter) {
          return false;
        }
        const localDate = toLocalDateKey(sale.created_at);
        if (dateFrom && localDate < dateFrom) return false;
        if (dateTo && localDate > dateTo) return false;
        return true;
      });

      return filtered.slice(0, limit).map((sale) => {
        const refunded = refundedBySale.get(sale.id) ?? 0;
        const return_status: SaleSummaryRecord['return_status'] =
          refunded <= 0
            ? 'NONE'
            : refunded >= sale.grand_total - 0.01
              ? 'FULL'
              : 'PARTIAL';
        return {
          ...sale,
          payment_method: sale.payment_method as PaymentMethod,
          refunded_total: refunded,
          return_status,
        };
      });
    }
  );

  ipcMain.handle(
    'sales:getReturnsBySaleId',
    (_event, saleId: number): SaleReturnRecord[] => {
      const { db } = getDb();
      const rows = db
        .select()
        .from(saleReturns)
        .where(eq(saleReturns.sale_id, Number(saleId)))
        .orderBy(desc(saleReturns.id))
        .all();

      return rows.map((ret) => {
        const items = db
          .select()
          .from(saleReturnItems)
          .where(eq(saleReturnItems.return_id, ret.id))
          .all();
        return {
          ...ret,
          refund_method: ret.refund_method as PaymentMethod,
          items,
        };
      });
    }
  );

  ipcMain.handle(
    'sales:createReturn',
    (_event, payload: CreateReturnPayload): SaleReturnRecord => {
      const { db, sqlite } = getDb();
      if (!payload || !Array.isArray(payload.items) || payload.items.length === 0) {
        throw new Error('Select at least one item to return.');
      }
      if (!isValidPaymentMethod(payload.refund_method)) {
        throw new Error(`Unsupported refund method: ${String(payload.refund_method)}`);
      }

      const reason =
        typeof payload.reason === 'string' && payload.reason.trim()
          ? payload.reason.trim()
          : 'Customer Return';

      const tx = sqlite.transaction((): SaleReturnRecord => {
        const saleRow = db
          .select()
          .from(sales)
          .where(eq(sales.id, Number(payload.sale_id)))
          .get();
        if (!saleRow) throw new Error('Original sale invoice not found.');

        const soldLines = db
          .select()
          .from(saleItems)
          .where(eq(saleItems.sale_id, saleRow.id))
          .all();
        const soldById = new Map(soldLines.map((l) => [l.id, l]));

        const prevReturns = db
          .select()
          .from(saleReturns)
          .where(eq(saleReturns.sale_id, saleRow.id))
          .all();
        const alreadyReturnedByLine = new Map<number, number>();
        for (const pr of prevReturns) {
          const prItems = db
            .select()
            .from(saleReturnItems)
            .where(eq(saleReturnItems.return_id, pr.id))
            .all();
          for (const pri of prItems) {
            alreadyReturnedByLine.set(
              pri.sale_item_id,
              (alreadyReturnedByLine.get(pri.sale_item_id) ?? 0) + pri.qty
            );
          }
        }

        const prepared: Array<{
          sale_item_id: number;
          product_id: number;
          qty: number;
          refund_amount: number;
        }> = [];
        let refundTotal = 0;

        for (const req of payload.items) {
          const qty = Math.floor(Number(req.qty));
          if (!Number.isFinite(qty) || qty <= 0) continue;

          const line = soldById.get(Number(req.sale_item_id));
          if (!line) throw new Error('Referenced invoice item not found.');

          const prevQty = alreadyReturnedByLine.get(line.id) ?? 0;
          const remaining = line.qty - prevQty;
          if (qty > remaining) {
            throw new Error(
              `Cannot return ${qty} unit(s); only ${remaining} remaining returnable.`
            );
          }

          // Proportional unit refund preserving exact net discounts & GST paid
          const perUnitRefund = line.line_total / line.qty;
          const refundAmount =
            qty === remaining && prevQty === 0
              ? roundCurrency(line.line_total)
              : roundCurrency(perUnitRefund * qty);

          refundTotal = roundCurrency(refundTotal + refundAmount);
          prepared.push({
            sale_item_id: line.id,
            product_id: line.product_id,
            qty,
            refund_amount: refundAmount,
          });
        }

        if (prepared.length === 0) {
          throw new Error('Return quantity must be greater than 0.');
        }

        const returnNumber = generateReturnNumber(sqlite);
        const createdAt = new Date().toISOString();

        const insertedReturn = db
          .insert(saleReturns)
          .values({
            return_number: returnNumber,
            sale_id: saleRow.id,
            invoice_number: saleRow.invoice_number,
            reason,
            refund_method: payload.refund_method,
            refund_total: refundTotal,
            created_at: createdAt,
          })
          .returning()
          .get();

        if (!insertedReturn) throw new Error('Failed to create return record.');

        const insertedItems = prepared.map((item) => {
          const row = db
            .insert(saleReturnItems)
            .values({
              return_id: insertedReturn.id,
              sale_item_id: item.sale_item_id,
              product_id: item.product_id,
              qty: item.qty,
              refund_amount: item.refund_amount,
            })
            .returning()
            .get();
          if (!row) throw new Error('Failed to persist returned item.');

          // Atomically restore returned stock back into inventory
          db.update(products)
            .set({ stock_qty: sql`${products.stock_qty} + ${item.qty}` })
            .where(eq(products.id, item.product_id))
            .run();

          return row;
        });

        return {
          ...insertedReturn,
          refund_method: insertedReturn.refund_method as PaymentMethod,
          items: insertedItems,
        };
      });

      return tx();
    }
  );

  // ── Z-Reports & Shifts ──────────────────────────────────────────────────────
  ipcMain.handle('reports:getZReport', (_event, date?: string): ZReportSummary => {
    return computeZReportForDate(date);
  });

  ipcMain.handle('shifts:getCurrent', (): ShiftRecord | null => {
    const { db } = getDb();
    const row = db
      .select()
      .from(shifts)
      .where(eq(shifts.status, 'OPEN'))
      .orderBy(desc(shifts.id))
      .get();
    return row ? { ...row, status: row.status as ShiftRecord['status'] } : null;
  });

  ipcMain.handle(
    'shifts:open',
    (_event, openingCash: number, openedBy?: string): ShiftRecord => {
      const { db } = getDb();
      const existing = db
        .select()
        .from(shifts)
        .where(eq(shifts.status, 'OPEN'))
        .get();
      if (existing) {
        throw new Error('A shift is already open. Close it before opening a new one.');
      }
      const cash = roundCurrency(Math.max(0, Number(openingCash) || 0));
      const inserted = db
        .insert(shifts)
        .values({
          opened_at: new Date().toISOString(),
          opening_cash: cash,
          opened_by: openedBy?.trim() || 'Default Cashier',
          status: 'OPEN',
        })
        .returning()
        .get();
      if (!inserted) throw new Error('Failed to open shift.');
      return { ...inserted, status: inserted.status as ShiftRecord['status'] };
    }
  );

  ipcMain.handle(
    'shifts:close',
    (_event, closingCashActual: number, notes?: string): ShiftRecord => {
      const { db } = getDb();
      const current = db
        .select()
        .from(shifts)
        .where(eq(shifts.status, 'OPEN'))
        .orderBy(desc(shifts.id))
        .get();
      if (!current) throw new Error('No open shift found to close.');

      const actual = roundCurrency(Math.max(0, Number(closingCashActual) || 0));
      // Compute expected cash drawer balance from cash sales - cash refunds since shift opened
      const allSales = db.select().from(sales).all();
      const allReturns = db.select().from(saleReturns).all();
      const shiftStart = new Date(current.opened_at).getTime();

      const cashSales = allSales
        .filter(
          (s) =>
            s.payment_method === 'CASH' &&
            new Date(s.created_at).getTime() >= shiftStart
        )
        .reduce((sum, s) => sum + s.grand_total, 0);
      const cashRefunds = allReturns
        .filter(
          (r) =>
            r.refund_method === 'CASH' &&
            new Date(r.created_at).getTime() >= shiftStart
        )
        .reduce((sum, r) => sum + r.refund_total, 0);

      const expected = roundCurrency(current.opening_cash + cashSales - cashRefunds);
      const difference = roundCurrency(actual - expected);

      const updated = db
        .update(shifts)
        .set({
          closed_at: new Date().toISOString(),
          closing_cash_expected: expected,
          closing_cash_actual: actual,
          cash_difference: difference,
          notes: notes?.trim() || null,
          status: 'CLOSED',
        })
        .where(eq(shifts.id, current.id))
        .returning()
        .get();

      if (!updated) throw new Error('Failed to close shift.');
      return { ...updated, status: updated.status as ShiftRecord['status'] };
    }
  );

  ipcMain.handle('shifts:listRecent', (_event, limit = 20): ShiftRecord[] => {
    const { db } = getDb();
    const safeLimit = Math.min(100, Math.max(1, Math.floor(Number(limit) || 20)));
    return db
      .select()
      .from(shifts)
      .orderBy(desc(shifts.id))
      .limit(safeLimit)
      .all()
      .map((s) => ({ ...s, status: s.status as ShiftRecord['status'] }));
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

  mainWindow.webContents.on('did-fail-load', (_event, code, desc, url) => {
    console.error(`[MAIN] Renderer failed to load (${code}): ${desc} (${url})`);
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
