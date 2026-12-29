import { SEED_PRODUCTS } from '@/data/seedProducts';
import { calculateCartTotals, roundCurrency } from '@/utils/calculations';
import {
  PAYMENT_METHODS,
  type CartItem,
  type CompletedSaleReceipt,
  type CreateSalePayload,
  type PaymentMethod,
  type PosAPI,
  type Product,
  type SaleRecord,
} from '@/types/pos';

/**
 * Browser-only demo adapter implementing `window.posAPI` via `localStorage`.
 *
 * Activates ONLY when running outside Electron (e.g., Vercel static deployment)
 * so the desktop Electron + SQLite build remains 100% untouched.
 */

const PRODUCTS_KEY = 'velo-pos-demo-products-v1';
const SALES_KEY = 'velo-pos-demo-sales-v1';

const DEMO_STORE_INFO: CompletedSaleReceipt['store'] = {
  name: 'VELO',
  branch: 'Main Branch — Gulberg III, Lahore (Web Demo)',
  address: 'Plot 42-B, Main Boulevard, Gulberg III',
  phone: '+92 42 3571 0042',
  ntn: '42101-1234567-1',
  strn: '32-77-8761-234-19',
  fbrPosId: 'POS-LHR-0001-WEB',
};

function readStorage<T>(key: string, fallback: T): T {
  try {
    const raw = window.localStorage.getItem(key);
    return raw ? (JSON.parse(raw) as T) : fallback;
  } catch {
    return fallback;
  }
}

function writeStorage<T>(key: string, value: T): void {
  try {
    window.localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // Ignore quota or restricted storage errors in private browsing
  }
}

function loadProducts(): Product[] {
  const stored = readStorage<Product[] | null>(PRODUCTS_KEY, null);
  if (stored && Array.isArray(stored) && stored.length > 0) {
    return stored;
  }
  const cloned = SEED_PRODUCTS.map((p) => ({ ...p }));
  writeStorage(PRODUCTS_KEY, cloned);
  return cloned;
}

function loadSales(): CompletedSaleReceipt[] {
  return readStorage<CompletedSaleReceipt[]>(SALES_KEY, []);
}

function generateInvoiceNumber(existing: CompletedSaleReceipt[]): string {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  const prefix = `INV-${y}${m}${d}-`;

  let maxSeq = 0;
  for (const entry of existing) {
    if (entry.sale.invoice_number.startsWith(prefix)) {
      const seq = Number.parseInt(entry.sale.invoice_number.slice(prefix.length), 10);
      if (Number.isFinite(seq) && seq > maxSeq) maxSeq = seq;
    }
  }
  return `${prefix}${String(maxSeq + 1).padStart(4, '0')}`;
}

