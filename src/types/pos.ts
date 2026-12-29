/**
 * Shared TypeScript contracts used across Electron Main, Preload, and React Renderer.
 * Keep this file strictly type-only (no runtime Node or DOM imports).
 */

export const PAYMENT_METHODS = [
  'CASH',
  'CARD',
  'JAZZCASH',
  'EASYPAISA',
  'RAAST',
] as const;

export type PaymentMethod = (typeof PAYMENT_METHODS)[number];

export type SyncStatus = 'PENDING' | 'SYNCED';

export type DiscountType = 'FLAT' | 'PERCENT';

export interface Product {
  id: number;
  barcode: string;
  name: string;
  category: string;
  cost_price: number;
  sale_price: number;
  tax_rate: number; // Percentage, e.g., 18 for 18% GST, 0 for exempt
  stock_qty: number;
  is_active: boolean;
}

export interface CreateProductPayload {
  barcode: string;
  name: string;
  category: string;
  cost_price: number;
  sale_price: number;
  tax_rate: number;
  stock_qty: number;
  is_active?: boolean;
}

export interface UpdateProductPayload extends CreateProductPayload {
  id: number;
}

export interface AdjustStockPayload {
  id: number;
  delta: number; // Positive to add stock, negative to deduct
}

export interface CsvImportRowInput {
  barcode: string;
  name: string;
  category: string;
  cost_price: number;
  sale_price: number;
  tax_rate: number;
  stock_qty: number;
}

export interface BulkImportResult {
  inserted: number;
  skippedDuplicates: number;
  errors: string[];
}

export interface CartItem {
  product: Product;
  qty: number;
  discountType: DiscountType;
  discountValue: number; // Either flat PKR off the line or percentage (0-100)
}

export interface CalculatedLineItem {
  productId: number;
  barcode: string;
  name: string;
  qty: number;
  unitPrice: number;
  taxRate: number;
  grossAmount: number;
  itemDiscount: number;
  allocatedCartDiscount: number;
  totalDiscount: number;
  taxableAmount: number;
  taxAmount: number;
  lineTotal: number;
}

export interface CartTotals {
  itemCount: number;
  subtotal: number;
  itemDiscountTotal: number;
  cartDiscountTotal: number;
  discountTotal: number;
  taxTotal: number;
  grandTotal: number;
  lines: CalculatedLineItem[];
}

export interface HeldCart {
  id: string;
  label: string;
  createdAt: string;
  items: CartItem[];
  cartDiscountType: DiscountType;
  cartDiscountValue: number;
  grandTotal: number;
  itemCount: number;
}

export interface CashierSession {
  id: string;
  name: string;
  registerId: string;
}

export interface CreateSaleItemPayload {
  product_id: number;
  qty: number;
  discount_type: DiscountType;
  discount_value: number;
}

export interface CreateSalePayload {
  items: CreateSaleItemPayload[];
  cart_discount_type: DiscountType;
  cart_discount_value: number;
  payment_method: PaymentMethod;
  amount_tendered: number;
  cashier_name?: string;
}

export interface SaleRecord {
  id: number;
  invoice_number: string;
  subtotal: number;
  discount_total: number;
  tax_total: number;
  grand_total: number;
  payment_method: PaymentMethod;
  amount_tendered: number;
  change_due: number;
  fbr_invoice_number: string | null;
  sync_status: SyncStatus;
  created_at: string;
}

export interface SaleItemRecord {
  id: number;
  sale_id: number;
  product_id: number;
  qty: number;
  unit_price: number;
  discount: number;
  tax_amount: number;
  line_total: number;
  product_name?: string;
  product_barcode?: string;
  tax_rate?: number;
}

export interface CompletedSaleReceipt {
  sale: SaleRecord;
  items: Array<
    SaleItemRecord & {
      product_name: string;
      product_barcode: string;
      tax_rate: number;
    }
  >;
  store: {
    name: string;
    branch: string;
    address: string;
    phone: string;
    ntn: string;
    strn: string;
    fbrPosId: string;
  };
  cashierName: string;
}

export interface ReceiptPrintResult {
  success: boolean;
  mode: 'mock' | 'escpos-raw' | 'network';
  message: string;
  bytesWritten: number;
  textPreview: string;
  htmlPreview: string;
}

