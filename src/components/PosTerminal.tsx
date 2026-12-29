import React, {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import {
  AlertCircle,
  Banknote,
  Barcode,
  Boxes,
  CheckCircle2,
  CreditCard,
  Database,
  Delete,
  FileBarChart2,
  LayoutGrid,
  Minus,
  Moon,
  PackageSearch,
  PauseCircle,
  PlayCircle,
  Plus,
  Printer,
  RotateCcw,
  ShoppingBag,
  Smartphone,
  Sun,
  Tag,
  Trash2,
  UserCheck,
  X,
  Zap,
} from 'lucide-react';
import { useCartStore } from '@/store/useCartStore';
import { ReceiptPreviewModal } from '@/components/ReceiptPreviewModal';
import { InventoryManager } from '@/components/InventoryManager';
import { InventoryPasswordGate } from '@/components/InventoryPasswordGate';
import { HistoryAndReports } from '@/components/HistoryAndReports';
import { roundCurrency } from '@/utils/calculations';
import { formatPKR, formatTimeOnly } from '@/utils/format';
import brandLogo from '../../Images/logo.jpeg';
import {
  PAYMENT_METHODS,
  type CompletedSaleReceipt,
  type DiscountType,
  type PaymentMethod,
  type PrinterStatus,
  type Product,
} from '@/types/pos';

const PRESET_CASH_AMOUNTS = [500, 1000, 5000] as const;

const PAYMENT_METHOD_META: Record<
  PaymentMethod,
  { label: string; sub: string; icon: React.ReactNode }
> = {
  CASH: {
    label: 'Cash',
    sub: 'PKR Drawer',
    icon: <Banknote className="h-5 w-5" />,
  },
  CARD: {
    label: 'Card',
    sub: 'Visa / Master / PayPak',
    icon: <CreditCard className="h-5 w-5" />,
  },
  JAZZCASH: {
    label: 'JazzCash',
    sub: 'Mobile Wallet',
    icon: <Smartphone className="h-5 w-5" />,
  },
  EASYPAISA: {
    label: 'EasyPaisa',
    sub: 'Mobile Wallet',
    icon: <Smartphone className="h-5 w-5" />,
  },
  RAAST: {
    label: 'Raast',
    sub: 'Instant QR / IBFT',
    icon: <Zap className="h-5 w-5" />,
  },
};

/**
 * Brand logo badge loaded from D:\POS\Images\logo.jpeg (bundled by Vite).
 */
const BrandLogo: React.FC = () => (
  <div className="relative h-9 w-9 shrink-0 overflow-hidden rounded-xl border border-cyan-500/40 bg-[#0b1220] shadow-lg shadow-cyan-500/20 sm:h-12 sm:w-12">
    <img
      src={brandLogo}
      alt="VELO logo"
      className="h-full w-full object-cover"
      draggable={false}
    />
  </div>
);

export const PosTerminal: React.FC = () => {
  const {
    items,
    cartDiscountType,
    cartDiscountValue,
    heldCarts,
    activeCashier,
    lastScan,
    addProduct,
    incrementQty,
    decrementQty,
    setItemQty,
    setItemDiscount,
    removeItem,
    setCartDiscount,
    clearCart,
    syncProductStock,
    holdCurrentCart,
    recallHeldCart,
    deleteHeldCart,
    setLastScan,
    getTotals,
  } = useCartStore();

  const totals = getTotals();

  // Local UI state
  const [activeView, setActiveView] = useState<'billing' | 'history' | 'inventory'>('billing');
  const [isInventoryUnlocked, setIsInventoryUnlocked] = useState(false);
  const [theme, setTheme] = useState<'dark' | 'light'>(() => {
    try {
      const saved = window.localStorage.getItem('pos-theme');
      return saved === 'light' ? 'light' : 'dark';
    } catch {
      return 'dark';
    }
  });
  const [catalog, setCatalog] = useState<Product[]>([]);
  const [searchInput, setSearchInput] = useState('');
  const [selectedCategory, setSelectedCategory] = useState<string>('ALL');
  const [pendingSyncCount, setPendingSyncCount] = useState(0);
  const [isWebDemo, setIsWebDemo] = useState(false);
  const [printerStatus, setPrinterStatus] = useState<PrinterStatus | null>(null);
  const [clock, setClock] = useState(() =>
    new Date().toLocaleTimeString('en-PK', {
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
      hour12: true,
    })
  );

  // Modals & responsive navigation
  const [mobileTab, setMobileTab] = useState<'products' | 'cart'>('products');
  const [isCheckoutOpen, setIsCheckoutOpen] = useState(false);
  const [isHeldModalOpen, setIsHeldModalOpen] = useState(false);
  const [completedReceipt, setCompletedReceipt] =
    useState<CompletedSaleReceipt | null>(null);
  const [editingDiscountProductId, setEditingDiscountProductId] = useState<
    number | null
  >(null);

  // Checkout state
  const [paymentMethod, setPaymentMethod] = useState<PaymentMethod>('CASH');
  const [tenderedInput, setTenderedInput] = useState('');
  const [checkoutError, setCheckoutError] = useState<string | null>(null);
  const [isSubmittingSale, setIsSubmittingSale] = useState(false);

  const barcodeInputRef = useRef<HTMLInputElement>(null);

  const focusBarcodeInput = useCallback(() => {
    requestAnimationFrame(() => {
      barcodeInputRef.current?.focus();
      barcodeInputRef.current?.select();
    });
  }, []);

  const refreshSystemData = useCallback(async () => {
    try {
      const [productsList, syncCount, status, appInfo] = await Promise.all([
        window.posAPI.products.list(),
        window.posAPI.sales.getPendingSyncCount(),
        window.posAPI.printer.getStatus(),
        window.posAPI.system.getAppInfo(),
      ]);
      setCatalog(productsList);
      syncProductStock(productsList);
      setPendingSyncCount(syncCount);
      setPrinterStatus(status);
      setIsWebDemo(appInfo.platform === 'web');
    } catch (err) {
      setLastScan({
        code: 'DB',
        status: 'not_found',
        message:
          err instanceof Error
            ? err.message
            : 'Failed to load catalog from local SQLite database.',
        at: Date.now(),
      });
    }
  }, [setLastScan, syncProductStock]);

  useEffect(() => {
    void refreshSystemData();
    focusBarcodeInput();
  }, [refreshSystemData, focusBarcodeInput]);

  // Sync Light/Dark class on <html> and persist user choice
  useEffect(() => {
    document.documentElement.classList.toggle('dark', theme === 'dark');
    try {
      window.localStorage.setItem('pos-theme', theme);
    } catch {
      // Ignore storage failures in restricted contexts
    }
  }, [theme]);

  // Live register clock
  useEffect(() => {
    const id = window.setInterval(() => {
      setClock(
        new Date().toLocaleTimeString('en-PK', {
          hour: '2-digit',
          minute: '2-digit',
          second: '2-digit',
          hour12: true,
        })
      );
    }, 1000);
    return () => window.clearInterval(id);
  }, []);

  // Auto-dismiss transient scan feedback toast after 3.5s
  useEffect(() => {
    if (!lastScan) return;
    const id = window.setTimeout(() => setLastScan(null), 3500);
    return () => window.clearTimeout(id);
  }, [lastScan, setLastScan]);

  const categories = useMemo(() => {
    const unique = Array.from(new Set(catalog.map((p) => p.category))).sort();
    return ['ALL', ...unique];
  }, [catalog]);

  const filteredProducts = useMemo(() => {
    const q = searchInput.trim().toLowerCase();
    return catalog.filter((product) => {
      if (selectedCategory !== 'ALL' && product.category !== selectedCategory) {
        return false;
      }
      if (!q) return true;
      return (
        product.name.toLowerCase().includes(q) ||
        product.barcode.toLowerCase().includes(q) ||
        product.category.toLowerCase().includes(q)
      );
    });
  }, [catalog, searchInput, selectedCategory]);

  const handleAddProduct = useCallback(
    (product: Product) => {
      const result = addProduct(product, 1);
      if (result.added) {
        setLastScan({
          code: product.barcode,
          status: 'added',
          message: `Added ${product.name} (${formatPKR(product.sale_price, false)})`,
          at: Date.now(),
        });
      } else {
        setLastScan({
          code: product.barcode,
          status: 'out_of_stock',
          message: `Max available stock reached for ${product.name} (${product.stock_qty} left)`,
          at: Date.now(),
        });
      }
    },
    [addProduct, setLastScan]
  );

  // Handles USB HID barcode scanner Enter burst OR manual search Enter
  const handleBarcodeSubmit = async (
    e: React.FormEvent<HTMLFormElement>
  ): Promise<void> => {
    e.preventDefault();
    const raw = searchInput.trim();
    if (!raw) return;

    try {
      const exactProduct = await window.posAPI.products.getByBarcode(raw);
      if (exactProduct) {
        handleAddProduct(exactProduct);
        setSearchInput('');
        focusBarcodeInput();
        return;
      }

      // If not an exact barcode, auto-add when search narrows to a single match
      const firstMatch = filteredProducts[0];
      if (filteredProducts.length === 1 && firstMatch) {
        handleAddProduct(firstMatch);
        setSearchInput('');
        focusBarcodeInput();
        return;
      }

      setLastScan({
        code: raw,
        status: 'not_found',
        message: `No product found for barcode "${raw}"`,
        at: Date.now(),
      });
      focusBarcodeInput();
    } catch (err) {
      setLastScan({
        code: raw,
        status: 'not_found',
        message:
          err instanceof Error ? err.message : 'Error looking up barcode.',
        at: Date.now(),
      });
    }
  };

  const openCheckoutModal = useCallback(() => {
    if (items.length === 0) {
      setLastScan({
        code: 'CART',
        status: 'info',
        message: 'Scan or select at least one item before checkout.',
        at: Date.now(),
      });
      focusBarcodeInput();
      return;
    }
    setPaymentMethod('CASH');
    setTenderedInput(totals.grandTotal.toFixed(2));
    setCheckoutError(null);
    setIsCheckoutOpen(true);
  }, [focusBarcodeInput, items.length, setLastScan, totals.grandTotal]);

  const handleHoldBill = useCallback(() => {
    if (items.length === 0) {
      if (heldCarts.length > 0) {
        setIsHeldModalOpen(true);
      } else {
        setLastScan({
          code: 'HOLD',
          status: 'info',
          message: 'Cart is empty — nothing to hold.',
          at: Date.now(),
        });
      }
      return;
    }
    const held = holdCurrentCart();
    if (held) {
      setLastScan({
        code: held.id,
        status: 'info',
        message: `Parked ${held.label} (${held.itemCount} items — ${formatPKR(held.grandTotal, false)})`,
        at: Date.now(),
      });
      focusBarcodeInput();
    }
  }, [focusBarcodeInput, heldCarts.length, holdCurrentCart, items.length, setLastScan]);

  // Global POS keyboard shortcuts: F2, F4, F8, Esc (active in Billing view)
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (activeView !== 'billing') return;

      if (event.key === 'F2') {
        event.preventDefault();
        if (!isCheckoutOpen && !completedReceipt) {
          focusBarcodeInput();
        }
        return;
      }

      if (event.key === 'F4') {
        event.preventDefault();
        if (!isCheckoutOpen && !completedReceipt) {
          handleHoldBill();
        }
        return;
      }

      if (event.key === 'F8') {
        event.preventDefault();
        if (!completedReceipt && !isHeldModalOpen) {
          openCheckoutModal();
        }
        return;
      }

      if (event.key === 'Escape') {
        if (completedReceipt) {
          event.preventDefault();
          setCompletedReceipt(null);
          focusBarcodeInput();
          return;
        }
        if (isCheckoutOpen) {
          event.preventDefault();
          setIsCheckoutOpen(false);
          focusBarcodeInput();
          return;
        }
        if (isHeldModalOpen) {
          event.preventDefault();
          setIsHeldModalOpen(false);
          focusBarcodeInput();
          return;
        }
        if (editingDiscountProductId !== null) {
          event.preventDefault();
          setEditingDiscountProductId(null);
          return;
        }
        if (searchInput) {
          event.preventDefault();
          setSearchInput('');
          focusBarcodeInput();
        }
      }
    };

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [
    activeView,
    completedReceipt,
    editingDiscountProductId,
    focusBarcodeInput,
    handleHoldBill,
    isCheckoutOpen,
    isHeldModalOpen,
    openCheckoutModal,
    searchInput,
  ]);

  // Checkout numeric calculations
  const parsedTendered = useMemo(() => {
    const num = Number.parseFloat(tenderedInput);
    return Number.isFinite(num) ? roundCurrency(num) : 0;
  }, [tenderedInput]);

  const effectiveTendered =
    paymentMethod === 'CASH' ? parsedTendered : totals.grandTotal;
  const changeDue =
    paymentMethod === 'CASH'
      ? roundCurrency(effectiveTendered - totals.grandTotal)
      : 0;
  const canConfirmSale =
    items.length > 0 &&
    !isSubmittingSale &&
    (paymentMethod !== 'CASH' || parsedTendered >= totals.grandTotal);

  const handleNumpadKey = (key: string) => {
    setCheckoutError(null);
    if (key === 'C') {
      setTenderedInput('');
      return;
    }
    if (key === 'BACK') {
      setTenderedInput((prev) => prev.slice(0, -1));
      return;
    }
    if (key === '.') {
      setTenderedInput((prev) => (prev.includes('.') ? prev : `${prev || '0'}.`));
      return;
    }
    setTenderedInput((prev) => {
      const next = prev === '0' ? key : `${prev}${key}`;
      // Limit to 2 decimal places
      const parts = next.split('.');
      if (parts[1] && parts[1].length > 2) return prev;
      return next;
    });
  };

  const handleCompleteSale = async (): Promise<void> => {
    if (!canConfirmSale) return;
    setIsSubmittingSale(true);
    setCheckoutError(null);

    try {
      const receipt = await window.posAPI.sales.create({
        items: items.map((item) => ({
          product_id: item.product.id,
          qty: item.qty,
          discount_type: item.discountType,
          discount_value: item.discountValue,
        })),
        cart_discount_type: cartDiscountType,
        cart_discount_value: cartDiscountValue,
        payment_method: paymentMethod,
        amount_tendered: effectiveTendered,
        cashier_name: activeCashier.name,
      });

      // Reset cart, refresh stock/pending sync, and display receipt modal
      clearCart();
      setIsCheckoutOpen(false);
      setCompletedReceipt(receipt);
      void refreshSystemData();
    } catch (err) {
      setCheckoutError(
        err instanceof Error
          ? err.message
          : 'Failed to save sale transaction in SQLite.'
      );
    } finally {
      setIsSubmittingSale(false);
    }
  };

  const checkoutActionDock = (
    <div className="border-t border-pos-border bg-pos-panel p-3 sm:p-4">
      <div className="mb-2.5 rounded-xl border border-emerald-500/35 bg-pos-surface px-3.5 py-2.5 shadow-inner sm:mb-3 sm:px-4 sm:py-3">
        <div className="flex items-baseline justify-between gap-2">
          <span className="text-[11px] font-bold uppercase tracking-wider text-pos-muted sm:text-xs">
            Grand Total (PKR)
          </span>
          <span className="font-mono text-2xl font-black tracking-tight text-emerald-600 dark:text-emerald-400 sm:text-3xl">
            {formatPKR(totals.grandTotal)}
          </span>
        </div>
      </div>

      <div className="mb-2 grid grid-cols-3 gap-2 sm:mb-2.5">
        <button
          type="button"
          onClick={handleHoldBill}
          className="flex items-center justify-center gap-1 rounded-xl border border-amber-500/40 bg-amber-500/15 px-2 py-2.5 text-xs font-bold text-amber-700 transition hover:bg-amber-500/25 dark:text-amber-300 sm:gap-1.5 sm:px-3"
        >
          <PauseCircle className="h-4 w-4 shrink-0" />
          <span>Hold<span className="hidden xl:inline"> (F4)</span></span>
        </button>

        <button
          type="button"
          onClick={() => setIsHeldModalOpen(true)}
          className="relative flex items-center justify-center gap-1 rounded-xl border border-pos-border bg-pos-surface px-2 py-2.5 text-xs font-bold text-pos-text transition hover:bg-pos-hover sm:gap-1.5 sm:px-3"
        >
          <PlayCircle className="h-4 w-4 shrink-0 text-sky-500 dark:text-sky-400" />
          <span>Held ({heldCarts.length})</span>
        </button>

        <button
          type="button"
          onClick={() => {
            clearCart();
            focusBarcodeInput();
          }}
          disabled={items.length === 0}
          className="flex items-center justify-center gap-1 rounded-xl border border-pos-border bg-pos-surface px-2 py-2.5 text-xs font-bold text-red-600 transition hover:border-red-500/40 hover:bg-red-500/15 disabled:opacity-40 dark:text-red-300 sm:gap-1.5 sm:px-3"
        >
          <RotateCcw className="h-4 w-4 shrink-0" />
          <span>Clear</span>
        </button>
      </div>

      <button
        type="button"
        onClick={openCheckoutModal}
        disabled={items.length === 0}
        className="flex w-full items-center justify-center gap-2 rounded-xl bg-emerald-500 py-3.5 text-sm font-black uppercase tracking-wide text-slate-950 shadow-lg shadow-emerald-500/20 transition hover:bg-emerald-400 disabled:cursor-not-allowed disabled:opacity-40 sm:py-4 sm:text-base"
      >
        <Banknote className="h-5 w-5" />
        <span>Checkout & Pay<span className="hidden sm:inline"> (F8)</span></span>
      </button>
    </div>
  );

  return (
    <div className="flex h-full flex-col bg-pos-bg text-pos-text">
      {/* ── Top Status & Register Header ──────────────────────────────────── */}
      <header className="flex items-center justify-between gap-2 border-b border-pos-border bg-pos-surface px-3 py-2 shadow-sm sm:gap-4 sm:px-4 sm:py-2.5">
        <div className="flex min-w-0 items-center gap-2.5 sm:gap-3">
          <BrandLogo />
          <div className="min-w-0">
            <h1 className="flex items-center gap-1.5 truncate text-sm font-black tracking-wide text-pos-text sm:text-base">
              <span>VELO</span>
              <span className="rounded bg-emerald-500/15 px-1.5 py-0.5 text-[10px] font-bold text-emerald-700 dark:text-emerald-400">
                {activeCashier.registerId}
              </span>
            </h1>
            <div className="flex items-center gap-2 text-[10px] text-pos-muted sm:gap-3 sm:text-[11px]">
              <span className="flex items-center gap-1 truncate">
                <UserCheck className="h-3 w-3 shrink-0 text-emerald-600 dark:text-emerald-400 sm:h-3.5 sm:w-3.5" />
                <span className="truncate">{activeCashier.name}</span>
              </span>
              <span className="hidden font-mono text-pos-secondary sm:inline">{clock}</span>
            </div>
          </div>
        </div>

        {/* Integrated Module Switcher (Billing | History | Inventory) */}
        <nav
          aria-label="Primary POS modules"
          className="flex shrink-0 items-center gap-1 rounded-xl border border-pos-border bg-pos-panel p-1"
        >
          <button
            type="button"
            onClick={() => {
              setActiveView('billing');
              setIsInventoryUnlocked(false);
              void refreshSystemData();
            }}
            className={`inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-xs font-bold transition sm:px-3.5 ${
              activeView === 'billing'
                ? 'bg-emerald-500 text-slate-950 shadow-sm'
                : 'text-pos-secondary hover:bg-pos-hover hover:text-pos-text'
            }`}
          >
            <ShoppingBag className="h-3.5 w-3.5 shrink-0" />
            <span className="hidden sm:inline">Billing</span>
          </button>
          <button
            type="button"
            onClick={() => {
              setActiveView('history');
              setIsInventoryUnlocked(false);
            }}
            className={`inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-xs font-bold transition sm:px-3.5 ${
              activeView === 'history'
                ? 'bg-emerald-500 text-slate-950 shadow-sm'
                : 'text-pos-secondary hover:bg-pos-hover hover:text-pos-text'
            }`}
          >
            <FileBarChart2 className="h-3.5 w-3.5 shrink-0" />
            <span className="hidden sm:inline">History</span>
          </button>
          <button
            type="button"
            onClick={() => setActiveView('inventory')}
            className={`inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-xs font-bold transition sm:px-3.5 ${
              activeView === 'inventory'
                ? 'bg-emerald-500 text-slate-950 shadow-sm'
                : 'text-pos-secondary hover:bg-pos-hover hover:text-pos-text'
            }`}
          >
            <Boxes className="h-3.5 w-3.5 shrink-0" />
            <span className="hidden sm:inline">Inventory</span>
          </button>
        </nav>

        {/* Hardware, Sync & Theme Controls */}
        <div className="flex shrink-0 items-center gap-1.5 text-xs sm:gap-2">
          <div className="flex items-center gap-1 rounded-lg border border-emerald-500/30 bg-emerald-500/10 px-2 py-1.5 text-emerald-700 dark:text-emerald-300 sm:gap-1.5 sm:px-2.5">
            <Database className="h-3.5 w-3.5 shrink-0" />
            <span className="hidden font-semibold md:inline">
              {isWebDemo ? 'Web Demo (Browser Storage)' : 'SQLite Offline-Ready'}
            </span>
            <span className="text-[11px] font-semibold md:hidden">
              {isWebDemo ? 'Demo' : 'SQLite'}
            </span>
            {pendingSyncCount > 0 && (
              <span className="ml-0.5 rounded bg-amber-500/20 px-1.5 py-0.5 text-[10px] font-bold text-amber-700 dark:text-amber-300">
                {pendingSyncCount}
                <span className="hidden md:inline"> Pending Sync</span>
              </span>
            )}
          </div>
          <div
            className="hidden items-center gap-1.5 rounded-lg border border-pos-border bg-pos-panel px-2.5 py-1.5 text-pos-secondary lg:flex"
            title={printerStatus?.deviceName ?? 'Thermal Printer'}
          >
            <Printer className="h-3.5 w-3.5 text-amber-500 dark:text-amber-400" />
            <span className="font-medium">
              {printerStatus?.mode === 'mock'
                ? '80mm Mock Preview'
                : 'Printer Online'}
            </span>
          </div>
          <button
            type="button"
            onClick={() => setTheme((prev) => (prev === 'dark' ? 'light' : 'dark'))}
            className="flex items-center gap-1.5 rounded-lg border border-pos-border bg-pos-panel px-2.5 py-1.5 font-semibold text-pos-text transition hover:bg-pos-hover"
            title={theme === 'dark' ? 'Switch to Light Mode' : 'Switch to Dark Mode'}
            aria-label={theme === 'dark' ? 'Switch to Light Mode' : 'Switch to Dark Mode'}
          >
            {theme === 'dark' ? (
              <>
                <Sun className="h-3.5 w-3.5 text-amber-400" />
                <span className="hidden sm:inline">Light</span>
              </>
            ) : (
              <>
                <Moon className="h-3.5 w-3.5 text-indigo-600" />
                <span className="hidden sm:inline">Dark</span>
              </>
            )}
          </button>
        </div>
      </header>

      {/* ── Main View Area: History / Inventory (Protected) / Billing ────── */}
      {activeView === 'history' ? (
        <HistoryAndReports
          cashierName={activeCashier.name}
          onInventoryRestored={() => {
            void refreshSystemData();
          }}
        />
      ) : activeView === 'inventory' ? (
        isInventoryUnlocked ? (
          <InventoryManager
            onCatalogChanged={() => {
              void refreshSystemData();
            }}
            onLock={() => setIsInventoryUnlocked(false)}
          />
        ) : (
          <InventoryPasswordGate
            onUnlocked={() => setIsInventoryUnlocked(true)}
            onCancel={() => {
              setActiveView('billing');
              setIsInventoryUnlocked(false);
            }}
          />
        )
      ) : (
        <>
      {/* ── Mobile & Portrait Tablet Tab Switcher (< 1024px) ─────────────── */}
      <nav
        aria-label="POS workspace tabs"
        className="grid shrink-0 grid-cols-2 gap-1 border-b border-pos-border bg-pos-panel p-1.5 lg:hidden"
      >
        <button
          type="button"
          onClick={() => setMobileTab('products')}
          className={`flex items-center justify-center gap-2 rounded-lg py-2 text-xs font-bold transition ${
            mobileTab === 'products'
              ? 'bg-emerald-500 text-slate-950 shadow-sm'
              : 'text-pos-secondary hover:bg-pos-hover'
          }`}
        >
          <LayoutGrid className="h-4 w-4" />
          <span>Products ({filteredProducts.length})</span>
        </button>
        <button
          type="button"
          onClick={() => setMobileTab('cart')}
          className={`flex items-center justify-center gap-2 rounded-lg py-2 text-xs font-bold transition ${
            mobileTab === 'cart'
              ? 'bg-emerald-500 text-slate-950 shadow-sm'
              : 'text-pos-secondary hover:bg-pos-hover'
          }`}
        >
          <ShoppingBag className="h-4 w-4" />
          <span>
            Cart ({totals.itemCount})
            {totals.grandTotal > 0 ? ` • ${formatPKR(totals.grandTotal, false)}` : ''}
          </span>
        </button>
      </nav>

      {/* ── Main Split Workspace (stacked on <lg, split side-by-side on lg+) ── */}
      <div className="flex min-h-0 flex-1 flex-col overflow-hidden lg:flex-row">
        {/* LEFT COLUMN: Barcode Scanner + Active Cart */}
        <section
          className={`flex min-w-0 flex-col lg:min-w-[440px] lg:flex-1 lg:border-r lg:border-pos-border ${
            mobileTab === 'cart' ? 'min-h-0 flex-1' : 'shrink-0'
          }`}
        >
          {/* Auto-focused Barcode / Search Bar (always visible on mobile & desktop) */}
          <form
            onSubmit={(e) => void handleBarcodeSubmit(e)}
            className="relative border-b border-pos-border bg-pos-panel p-2.5 sm:p-3"
          >
            <div className="relative flex items-center">
              <Barcode className="pointer-events-none absolute left-3 h-4 w-4 text-emerald-600 dark:text-emerald-400 sm:left-3.5 sm:h-5 sm:w-5" />
              <input
                ref={barcodeInputRef}
                type="text"
                value={searchInput}
                onChange={(e) => setSearchInput(e.target.value)}
                placeholder="Scan barcode or search products..."
                autoComplete="off"
                spellCheck={false}
                className="w-full rounded-xl border-2 border-pos-border bg-pos-surface py-2.5 pl-9 pr-24 text-sm font-semibold text-pos-text placeholder-pos-muted outline-none transition focus:border-emerald-500 focus:ring-2 focus:ring-emerald-500/20 sm:py-3 sm:pl-11 sm:pr-28"
              />
              {searchInput && (
                <button
                  type="button"
                  onClick={() => {
                    setSearchInput('');
                    focusBarcodeInput();
                  }}
                  className="absolute right-20 rounded-lg p-1 text-pos-muted hover:bg-pos-hover hover:text-pos-text sm:right-24"
                  aria-label="Clear search"
                >
                  <X className="h-4 w-4" />
                </button>
              )}
              <button
                type="submit"
                className="absolute right-1.5 rounded-lg bg-emerald-500 px-2.5 py-1.5 text-xs font-bold text-slate-950 transition hover:bg-emerald-400 sm:right-2 sm:px-3"
              >
                ADD ↵
              </button>
            </div>

            {/* Live Scan Feedback Banner */}
            {lastScan && (
              <div
                className={`mt-2 flex items-center gap-2 rounded-lg px-3 py-1.5 text-xs font-semibold ${
                  lastScan.status === 'added'
                    ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300'
                    : lastScan.status === 'out_of_stock'
                      ? 'bg-amber-500/15 text-amber-700 dark:text-amber-300'
                      : lastScan.status === 'info'
                        ? 'bg-sky-500/15 text-sky-700 dark:text-sky-300'
                        : 'bg-red-500/15 text-red-700 dark:text-red-300'
                }`}
              >
                {lastScan.status === 'added' ? (
                  <CheckCircle2 className="h-4 w-4 shrink-0" />
                ) : (
                  <AlertCircle className="h-4 w-4 shrink-0" />
                )}
                <span className="truncate">{lastScan.message}</span>
              </div>
            )}
          </form>

          {/* Cart Body (hidden on mobile Products tab; always shown on lg+) */}
          <div
            className={`${
              mobileTab === 'cart' ? 'flex' : 'hidden'
            } min-h-0 flex-1 flex-col lg:flex`}
          >
          {/* Active Cart Items (Mobile Cards + Tablet/Desktop Table) */}
          <div className="flex-1 overflow-y-auto bg-pos-bg">
            {items.length === 0 ? (
              <div className="flex h-full flex-col items-center justify-center gap-3 p-6 text-center sm:p-8">
                <div className="flex h-14 w-14 items-center justify-center rounded-2xl border border-pos-border bg-pos-surface text-pos-muted shadow-sm sm:h-16 sm:w-16">
                  <PackageSearch className="h-7 w-7 sm:h-8 sm:w-8" />
                </div>
                <div>
                  <h2 className="text-base font-bold text-pos-secondary">
                    Ready for Next Customer
                  </h2>
                  <p className="mt-1 max-w-sm text-xs text-pos-muted">
                    Scan any barcode or tap products to add them to the cart.
                  </p>
                  <button
                    type="button"
                    onClick={() => setMobileTab('products')}
                    className="mt-4 inline-flex items-center gap-2 rounded-xl bg-emerald-500 px-4 py-2.5 text-xs font-bold text-slate-950 lg:hidden"
                  >
                    <LayoutGrid className="h-4 w-4" />
                    Browse Products
                  </button>
                </div>
              </div>
            ) : (
              <>
                {/* Phone Layout: Touch-Friendly Stacked Cart Cards (< 640px) */}
                <div className="divide-y divide-pos-border/60 sm:hidden">
                  {items.map((cartItem, idx) => {
                    const line = totals.lines[idx];
                    if (!line) return null;
                    const isEditingDisc =
                      editingDiscountProductId === cartItem.product.id;

                    return (
                      <div key={cartItem.product.id} className="bg-pos-surface p-3">
                        <div className="flex items-start justify-between gap-2">
                          <div className="min-w-0">
                            <div className="text-sm font-bold leading-snug text-pos-text">
                              {cartItem.product.name}
                            </div>
                            <div className="mt-0.5 flex flex-wrap items-center gap-1.5 text-[10px] text-pos-muted">
                              <span className="font-mono">{cartItem.product.barcode}</span>
                              <span>• {formatPKR(line.unitPrice, false)}</span>
                              <span
                                className={`rounded px-1 py-0.5 font-semibold ${
                                  cartItem.product.tax_rate > 0
                                    ? 'bg-sky-500/15 text-sky-700 dark:text-sky-300'
                                    : 'bg-pos-chip text-pos-muted'
                                }`}
                              >
                                {cartItem.product.tax_rate > 0
                                  ? `GST ${cartItem.product.tax_rate}%`
                                  : 'EXEMPT'}
                              </span>
                            </div>
                          </div>
                          <button
                            type="button"
                            onClick={() => removeItem(cartItem.product.id)}
                            className="shrink-0 rounded-lg p-1.5 text-pos-muted hover:bg-red-500/15 hover:text-red-500"
                            aria-label={`Remove ${cartItem.product.name}`}
                          >
                            <Trash2 className="h-4 w-4" />
                          </button>
                        </div>

                        <div className="mt-2.5 flex items-center justify-between gap-2">
                          <div className="flex items-center overflow-hidden rounded-lg border border-pos-border bg-pos-panel">
                            <button
                              type="button"
                              onClick={() => decrementQty(cartItem.product.id)}
                              className="flex h-9 w-9 items-center justify-center text-pos-secondary active:bg-pos-hover"
                              aria-label="Decrease quantity"
                            >
                              <Minus className="h-4 w-4" />
                            </button>
                            <span className="w-9 text-center font-mono text-sm font-bold text-pos-text">
                              {cartItem.qty}
                            </span>
                            <button
                              type="button"
                              onClick={() => {
                                const res = incrementQty(cartItem.product.id);
                                if (!res.added && res.reason === 'out_of_stock') {
                                  setLastScan({
                                    code: cartItem.product.barcode,
                                    status: 'out_of_stock',
                                    message: `Only ${cartItem.product.stock_qty} unit(s) available in stock.`,
                                    at: Date.now(),
                                  });
                                }
                              }}
                              className="flex h-9 w-9 items-center justify-center text-pos-secondary active:bg-pos-hover"
                              aria-label="Increase quantity"
                            >
                              <Plus className="h-4 w-4" />
                            </button>
                          </div>

                          <button
                            type="button"
                            onClick={() =>
                              setEditingDiscountProductId(
                                isEditingDisc ? null : cartItem.product.id
                              )
                            }
                            className={`inline-flex items-center gap-1 rounded-lg px-2.5 py-1.5 font-mono text-xs font-semibold ${
                              line.itemDiscount > 0
                                ? 'bg-amber-500/20 text-amber-700 dark:text-amber-300'
                                : 'bg-pos-panel text-pos-muted'
                            }`}
                          >
                            <Tag className="h-3.5 w-3.5" />
                            {line.itemDiscount > 0
                              ? `-${line.itemDiscount.toFixed(0)}`
                              : 'Disc'}
                          </button>

                          <div className="text-right">
                            <div className="font-mono text-sm font-extrabold text-pos-text">
                              {formatPKR(line.lineTotal)}
                            </div>
                            {line.taxAmount > 0 && (
                              <div className="font-mono text-[10px] text-pos-muted">
                                Tax {line.taxAmount.toFixed(2)}
                              </div>
                            )}
                          </div>
                        </div>

                        {isEditingDisc && (
                          <div className="mt-2.5 flex items-center gap-2 rounded-lg bg-pos-panel p-2 text-xs">
                            <div className="inline-flex overflow-hidden rounded-lg border border-pos-border bg-pos-surface">
                              {(['FLAT', 'PERCENT'] as DiscountType[]).map((t) => (
                                <button
                                  key={t}
                                  type="button"
                                  onClick={() =>
                                    setItemDiscount(
                                      cartItem.product.id,
                                      t,
                                      cartItem.discountValue
                                    )
                                  }
                                  className={`px-2.5 py-1 font-bold ${
                                    cartItem.discountType === t
                                      ? 'bg-amber-500 text-slate-950'
                                      : 'text-pos-muted'
                                  }`}
                                >
                                  {t === 'FLAT' ? 'Rs.' : '%'}
                                </button>
                              ))}
                            </div>
                            <input
                              type="number"
                              min={0}
                              max={
                                cartItem.discountType === 'PERCENT'
                                  ? 100
                                  : line.grossAmount
                              }
                              step="any"
                              value={cartItem.discountValue || ''}
                              onChange={(e) =>
                                setItemDiscount(
                                  cartItem.product.id,
                                  cartItem.discountType,
                                  Number.parseFloat(e.target.value) || 0
                                )
                              }
                              placeholder="0"
                              className="min-w-0 flex-1 rounded-lg border border-pos-border bg-pos-surface px-2.5 py-1 text-right font-mono font-bold text-pos-text outline-none focus:border-amber-400"
                            />
                            <button
                              type="button"
                              onClick={() => setEditingDiscountProductId(null)}
                              className="rounded-lg bg-emerald-500 px-3 py-1 font-bold text-slate-950"
                            >
                              Done
                            </button>
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>

                {/* Tablet & Desktop Layout: Dense Cart Table (>= 640px) */}
                <table className="hidden w-full border-collapse text-left sm:table">
                <thead className="sticky top-0 z-10 border-b border-pos-border bg-pos-surface text-[11px] font-bold uppercase tracking-wider text-pos-muted">
                  <tr>
                    <th className="px-4 py-2.5">Item</th>
                    <th className="px-2 py-2.5 text-center">Qty</th>
                    <th className="px-2 py-2.5 text-right">Price</th>
                    <th className="px-2 py-2.5 text-right">Disc.</th>
                    <th className="px-2 py-2.5 text-right">Tax</th>
                    <th className="px-4 py-2.5 text-right">Total</th>
                    <th className="w-10 px-2 py-2.5" />
                  </tr>
                </thead>
                <tbody className="divide-y divide-pos-border/60 text-sm">
                  {items.map((cartItem, idx) => {
                    const line = totals.lines[idx];
                    if (!line) return null;
                    const isEditingDisc =
                      editingDiscountProductId === cartItem.product.id;

                    return (
                      <React.Fragment key={cartItem.product.id}>
                        <tr className="transition hover:bg-pos-surface/80">
                          <td className="px-4 py-3">
                            <div className="font-semibold text-pos-text">
                              {cartItem.product.name}
                            </div>
                            <div className="mt-0.5 flex items-center gap-2 text-[11px] text-pos-muted">
                              <span className="font-mono">
                                {cartItem.product.barcode}
                              </span>
                              <span className="rounded bg-pos-chip px-1.5 py-0.5 text-[10px] text-pos-secondary">
                                Stock: {cartItem.product.stock_qty}
                              </span>
                              <span
                                className={`rounded px-1.5 py-0.5 text-[10px] font-semibold ${
                                  cartItem.product.tax_rate > 0
                                    ? 'bg-sky-500/15 text-sky-700 dark:text-sky-300'
                                    : 'bg-pos-chip text-pos-muted'
                                }`}
                              >
                                {cartItem.product.tax_rate > 0
                                  ? `GST ${cartItem.product.tax_rate}%`
                                  : 'EXEMPT'}
                              </span>
                            </div>
                          </td>

                          {/* Qty Steppers */}
                          <td className="px-2 py-3">
                            <div className="mx-auto flex w-fit items-center overflow-hidden rounded-lg border border-pos-border bg-pos-panel">
                              <button
                                type="button"
                                onClick={() => decrementQty(cartItem.product.id)}
                                className="flex h-8 w-8 items-center justify-center text-pos-secondary hover:bg-pos-hover hover:text-pos-text"
                                aria-label="Decrease quantity"
                              >
                                <Minus className="h-3.5 w-3.5" />
                              </button>
                              <input
                                type="number"
                                min={1}
                                max={cartItem.product.stock_qty}
                                value={cartItem.qty}
                                onChange={(e) =>
                                  setItemQty(
                                    cartItem.product.id,
                                    Number.parseInt(e.target.value, 10)
                                  )
                                }
                                className="h-8 w-10 bg-transparent text-center font-mono text-sm font-bold text-pos-text outline-none"
                              />
                              <button
                                type="button"
                                onClick={() => {
                                  const res = incrementQty(cartItem.product.id);
                                  if (!res.added && res.reason === 'out_of_stock') {
                                    setLastScan({
                                      code: cartItem.product.barcode,
                                      status: 'out_of_stock',
                                      message: `Only ${cartItem.product.stock_qty} unit(s) available in stock.`,
                                      at: Date.now(),
                                    });
                                  }
                                }}
                                className="flex h-8 w-8 items-center justify-center text-pos-secondary hover:bg-pos-hover hover:text-pos-text"
                                aria-label="Increase quantity"
                              >
                                <Plus className="h-3.5 w-3.5" />
                              </button>
                            </div>
                          </td>

                          <td className="px-2 py-3 text-right font-mono text-xs text-pos-secondary">
                            {line.unitPrice.toFixed(2)}
                          </td>

                          {/* Item-Level Discount Trigger */}
                          <td className="px-2 py-3 text-right">
                            <button
                              type="button"
                              onClick={() =>
                                setEditingDiscountProductId(
                                  isEditingDisc ? null : cartItem.product.id
                                )
                              }
                              className={`inline-flex items-center gap-1 rounded-md px-2 py-1 font-mono text-xs font-semibold transition ${
                                line.itemDiscount > 0
                                  ? 'bg-amber-500/20 text-amber-700 hover:bg-amber-500/30 dark:text-amber-300'
                                  : 'bg-pos-panel text-pos-muted hover:bg-pos-hover hover:text-pos-text'
                              }`}
                              title="Edit item-level discount"
                            >
                              <Tag className="h-3 w-3" />
                              {line.itemDiscount > 0
                                ? `-${line.itemDiscount.toFixed(0)}`
                                : '0'}
                            </button>
                          </td>

                          <td className="px-2 py-3 text-right font-mono text-xs text-pos-muted">
                            {line.taxAmount.toFixed(2)}
                          </td>

                          <td className="px-4 py-3 text-right font-mono text-sm font-bold text-pos-text">
                            {line.lineTotal.toFixed(2)}
                          </td>

                          <td className="px-2 py-3 text-right">
                            <button
                              type="button"
                              onClick={() => removeItem(cartItem.product.id)}
                              className="rounded-lg p-1.5 text-pos-muted transition hover:bg-red-500/15 hover:text-red-500 dark:hover:text-red-400"
                              aria-label={`Remove ${cartItem.product.name}`}
                            >
                              <Trash2 className="h-4 w-4" />
                            </button>
                          </td>
                        </tr>

                        {/* Inline Item Discount Editor Row */}
                        {isEditingDisc && (
                          <tr className="bg-pos-panel/90">
                            <td colSpan={7} className="px-4 py-2">
                              <div className="flex flex-wrap items-center justify-end gap-2 text-xs">
                                <span className="font-semibold text-amber-700 dark:text-amber-300">
                                  Item Discount ({cartItem.product.name}):
                                </span>
                                <div className="inline-flex overflow-hidden rounded-lg border border-pos-border bg-pos-surface">
                                  {(['FLAT', 'PERCENT'] as DiscountType[]).map(
                                    (t) => (
                                      <button
                                        key={t}
                                        type="button"
                                        onClick={() =>
                                          setItemDiscount(
                                            cartItem.product.id,
                                            t,
                                            cartItem.discountValue
                                          )
                                        }
                                        className={`px-2.5 py-1 font-bold ${
                                          cartItem.discountType === t
                                            ? 'bg-amber-500 text-slate-950'
                                            : 'text-pos-muted hover:text-pos-text'
                                        }`}
                                      >
                                        {t === 'FLAT' ? 'Rs.' : '%'}
                                      </button>
                                    )
                                  )}
                                </div>
                                <input
                                  type="number"
                                  min={0}
                                  max={
                                    cartItem.discountType === 'PERCENT'
                                      ? 100
                                      : line.grossAmount
                                  }
                                  step="any"
                                  value={cartItem.discountValue || ''}
                                  onChange={(e) =>
                                    setItemDiscount(
                                      cartItem.product.id,
                                      cartItem.discountType,
                                      Number.parseFloat(e.target.value) || 0
                                    )
                                  }
                                  placeholder="0"
                                  autoFocus
                                  className="w-24 rounded-lg border border-pos-border bg-pos-surface px-2.5 py-1 text-right font-mono font-bold text-pos-text outline-none focus:border-amber-400"
                                />
                                <button
                                  type="button"
                                  onClick={() => setEditingDiscountProductId(null)}
                                  className="rounded-lg bg-emerald-500 px-3 py-1 font-bold text-slate-950 hover:bg-emerald-400"
                                >
                                  Done
                                </button>
                              </div>
                            </td>
                          </tr>
                        )}
                      </React.Fragment>
                    );
                  })}
                </tbody>
              </table>
              </>
            )}
          </div>

          {/* Cart-Level Discount & Totals Dock */}
          <div className="border-t border-pos-border bg-pos-surface px-3 py-2.5 sm:px-4 sm:py-3">
            <div className="flex flex-wrap items-center justify-between gap-2.5 sm:gap-4">
              {/* Cart Discount Input */}
              <div className="flex items-center gap-2 text-xs">
                <span className="font-semibold text-pos-secondary">
                  Cart Discount:
                </span>
                <div className="inline-flex overflow-hidden rounded-lg border border-pos-border bg-pos-panel">
                  {(['FLAT', 'PERCENT'] as DiscountType[]).map((t) => (
                    <button
                      key={t}
                      type="button"
                      onClick={() => setCartDiscount(t, cartDiscountValue)}
                      className={`px-2.5 py-1.5 font-bold transition ${
                        cartDiscountType === t
                          ? 'bg-amber-500 text-slate-950'
                          : 'text-pos-muted hover:text-pos-text'
                      }`}
                    >
                      {t === 'FLAT' ? 'Rs.' : '%'}
                    </button>
                  ))}
                </div>
                <input
                  type="number"
                  min={0}
                  max={cartDiscountType === 'PERCENT' ? 100 : totals.subtotal}
                  step="any"
                  value={cartDiscountValue || ''}
                  onChange={(e) =>
                    setCartDiscount(
                      cartDiscountType,
                      Number.parseFloat(e.target.value) || 0
                    )
                  }
                  placeholder="0.00"
                  className="w-20 rounded-lg border border-pos-border bg-pos-panel px-2 py-1.5 text-right font-mono font-bold text-pos-text outline-none focus:border-amber-400 sm:w-24 sm:px-2.5"
                />
              </div>

              {/* Compact Summary Stats */}
              <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs">
                <div>
                  <span className="text-pos-muted">Items: </span>
                  <span className="font-mono font-bold text-pos-text">
                    {totals.itemCount}
                  </span>
                </div>
                <div>
                  <span className="text-pos-muted">Subtotal: </span>
                  <span className="font-mono font-bold text-pos-text">
                    {formatPKR(totals.subtotal)}
                  </span>
                </div>
                <div>
                  <span className="text-pos-muted">Discount: </span>
                  <span className="font-mono font-bold text-amber-600 dark:text-amber-300">
                    -{formatPKR(totals.discountTotal)}
                  </span>
                </div>
                <div>
                  <span className="text-pos-muted">GST: </span>
                  <span className="font-mono font-bold text-sky-600 dark:text-sky-300">
                    {formatPKR(totals.taxTotal)}
                  </span>
                </div>
              </div>
            </div>
          </div>

          {/* Mobile/Tablet Cart Tab Checkout Dock */}
          <div className="lg:hidden">{checkoutActionDock}</div>
          </div>
        </section>

        {/* RIGHT COLUMN: Expanded Quick Product Inventory Grid + Desktop Checkout Dock */}
        <aside
          className={`${
            mobileTab === 'products' ? 'flex min-h-0 flex-1' : 'hidden'
          } w-full flex-col bg-pos-surface lg:flex lg:w-[49%] lg:min-w-[440px] lg:max-w-[780px] lg:shrink-0`}
        >
          {/* Category Filter Chips */}
          <div className="flex gap-1.5 overflow-x-auto border-b border-pos-border bg-pos-panel p-2.5">
            {categories.map((cat) => (
              <button
                key={cat}
                type="button"
                onClick={() => setSelectedCategory(cat)}
                className={`shrink-0 rounded-lg px-2.5 py-1.5 text-[11px] font-bold transition ${
                  selectedCategory === cat
                    ? 'bg-emerald-500 text-slate-950'
                    : 'border border-pos-border/60 bg-pos-surface text-pos-secondary hover:bg-pos-hover hover:text-pos-text'
                }`}
              >
                {cat === 'ALL' ? 'All Items' : cat}
              </button>
            ))}
          </div>

          {/* Quick-Pick Product Tiles (2 cols phone, 3 cols tablet, 2 cols lg, 3 cols xl) */}
          <div className="grid flex-1 auto-rows-max grid-cols-2 gap-2 overflow-y-auto p-2.5 sm:grid-cols-3 sm:gap-2.5 sm:p-3 lg:grid-cols-2 xl:grid-cols-3">
            {filteredProducts.map((product) => {
              const outOfStock = product.stock_qty <= 0;
              return (
                <button
                  key={product.id}
                  type="button"
                  disabled={outOfStock}
                  onClick={() => handleAddProduct(product)}
                  className={`flex flex-col justify-between rounded-xl border p-2.5 text-left transition active:scale-[0.97] sm:p-3 ${
                    outOfStock
                      ? 'cursor-not-allowed border-pos-border/40 bg-pos-bg/40 opacity-50'
                      : 'border-pos-border bg-pos-panel shadow-sm hover:border-emerald-500/80 hover:bg-pos-hover'
                  }`}
                >
                  <div>
                    <div className="line-clamp-2 text-xs font-bold leading-snug text-pos-text">
                      {product.name}
                    </div>
                    <div className="mt-1 truncate font-mono text-[10px] text-pos-muted">
                      {product.barcode}
                    </div>
                  </div>
                  <div className="mt-2 flex items-end justify-between gap-1 sm:mt-2.5">
                    <span className="font-mono text-xs font-extrabold text-emerald-600 dark:text-emerald-400 sm:text-sm">
                      {formatPKR(product.sale_price, false)}
                    </span>
                    <span
                      className={`shrink-0 rounded px-1.5 py-0.5 text-[10px] font-semibold ${
                        product.stock_qty <= 10
                          ? 'bg-red-500/15 text-red-700 dark:text-red-300'
                          : 'bg-pos-chip text-pos-secondary'
                      }`}
                    >
                      {outOfStock ? 'OUT' : `Qty ${product.stock_qty}`}
                    </span>
                  </div>
                </button>
              );
            })}
            {filteredProducts.length === 0 && (
              <div className="col-span-full py-12 text-center text-xs text-pos-muted">
                No products match your search filter.
              </div>
            )}
          </div>

          {/* Mobile/Tablet Sticky Mini Cart Bar while browsing products */}
          <div className="flex items-center justify-between gap-2 border-t border-pos-border bg-pos-panel px-3 py-2.5 lg:hidden">
            <button
              type="button"
              onClick={() => setMobileTab('cart')}
              className="flex min-w-0 flex-1 items-center gap-2 text-left"
            >
              <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-emerald-500/15 text-emerald-600 dark:text-emerald-400">
                <ShoppingBag className="h-4 w-4" />
              </div>
              <div className="min-w-0">
                <div className="text-[11px] font-semibold text-pos-muted">
                  {totals.itemCount} item(s) in cart
                </div>
                <div className="truncate font-mono text-sm font-black text-emerald-600 dark:text-emerald-400">
                  {formatPKR(totals.grandTotal)}
                </div>
              </div>
            </button>
            <div className="flex shrink-0 items-center gap-2">
              <button
                type="button"
                onClick={() => setMobileTab('cart')}
                className="rounded-xl border border-pos-border bg-pos-surface px-3 py-2.5 text-xs font-bold text-pos-text"
              >
                View Cart
              </button>
              <button
                type="button"
                onClick={openCheckoutModal}
                disabled={items.length === 0}
                className="rounded-xl bg-emerald-500 px-4 py-2.5 text-xs font-black uppercase text-slate-950 disabled:opacity-40"
              >
                Pay
              </button>
            </div>
          </div>

          {/* Desktop High-Contrast Checkout Action Dock */}
          <div className="hidden lg:block">{checkoutActionDock}</div>
        </aside>
      </div>

      {/* ── Bottom Keyboard Shortcut Bar (Desktop only) ──────────────────── */}
      <footer className="hidden items-center justify-between border-t border-pos-border bg-pos-surface px-4 py-1.5 text-[11px] text-pos-muted lg:flex">
        <div className="flex flex-wrap items-center gap-4">
          <span>
            <kbd className="mr-1 rounded bg-pos-chip px-1.5 py-0.5 font-mono font-bold text-pos-text">
              F2
            </kbd>
            Focus Barcode/Search
          </span>
          <span>
            <kbd className="mr-1 rounded bg-pos-chip px-1.5 py-0.5 font-mono font-bold text-pos-text">
              F4
            </kbd>
            Hold / Park Bill
          </span>
          <span>
            <kbd className="mr-1 rounded bg-pos-chip px-1.5 py-0.5 font-mono font-bold text-pos-text">
              F8
            </kbd>
            Checkout / Payment
          </span>
          <span>
            <kbd className="mr-1 rounded bg-pos-chip px-1.5 py-0.5 font-mono font-bold text-pos-text">
              Esc
            </kbd>
            Close Modal / Clear Search
          </span>
        </div>
        <span className="font-mono text-[10px] text-pos-muted">
          USB HID Barcode Wedge Ready • Drizzle SQLite WAL
        </span>
      </footer>

      {/* ── Checkout / Payment Modal with Numpad & PKR Presets ────────────── */}
      {isCheckoutOpen && (
        <div
          className="fixed inset-0 z-40 flex items-center justify-center bg-black/70 p-2.5 backdrop-blur-sm sm:p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="checkout-modal-title"
        >
          <div className="flex max-h-[94dvh] w-full max-w-3xl flex-col overflow-hidden rounded-2xl border border-pos-border bg-pos-surface shadow-2xl">
            <div className="flex shrink-0 items-center justify-between border-b border-pos-border bg-pos-panel px-4 py-3 sm:px-6 sm:py-4">
              <div>
                <h2
                  id="checkout-modal-title"
                  className="text-base font-extrabold text-pos-text sm:text-lg"
                >
                  Complete Payment
                </h2>
                <p className="text-[11px] text-pos-muted sm:text-xs">
                  {totals.itemCount} item(s) •{' '}
                  {isWebDemo ? 'Saved in browser storage' : 'Atomic SQLite transaction'}
                </p>
              </div>
              <button
                type="button"
                onClick={() => {
                  setIsCheckoutOpen(false);
                  focusBarcodeInput();
                }}
                className="rounded-lg p-1.5 text-pos-muted hover:bg-pos-hover hover:text-pos-text"
                aria-label="Close checkout modal"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <div className="grid gap-4 overflow-y-auto p-4 sm:gap-5 sm:p-6 md:grid-cols-2">
              {/* Left: Payment Method + Totals + PKR Quick Presets */}
              <div className="flex flex-col justify-between gap-4">
                <div>
                  <label className="mb-2 block text-xs font-bold uppercase tracking-wider text-pos-muted">
                    Payment Method
                  </label>
                  <div className="grid grid-cols-2 gap-2">
                    {PAYMENT_METHODS.map((method) => {
                      const meta = PAYMENT_METHOD_META[method];
                      const active = paymentMethod === method;
                      return (
                        <button
                          key={method}
                          type="button"
                          onClick={() => {
                            setPaymentMethod(method);
                            setCheckoutError(null);
                            if (method !== 'CASH') {
                              setTenderedInput(totals.grandTotal.toFixed(2));
                            }
                          }}
                          className={`flex items-center gap-2.5 rounded-xl border p-3 text-left transition ${
                            method === 'RAAST' ? 'col-span-2' : ''
                          } ${
                            active
                              ? 'border-emerald-500 bg-emerald-500/15 text-emerald-700 dark:text-emerald-300'
                              : 'border-pos-border bg-pos-panel text-pos-secondary hover:border-slate-400'
                          }`}
                        >
                          <div
                            className={`rounded-lg p-1.5 ${
                              active ? 'bg-emerald-500 text-slate-950' : 'bg-pos-chip text-pos-text'
                            }`}
                          >
                            {meta.icon}
                          </div>
                          <div>
                            <div className="text-sm font-bold">{meta.label}</div>
                            <div className="text-[10px] opacity-75">{meta.sub}</div>
                          </div>
                        </button>
                      );
                    })}
                  </div>
                </div>

                {/* Summary Readout */}
                <div className="space-y-2 rounded-xl border border-pos-border bg-pos-panel p-4">
                  <div className="flex justify-between text-xs text-pos-muted">
                    <span>Total Payable</span>
                    <span className="font-mono text-lg font-black text-emerald-600 dark:text-emerald-400">
                      {formatPKR(totals.grandTotal)}
                    </span>
                  </div>
                  <div className="flex justify-between text-xs text-pos-muted">
                    <span>Amount Tendered</span>
                    <span className="font-mono text-base font-bold text-pos-text">
                      {formatPKR(effectiveTendered)}
                    </span>
                  </div>
                  <div className="flex justify-between border-t border-pos-border pt-2 text-sm">
                    <span className="font-bold text-pos-secondary">
                      {changeDue < 0 ? 'Balance Short' : 'Change Due'}
                    </span>
                    <span
                      className={`font-mono text-xl font-black ${
                        changeDue < 0
                          ? 'text-red-600 dark:text-red-400'
                          : 'text-amber-600 dark:text-amber-400'
                      }`}
                    >
                      {formatPKR(Math.abs(changeDue))}
                    </span>
                  </div>
                </div>

                {checkoutError && (
                  <div className="flex items-center gap-2 rounded-xl border border-red-500/40 bg-red-500/15 px-3 py-2 text-xs font-semibold text-red-700 dark:text-red-300">
                    <AlertCircle className="h-4 w-4 shrink-0" />
                    <span>{checkoutError}</span>
                  </div>
                )}
              </div>

              {/* Right: Preset Cash Buttons + Fast Numpad */}
              <div className="flex flex-col gap-3">
                <input
                  type="text"
                  inputMode="decimal"
                  disabled={paymentMethod !== 'CASH'}
                  value={
                    paymentMethod === 'CASH'
                      ? tenderedInput
                      : totals.grandTotal.toFixed(2)
                  }
                  onChange={(e) => {
                    const v = e.target.value;
                    if (/^\d*\.?\d{0,2}$/.test(v)) {
                      setTenderedInput(v);
                      setCheckoutError(null);
                    }
                  }}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' && canConfirmSale) {
                      e.preventDefault();
                      void handleCompleteSale();
                    }
                  }}
                  placeholder="0.00"
                  className="w-full rounded-xl border-2 border-pos-border bg-pos-panel px-4 py-3 text-right font-mono text-2xl font-black text-pos-text outline-none focus:border-emerald-500 disabled:opacity-60"
                />

                {/* Preset PKR Cash Buttons */}
                <div className="grid grid-cols-4 gap-2">
                  <button
                    type="button"
                    disabled={paymentMethod !== 'CASH'}
                    onClick={() => {
                      setTenderedInput(totals.grandTotal.toFixed(2));
                      setCheckoutError(null);
                    }}
                    className="rounded-lg border border-emerald-500/40 bg-emerald-500/15 py-2 text-xs font-bold text-emerald-700 transition hover:bg-emerald-500/25 disabled:opacity-40 dark:text-emerald-300"
                  >
                    Exact Cash
                  </button>
                  {PRESET_CASH_AMOUNTS.map((amt) => (
                    <button
                      key={amt}
                      type="button"
                      disabled={paymentMethod !== 'CASH'}
                      onClick={() => {
                        setTenderedInput(amt.toString());
                        setCheckoutError(null);
                      }}
                      className="rounded-lg border border-pos-border bg-pos-panel py-2 font-mono text-xs font-bold text-pos-text transition hover:border-amber-400 hover:bg-pos-hover disabled:opacity-40"
                    >
                      Rs. {amt.toLocaleString('en-PK')}
                    </button>
                  ))}
                </div>

                {/* Fast Touch Numpad */}
                <div className="grid grid-cols-3 gap-1.5 sm:gap-2">
                  {['7', '8', '9', '4', '5', '6', '1', '2', '3', '0', '00', '.'].map(
                    (key) => (
                      <button
                        key={key}
                        type="button"
                        disabled={paymentMethod !== 'CASH'}
                        onClick={() => handleNumpadKey(key)}
                        className="rounded-xl border border-pos-border bg-pos-panel py-2.5 font-mono text-base font-extrabold text-pos-text transition hover:bg-pos-hover active:scale-[0.97] disabled:opacity-40 sm:py-3.5 sm:text-lg"
                      >
                        {key}
                      </button>
                    )
                  )}
                  <button
                    type="button"
                    disabled={paymentMethod !== 'CASH'}
                    onClick={() => handleNumpadKey('BACK')}
                    className="flex items-center justify-center rounded-xl border border-pos-border bg-pos-chip py-3 font-bold text-pos-text transition hover:bg-pos-hover disabled:opacity-40"
                    aria-label="Backspace"
                  >
                    <Delete className="h-5 w-5" />
                  </button>
                  <button
                    type="button"
                    disabled={paymentMethod !== 'CASH'}
                    onClick={() => handleNumpadKey('C')}
                    className="col-span-2 rounded-xl border border-red-500/30 bg-red-500/15 py-3 text-sm font-bold text-red-700 transition hover:bg-red-500/25 disabled:opacity-40 dark:text-red-300"
                  >
                    Clear Amount
                  </button>
                </div>

                <button
                  type="button"
                  disabled={!canConfirmSale}
                  onClick={() => void handleCompleteSale()}
                  className="mt-1 flex w-full items-center justify-center gap-2 rounded-xl bg-emerald-500 py-4 text-base font-black uppercase tracking-wide text-slate-950 shadow-lg shadow-emerald-500/20 transition hover:bg-emerald-400 disabled:cursor-not-allowed disabled:opacity-40"
                >
                  <CheckCircle2 className="h-5 w-5" />
                  <span>
                    {isSubmittingSale ? 'Saving Sale...' : 'Confirm & Print Receipt'}
                  </span>
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* ── Held / Parked Bills Modal ─────────────────────────────────────── */}
      {isHeldModalOpen && (
        <div
          className="fixed inset-0 z-40 flex items-center justify-center bg-black/70 p-4 backdrop-blur-sm"
          role="dialog"
          aria-modal="true"
          aria-labelledby="held-bills-title"
        >
          <div className="flex max-h-[80vh] w-full max-w-lg flex-col overflow-hidden rounded-2xl border border-pos-border bg-pos-surface shadow-2xl">
            <div className="flex items-center justify-between border-b border-pos-border bg-pos-panel px-5 py-3.5">
              <h2 id="held-bills-title" className="text-base font-bold text-pos-text">
                Parked / Held Bills ({heldCarts.length})
              </h2>
              <button
                type="button"
                onClick={() => {
                  setIsHeldModalOpen(false);
                  focusBarcodeInput();
                }}
                className="rounded-lg p-1.5 text-pos-muted hover:bg-pos-hover hover:text-pos-text"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <div className="flex-1 space-y-2.5 overflow-y-auto p-4">
              {heldCarts.length === 0 ? (
                <p className="py-10 text-center text-xs text-pos-muted">
                  No parked bills. Press <kbd className="rounded bg-pos-chip px-1.5 py-0.5 font-mono text-pos-text">F4</kbd> during a sale to hold a cart.
                </p>
              ) : (
                heldCarts.map((held) => (
                  <div
                    key={held.id}
                    className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-pos-border bg-pos-panel p-3.5"
                  >
                    <div>
                      <div className="text-sm font-bold text-pos-text">
                        {held.label}
                      </div>
                      <div className="mt-0.5 text-xs text-pos-muted">
                        {held.itemCount} item(s) • Parked at{' '}
                        {formatTimeOnly(held.createdAt)}
                      </div>
                      <div className="mt-1 font-mono text-sm font-extrabold text-emerald-600 dark:text-emerald-400">
                        {formatPKR(held.grandTotal)}
                      </div>
                    </div>
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => {
                          recallHeldCart(held.id);
                          setIsHeldModalOpen(false);
                          focusBarcodeInput();
                        }}
                        className="flex items-center gap-1.5 rounded-lg bg-emerald-500 px-3 py-2 text-xs font-bold text-slate-950 hover:bg-emerald-400"
                      >
                        <PlayCircle className="h-4 w-4" />
                        Recall
                      </button>
                      <button
                        type="button"
                        onClick={() => deleteHeldCart(held.id)}
                        className="rounded-lg border border-red-500/30 bg-red-500/15 p-2 text-red-600 hover:bg-red-500/25 dark:text-red-300"
                        aria-label={`Delete ${held.label}`}
                      >
                        <Trash2 className="h-4 w-4" />
                      </button>
                    </div>
                  </div>
                ))
              )}
            </div>
          </div>
        </div>
      )}

      {/* ── 80mm Thermal Receipt Preview Modal ────────────────────────────── */}
      <ReceiptPreviewModal
        receipt={completedReceipt}
        onClose={() => {
          setCompletedReceipt(null);
          focusBarcodeInput();
        }}
      />
        </>
      )}
    </div>
  );
};