export function createBrowserDemoApi(): PosAPI {
  return {
    products: {
      async list(query?: string): Promise<Product[]> {
        const list = loadProducts().filter((p) => p.is_active);
        const q = (query ?? '').trim().toLowerCase();
        const filtered = q
          ? list.filter(
              (p) =>
                p.name.toLowerCase().includes(q) ||
                p.barcode.toLowerCase().includes(q) ||
                p.category.toLowerCase().includes(q)
            )
          : list;
        return filtered.sort((a, b) => a.name.localeCompare(b.name));
      },

      async getByBarcode(barcode: string): Promise<Product | null> {
        const cleaned = barcode.trim();
        if (!cleaned) return null;
        return (
          loadProducts().find((p) => p.is_active && p.barcode === cleaned) ?? null
        );
      },
    },

    sales: {
      async create(payload: CreateSalePayload): Promise<CompletedSaleReceipt> {
        if (!payload.items.length) {
          throw new Error('Cannot complete a sale with an empty cart.');
        }
        if (!(PAYMENT_METHODS as readonly string[]).includes(payload.payment_method)) {
          throw new Error(`Unsupported payment method: ${payload.payment_method}`);
        }

        const products = loadProducts();
        const existingSales = loadSales();
        const cartItems: CartItem[] = [];

        for (const reqItem of payload.items) {
          const qty = Math.floor(Number(reqItem.qty));
          if (!Number.isFinite(qty) || qty <= 0) {
            throw new Error(`Invalid quantity for product ID ${reqItem.product_id}.`);
          }
          const product = products.find(
            (p) => p.id === Number(reqItem.product_id) && p.is_active
          );
          if (!product) {
            throw new Error(`Product ID ${reqItem.product_id} not found.`);
          }
          if (product.stock_qty < qty) {
            throw new Error(
              `Insufficient stock for "${product.name}". Available: ${product.stock_qty}.`
            );
          }
          cartItems.push({
            product,
            qty,
            discountType: reqItem.discount_type === 'PERCENT' ? 'PERCENT' : 'FLAT',
            discountValue: Math.max(0, Number(reqItem.discount_value) || 0),
          });
        }

        const totals = calculateCartTotals(
          cartItems,
          payload.cart_discount_type === 'PERCENT' ? 'PERCENT' : 'FLAT',
          Math.max(0, Number(payload.cart_discount_value) || 0)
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

        const nextSaleId =
          existingSales.reduce((max, s) => Math.max(max, s.sale.id), 0) + 1;
        const sale: SaleRecord = {
          id: nextSaleId,
          invoice_number: generateInvoiceNumber(existingSales),
          subtotal: totals.subtotal,
          discount_total: totals.discountTotal,
          tax_total: totals.taxTotal,
          grand_total: totals.grandTotal,
          payment_method: payload.payment_method as PaymentMethod,
          amount_tendered: amountTendered,
          change_due: isCash ? roundCurrency(amountTendered - totals.grandTotal) : 0,
          fbr_invoice_number: null,
          sync_status: 'PENDING',
          created_at: new Date().toISOString(),
        };

        const items: CompletedSaleReceipt['items'] = totals.lines.map((line, idx) => {
          const target = products.find((p) => p.id === line.productId);
          if (target) {
            target.stock_qty = Math.max(0, target.stock_qty - line.qty);
          }
          return {
            id: nextSaleId * 1000 + idx + 1,
            sale_id: sale.id,
            product_id: line.productId,
            qty: line.qty,
            unit_price: line.unitPrice,
            discount: line.totalDiscount,
            tax_amount: line.taxAmount,
            line_total: line.lineTotal,
            product_name: line.name,
            product_barcode: line.barcode,
            tax_rate: line.taxRate,
          };
        });

        const receipt: CompletedSaleReceipt = {
          sale,
          items,
          store: DEMO_STORE_INFO,
          cashierName: payload.cashier_name?.trim() || 'Demo Cashier',
        };

        writeStorage(PRODUCTS_KEY, products);
        writeStorage(SALES_KEY, [receipt, ...existingSales]);
        return receipt;
      },

      async getRecent(limit = 20): Promise<SaleRecord[]> {
        return loadSales()
          .slice(0, Math.min(100, Math.max(1, limit)))
          .map((r) => r.sale);
      },

      async getById(id: number): Promise<CompletedSaleReceipt | null> {
        return loadSales().find((r) => r.sale.id === Number(id)) ?? null;
      },

      async getPendingSyncCount(): Promise<number> {
        return loadSales().filter((r) => r.sale.sync_status === 'PENDING').length;
      },
    },

    printer: {
      async printReceipt(receipt: CompletedSaleReceipt) {
        console.info('[VELO WEB DEMO] Simulated 80mm receipt print:', receipt.sale.invoice_number);
        return {
          success: true,
          mode: 'mock',
          message: `Web Demo: simulated 80mm print for ${receipt.sale.invoice_number} (use "System Print" to print via browser).`,
          bytesWritten: 0,
          textPreview: `VELO Web Demo Receipt — ${receipt.sale.invoice_number}`,
          htmlPreview: `<pre>VELO Web Demo Receipt — ${receipt.sale.invoice_number}</pre>`,
        };
      },

      async kickDrawer() {
        return {
          success: true,
          message: 'Web Demo: cash drawer pulse simulated.',
        };
      },

      async getStatus() {
        return {
          mode: 'mock',
          connected: true,
          deviceName: 'Web Demo Preview (Browser)',
          paperWidthMm: 80,
        };
      },
    },

    system: {
      async getAppInfo() {
        return {
          appVersion: '0.1.0-web-demo',
          dbPath: 'browser://localStorage',
          pendingSyncCount: loadSales().filter((r) => r.sale.sync_status === 'PENDING')
            .length,
          platform: 'web',
          isPackaged: true,
        };
      },
    },
  };
}