export interface PrinterStatus {
  mode: 'mock' | 'escpos-raw' | 'network';
  connected: boolean;
  deviceName: string;
  paperWidthMm: 80;
}

export interface SaleSummaryRecord extends SaleRecord {
  refunded_total: number;
  return_status: 'NONE' | 'PARTIAL' | 'FULL';
}

export interface SalesHistoryFilters {
  query?: string;
  payment_method?: PaymentMethod | 'ALL';
  date_from?: string; // YYYY-MM-DD (inclusive local date)
  date_to?: string; // YYYY-MM-DD (inclusive local date)
  limit?: number;
}

export interface ReturnItemInput {
  sale_item_id: number;
  qty: number;
}

export interface CreateReturnPayload {
  sale_id: number;
  reason: string;
  refund_method: PaymentMethod;
  items: ReturnItemInput[];
}

export interface SaleReturnItemRecord {
  id: number;
  return_id: number;
  sale_item_id: number;
  product_id: number;
  qty: number;
  refund_amount: number;
}

export interface SaleReturnRecord {
  id: number;
  return_number: string;
  sale_id: number;
  invoice_number: string;
  reason: string;
  refund_method: PaymentMethod;
  refund_total: number;
  created_at: string;
  items: SaleReturnItemRecord[];
}

export type ShiftStatus = 'OPEN' | 'CLOSED';

export interface ShiftRecord {
  id: number;
  opened_at: string;
  closed_at: string | null;
  opening_cash: number;
  closing_cash_expected: number | null;
  closing_cash_actual: number | null;
  cash_difference: number | null;
  opened_by: string;
  notes: string | null;
  status: ShiftStatus;
}

export interface PaymentMethodTotal {
  method: PaymentMethod;
  sales_total: number;
  returns_total: number;
  net_total: number;
  invoice_count: number;
}

export interface ZReportSummary {
  date: string; // YYYY-MM-DD
  invoice_count: number;
  return_count: number;
  gross_sales: number;
  discount_total: number;
  tax_total: number;
  refunds_total: number;
  net_sales: number;
  by_payment_method: PaymentMethodTotal[];
  net_cash_sales: number;
}

export interface AppInfo {
  appVersion: string;
  dbPath: string;
  pendingSyncCount: number;
  platform: string;
  isPackaged: boolean;
}

export interface PosAPI {
  products: {
    list: (query?: string) => Promise<Product[]>;
    listAll: (query?: string) => Promise<Product[]>;
    getByBarcode: (barcode: string) => Promise<Product | null>;
    create: (payload: CreateProductPayload) => Promise<Product>;
    update: (payload: UpdateProductPayload) => Promise<Product>;
    adjustStock: (payload: AdjustStockPayload) => Promise<Product>;
    setActive: (id: number, isActive: boolean) => Promise<Product>;
    bulkImport: (rows: CsvImportRowInput[]) => Promise<BulkImportResult>;
  };
  sales: {
    create: (payload: CreateSalePayload) => Promise<CompletedSaleReceipt>;
    getRecent: (limit?: number) => Promise<SaleRecord[]>;
    search: (filters?: SalesHistoryFilters) => Promise<SaleSummaryRecord[]>;
    getById: (id: number) => Promise<CompletedSaleReceipt | null>;
    getPendingSyncCount: () => Promise<number>;
    createReturn: (payload: CreateReturnPayload) => Promise<SaleReturnRecord>;
    getReturnsBySaleId: (saleId: number) => Promise<SaleReturnRecord[]>;
  };
  reports: {
    getZReport: (date?: string) => Promise<ZReportSummary>;
  };
  shifts: {
    getCurrent: () => Promise<ShiftRecord | null>;
    open: (openingCash: number, openedBy?: string) => Promise<ShiftRecord>;
    close: (closingCashActual: number, notes?: string) => Promise<ShiftRecord>;
    listRecent: (limit?: number) => Promise<ShiftRecord[]>;
  };
  printer: {
    printReceipt: (receipt: CompletedSaleReceipt) => Promise<ReceiptPrintResult>;
    kickDrawer: () => Promise<{ success: boolean; message: string }>;
    getStatus: () => Promise<PrinterStatus>;
  };
  system: {
    getAppInfo: () => Promise<AppInfo>;
  };
}

declare global {
  interface Window {
    posAPI: PosAPI;
  }
}
