import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  Archive,
  ArchiveRestore,
  ArrowUpDown,
  Boxes,
  CheckCircle2,
  Download,
  Edit3,
  FileSpreadsheet,
  KeyRound,
  Lock,
  Package,
  PackagePlus,
  Plus,
  RefreshCw,
  Search,
  Sparkles,
  TrendingUp,
  Upload,
  X,
} from 'lucide-react';
import {
  downloadSampleProductsCsv,
  generateEan13Barcode,
  parseProductsCsv,
  type ParsedCsvRow,
} from '@/utils/csv';
import { formatPKR } from '@/utils/format';
import { updateInventoryPassword } from '@/utils/inventoryAuth';
import type { BulkImportResult, CsvImportRowInput, Product } from '@/types/pos';

type StatusFilter = 'ALL' | 'ACTIVE' | 'LOW_STOCK' | 'OUT_OF_STOCK' | 'INACTIVE';
type SortKey = 'name' | 'sale_price' | 'stock_qty' | 'category';
type StockMode = 'ADD' | 'REMOVE' | 'SET';

interface InventoryManagerProps {
  onCatalogChanged: () => void;
  onLock: () => void;
}

interface ProductFormState {
  barcode: string;
  name: string;
  category: string;
  cost_price: string;
  sale_price: string;
  tax_rate: string;
  stock_qty: string;
  is_active: boolean;
}

const EMPTY_FORM: ProductFormState = {
  barcode: '',
  name: '',
  category: '',
  cost_price: '',
  sale_price: '',
  tax_rate: '18',
  stock_qty: '0',
  is_active: true,
};

const LOW_STOCK_THRESHOLD = 10;

export const InventoryManager: React.FC<InventoryManagerProps> = ({
  onCatalogChanged,
  onLock,
}) => {
  const [products, setProducts] = useState<Product[]>([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<StatusFilter>('ALL');
  const [sortKey, setSortKey] = useState<SortKey>('name');
  const [sortAsc, setSortAsc] = useState(true);
  const [toast, setToast] = useState<{
    type: 'success' | 'error';
    message: string;
  } | null>(null);

  // Add/Edit Product modal state
  const [isProductModalOpen, setIsProductModalOpen] = useState(false);
  const [editingProduct, setEditingProduct] = useState<Product | null>(null);
  const [form, setForm] = useState<ProductFormState>(EMPTY_FORM);
  const [formError, setFormError] = useState<string | null>(null);
  const [savingProduct, setSavingProduct] = useState(false);

  // Quick stock adjustment modal state
  const [stockTarget, setStockTarget] = useState<Product | null>(null);
  const [stockMode, setStockMode] = useState<StockMode>('ADD');
  const [stockAmount, setStockAmount] = useState('12');
  const [stockError, setStockError] = useState<string | null>(null);
  const [savingStock, setSavingStock] = useState(false);

  // Bulk CSV import modal state
  const [isImportOpen, setIsImportOpen] = useState(false);
  const [parsedRows, setParsedRows] = useState<ParsedCsvRow[]>([]);
  const [csvHeaderError, setCsvHeaderError] = useState<string | null>(null);
  const [csvFileName, setCsvFileName] = useState<string | null>(null);
  const [importing, setImporting] = useState(false);
  const [importResult, setImportResult] = useState<BulkImportResult | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  // Change password modal state
  const [isPasswordModalOpen, setIsPasswordModalOpen] = useState(false);
  const [currentPwd, setCurrentPwd] = useState('');
  const [newPwd, setNewPwd] = useState('');
  const [confirmPwd, setConfirmPwd] = useState('');
  const [pwdError, setPwdError] = useState<string | null>(null);
  const [savingPwd, setSavingPwd] = useState(false);

  const loadProducts = useCallback(async () => {
    setLoading(true);
    try {
      const list = await window.posAPI.products.listAll();
      setProducts(list);
    } catch (err) {
      setToast({
        type: 'error',
        message:
          err instanceof Error ? err.message : 'Failed to load inventory catalog.',
      });
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadProducts();
  }, [loadProducts]);

  // Auto-dismiss transient toast
  useEffect(() => {
    if (!toast) return;
    const id = window.setTimeout(() => setToast(null), 4000);
    return () => window.clearTimeout(id);
  }, [toast]);

  // Close open modals on Esc
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      if (isPasswordModalOpen) setIsPasswordModalOpen(false);
      else if (isProductModalOpen) setIsProductModalOpen(false);
      else if (stockTarget) setStockTarget(null);
      else if (isImportOpen) setIsImportOpen(false);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isImportOpen, isPasswordModalOpen, isProductModalOpen, stockTarget]);

  const existingCategories = useMemo(
    () => Array.from(new Set(products.map((p) => p.category))).sort(),
    [products]
  );

  const existingBarcodes = useMemo(
    () => new Set(products.map((p) => p.barcode)),
    [products]
  );

  // KPI metrics across the whole catalog
  const stats = useMemo(() => {
    const active = products.filter((p) => p.is_active);
    const totalUnits = active.reduce((sum, p) => sum + p.stock_qty, 0);
    const costValue = active.reduce((sum, p) => sum + p.cost_price * p.stock_qty, 0);
    const retailValue = active.reduce((sum, p) => sum + p.sale_price * p.stock_qty, 0);
    const lowStockCount = active.filter(
      (p) => p.stock_qty > 0 && p.stock_qty <= LOW_STOCK_THRESHOLD
    ).length;
    const outOfStockCount = active.filter((p) => p.stock_qty <= 0).length;

    return {
      totalCount: products.length,
      activeCount: active.length,
      inactiveCount: products.length - active.length,
      totalUnits,
      costValue,
      retailValue,
      lowStockCount,
      outOfStockCount,
    };
  }, [products]);

  const filteredProducts = useMemo(() => {
    const q = search.trim().toLowerCase();
    const list = products.filter((p) => {
      if (statusFilter === 'ACTIVE' && !p.is_active) return false;
      if (statusFilter === 'INACTIVE' && p.is_active) return false;
      if (
        statusFilter === 'LOW_STOCK' &&
        (!p.is_active || p.stock_qty <= 0 || p.stock_qty > LOW_STOCK_THRESHOLD)
      ) {
        return false;
      }
      if (statusFilter === 'OUT_OF_STOCK' && (!p.is_active || p.stock_qty > 0)) {
        return false;
      }
      if (!q) return true;
      return (
        p.name.toLowerCase().includes(q) ||
        p.barcode.toLowerCase().includes(q) ||
        p.category.toLowerCase().includes(q)
      );
    });

    list.sort((a, b) => {
      let cmp = 0;
      if (sortKey === 'name' || sortKey === 'category') {
        cmp = a[sortKey].localeCompare(b[sortKey]);
      } else {
        cmp = a[sortKey] - b[sortKey];
      }
      return sortAsc ? cmp : -cmp;
    });

    return list;
  }, [products, search, sortAsc, sortKey, statusFilter]);

  const toggleSort = (key: SortKey) => {
    if (sortKey === key) {
      setSortAsc((prev) => !prev);
    } else {
      setSortKey(key);
      setSortAsc(true);
    }
  };

  // Live profit preview inside Add/Edit modal
  const formCost = Number.parseFloat(form.cost_price) || 0;
  const formSale = Number.parseFloat(form.sale_price) || 0;
  const unitProfit = formSale - formCost;
  const marginPct = formSale > 0 ? (unitProfit / formSale) * 100 : 0;

  const openAddModal = () => {
    setEditingProduct(null);
    setForm(EMPTY_FORM);
    setFormError(null);
    setIsProductModalOpen(true);
  };

  const openEditModal = (product: Product) => {
    setEditingProduct(product);
    setForm({
      barcode: product.barcode,
      name: product.name,
      category: product.category,
      cost_price: String(product.cost_price),
      sale_price: String(product.sale_price),
      tax_rate: String(product.tax_rate),
      stock_qty: String(product.stock_qty),
      is_active: product.is_active,
    });
    setFormError(null);
    setIsProductModalOpen(true);
  };

  const handleSaveProduct = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError(null);

    const payload = {
      barcode: form.barcode.trim(),
      name: form.name.trim(),
      category: form.category.trim() || 'General',
      cost_price: Number.parseFloat(form.cost_price) || 0,
      sale_price: Number.parseFloat(form.sale_price),
      tax_rate: Number.parseFloat(form.tax_rate) || 0,
      stock_qty: Number.parseInt(form.stock_qty, 10) || 0,
      is_active: form.is_active,
    };

    setSavingProduct(true);
    try {
      if (editingProduct) {
        await window.posAPI.products.update({ id: editingProduct.id, ...payload });
        setToast({
          type: 'success',
          message: `Updated "${payload.name}".`,
        });
      } else {
        await window.posAPI.products.create(payload);
        setToast({
          type: 'success',
          message: `Added "${payload.name}" to inventory.`,
        });
      }
      setIsProductModalOpen(false);
      await loadProducts();
      onCatalogChanged();
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'Failed to save product.');
    } finally {
      setSavingProduct(false);
    }
  };

  const openStockModal = (product: Product) => {
    setStockTarget(product);
    setStockMode('ADD');
    setStockAmount('12');
    setStockError(null);
  };

  const computedNextStock = useMemo(() => {
    if (!stockTarget) return 0;
    const amt = Math.max(0, Math.floor(Number.parseInt(stockAmount, 10) || 0));
    if (stockMode === 'ADD') return stockTarget.stock_qty + amt;
    if (stockMode === 'REMOVE') return stockTarget.stock_qty - amt;
    return amt;
  }, [stockAmount, stockMode, stockTarget]);

  const handleConfirmStockAdjust = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!stockTarget) return;
    setStockError(null);

    const amt = Math.floor(Number.parseInt(stockAmount, 10) || 0);
    const delta =
      stockMode === 'ADD'
        ? amt
        : stockMode === 'REMOVE'
          ? -amt
          : amt - stockTarget.stock_qty;

    if (delta === 0) {
      setStockError('Enter a non-zero change to adjust stock.');
      return;
    }
    if (stockTarget.stock_qty + delta < 0) {
      setStockError('Stock quantity cannot go below 0.');
      return;
    }

    setSavingStock(true);
    try {
      const updated = await window.posAPI.products.adjustStock({
        id: stockTarget.id,
        delta,
      });
      setToast({
        type: 'success',
        message: `Stock updated for "${updated.name}": now ${updated.stock_qty} unit(s).`,
      });
      setStockTarget(null);
      await loadProducts();
      onCatalogChanged();
    } catch (err) {
      setStockError(err instanceof Error ? err.message : 'Failed to adjust stock.');
    } finally {
      setSavingStock(false);
    }
  };

  const handleToggleActive = async (product: Product) => {
    try {
      const updated = await window.posAPI.products.setActive(
        product.id,
        !product.is_active
      );
      setToast({
        type: 'success',
        message: updated.is_active
          ? `Reactivated "${updated.name}".`
          : `Deactivated "${updated.name}" (hidden from billing, sales history kept).`,
      });
      await loadProducts();
      onCatalogChanged();
    } catch (err) {
      setToast({
        type: 'error',
        message:
          err instanceof Error ? err.message : 'Failed to update product status.',
      });
    }
  };

  // CSV file handling
  const openImportModal = () => {
    setParsedRows([]);
    setCsvHeaderError(null);
    setCsvFileName(null);
    setImportResult(null);
    setIsImportOpen(true);
  };

  const handleCsvFileSelected = async (
    e: React.ChangeEvent<HTMLInputElement>
  ) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setCsvFileName(file.name);
    setImportResult(null);
    const text = await file.text();
    const { rows, headerError } = parseProductsCsv(text);
    setCsvHeaderError(headerError ?? null);
    setParsedRows(rows);
    e.target.value = '';
  };

  const csvSummary = useMemo(() => {
    const validNew: CsvImportRowInput[] = [];
    let duplicateCount = 0;
    let invalidCount = 0;
    const seenInFile = new Set<string>();

    for (const row of parsedRows) {
      if (!row.data) {
        invalidCount++;
        continue;
      }
      if (
        existingBarcodes.has(row.data.barcode) ||
        seenInFile.has(row.data.barcode)
      ) {
        duplicateCount++;
        continue;
      }
      seenInFile.add(row.data.barcode);
      validNew.push(row.data);
    }

    return { validNew, duplicateCount, invalidCount };
  }, [existingBarcodes, parsedRows]);

  const handleRunCsvImport = async () => {
    if (csvSummary.validNew.length === 0) return;
    setImporting(true);
    try {
      const result = await window.posAPI.products.bulkImport(csvSummary.validNew);
      setImportResult(result);
      await loadProducts();
      onCatalogChanged();
      setToast({
        type: 'success',
        message: `Imported ${result.inserted} product(s) from CSV.`,
      });
    } catch (err) {
      setCsvHeaderError(
        err instanceof Error ? err.message : 'Bulk import failed.'
      );
    } finally {
      setImporting(false);
    }
  };

  const handleChangePassword = async (e: React.FormEvent) => {
    e.preventDefault();
    setPwdError(null);
    if (newPwd !== confirmPwd) {
      setPwdError('New passwords do not match.');
      return;
    }
    setSavingPwd(true);
    try {
      await updateInventoryPassword(currentPwd, newPwd);
      setIsPasswordModalOpen(false);
      setCurrentPwd('');
      setNewPwd('');
      setConfirmPwd('');
      setToast({
        type: 'success',
        message: 'Inventory password updated successfully.',
      });
    } catch (err) {
      setPwdError(
        err instanceof Error ? err.message : 'Failed to update password.'
      );
    } finally {
      setSavingPwd(false);
    }
  };

  const filterOptions: Array<{ key: StatusFilter; label: string; count: number }> = [
    { key: 'ALL', label: 'All', count: stats.totalCount },
    { key: 'ACTIVE', label: 'Active', count: stats.activeCount },
    { key: 'LOW_STOCK', label: `Low ≤ ${LOW_STOCK_THRESHOLD}`, count: stats.lowStockCount },
    { key: 'OUT_OF_STOCK', label: 'Out of Stock', count: stats.outOfStockCount },
    { key: 'INACTIVE', label: 'Inactive', count: stats.inactiveCount },
  ];

  return (
    <div className="flex min-h-0 flex-1 flex-col overflow-hidden bg-pos-bg">
      {/* Toast Feedback */}
      {toast && (
        <div
          className={`flex shrink-0 items-center justify-between gap-2 border-b px-4 py-2 text-xs font-semibold ${
            toast.type === 'success'
              ? 'border-emerald-500/30 bg-emerald-500/15 text-emerald-700 dark:text-emerald-300'
              : 'border-red-500/30 bg-red-500/15 text-red-700 dark:text-red-300'
          }`}
        >
          <div className="flex items-center gap-2">
            {toast.type === 'success' ? (
              <CheckCircle2 className="h-4 w-4 shrink-0" />
            ) : (
              <AlertTriangle className="h-4 w-4 shrink-0" />
            )}
            <span>{toast.message}</span>
          </div>
          <button
            type="button"
            onClick={() => setToast(null)}
            className="rounded p-0.5 hover:bg-black/10"
            aria-label="Dismiss notification"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      )}

      {/* Scrollable Body */}
      <div className="flex-1 overflow-y-auto p-3 sm:p-4 lg:p-5">
        {/* KPI Summary Cards */}
        <div className="mb-4 grid grid-cols-2 gap-2.5 lg:grid-cols-4 lg:gap-3">
          <div className="rounded-xl border border-pos-border bg-pos-surface p-3 shadow-sm sm:p-4">
            <div className="flex items-center justify-between text-pos-muted">
              <span className="text-[11px] font-bold uppercase tracking-wider">
                Products
              </span>
              <Package className="h-4 w-4 text-emerald-500" />
            </div>
            <div className="mt-1.5 font-mono text-2xl font-black text-pos-text">
              {stats.activeCount}
            </div>
            <div className="mt-0.5 text-[11px] text-pos-muted">
              {stats.inactiveCount > 0
                ? `${stats.inactiveCount} inactive hidden`
                : 'All catalog items active'}
            </div>
          </div>

          <div className="rounded-xl border border-pos-border bg-pos-surface p-3 shadow-sm sm:p-4">
            <div className="flex items-center justify-between text-pos-muted">
              <span className="text-[11px] font-bold uppercase tracking-wider">
                Total Units
              </span>
              <Boxes className="h-4 w-4 text-sky-500" />
            </div>
            <div className="mt-1.5 font-mono text-2xl font-black text-pos-text">
              {stats.totalUnits.toLocaleString('en-PK')}
            </div>
            <div className="mt-0.5 text-[11px] text-pos-muted">
              Across {existingCategories.length} categories
            </div>
          </div>

          <div className="rounded-xl border border-pos-border bg-pos-surface p-3 shadow-sm sm:p-4">
            <div className="flex items-center justify-between text-pos-muted">
              <span className="text-[11px] font-bold uppercase tracking-wider">
                Stock Value
              </span>
              <TrendingUp className="h-4 w-4 text-emerald-500" />
            </div>
            <div className="mt-1.5 truncate font-mono text-lg font-black text-emerald-600 dark:text-emerald-400 sm:text-xl">
              {formatPKR(stats.retailValue, false)}
            </div>
            <div className="mt-0.5 truncate text-[11px] text-pos-muted">
              Cost: {formatPKR(stats.costValue, false)}
            </div>
          </div>

          <div className="rounded-xl border border-pos-border bg-pos-surface p-3 shadow-sm sm:p-4">
            <div className="flex items-center justify-between text-pos-muted">
              <span className="text-[11px] font-bold uppercase tracking-wider">
                Alerts
              </span>
              <AlertTriangle className="h-4 w-4 text-amber-500" />
            </div>
            <div className="mt-1.5 flex items-baseline gap-2 font-mono text-2xl font-black">
              <span
                className={
                  stats.lowStockCount + stats.outOfStockCount > 0
                    ? 'text-amber-600 dark:text-amber-400'
                    : 'text-pos-text'
                }
              >
                {stats.lowStockCount + stats.outOfStockCount}
              </span>
            </div>
            <div className="mt-0.5 text-[11px] text-pos-muted">
              {stats.lowStockCount} low • {stats.outOfStockCount} out of stock
            </div>
          </div>
        </div>

        {/* Search, Filter & Action Toolbar */}
        <div className="mb-3 rounded-xl border border-pos-border bg-pos-surface p-3 shadow-sm">
          <div className="flex flex-col gap-2.5 md:flex-row md:items-center md:justify-between">
            <div className="relative flex-1 md:max-w-md">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-pos-muted" />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search by name, barcode, or category..."
                className="w-full rounded-xl border border-pos-border bg-pos-panel py-2 pl-9 pr-8 text-sm font-medium text-pos-text placeholder-pos-muted outline-none focus:border-emerald-500"
              />
              {search && (
                <button
                  type="button"
                  onClick={() => setSearch('')}
                  className="absolute right-2 top-1/2 -translate-y-1/2 rounded p-1 text-pos-muted hover:text-pos-text"
                  aria-label="Clear inventory search"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              )}
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => void loadProducts()}
                className="inline-flex items-center gap-1.5 rounded-xl border border-pos-border bg-pos-panel px-3 py-2 text-xs font-bold text-pos-text transition hover:bg-pos-hover"
                title="Refresh catalog"
              >
                <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
                <span className="hidden sm:inline">Refresh</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  setCurrentPwd('');
                  setNewPwd('');
                  setConfirmPwd('');
                  setPwdError(null);
                  setIsPasswordModalOpen(true);
                }}
                className="inline-flex items-center gap-1.5 rounded-xl border border-pos-border bg-pos-panel px-3 py-2 text-xs font-bold text-pos-text transition hover:bg-pos-hover"
                title="Change inventory password"
              >
                <KeyRound className="h-3.5 w-3.5 text-amber-500" />
                <span className="hidden xl:inline">Password</span>
              </button>
              <button
                type="button"
                onClick={onLock}
                className="inline-flex items-center gap-1.5 rounded-xl border border-amber-500/40 bg-amber-500/15 px-3 py-2 text-xs font-bold text-amber-700 transition hover:bg-amber-500/25 dark:text-amber-300"
                title="Lock inventory now"
              >
                <Lock className="h-3.5 w-3.5" />
                <span className="hidden sm:inline">Lock</span>
              </button>
              <button
                type="button"
                onClick={openImportModal}
                className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-xl border border-pos-border bg-pos-panel px-3 py-2 text-xs font-bold text-pos-text transition hover:bg-pos-hover sm:flex-initial"
              >
                <Upload className="h-3.5 w-3.5 text-sky-500" />
                <span>Import CSV</span>
              </button>
              <button
                type="button"
                onClick={openAddModal}
                className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-xl bg-emerald-500 px-4 py-2 text-xs font-black text-slate-950 shadow-sm transition hover:bg-emerald-400 sm:flex-initial"
              >
                <Plus className="h-4 w-4" />
                <span>Add Product</span>
              </button>
            </div>
          </div>

          {/* Filter Pills */}
          <div className="mt-2.5 flex gap-1.5 overflow-x-auto pt-1">
            {filterOptions.map((opt) => (
              <button
                key={opt.key}
                type="button"
                onClick={() => setStatusFilter(opt.key)}
                className={`shrink-0 rounded-lg px-2.5 py-1 text-[11px] font-bold transition ${
                  statusFilter === opt.key
                    ? 'bg-emerald-500 text-slate-950'
                    : 'border border-pos-border/60 bg-pos-panel text-pos-secondary hover:bg-pos-hover'
                }`}
              >
                {opt.label} ({opt.count})
              </button>
            ))}
          </div>
        </div>

        {/* Product List Container */}
        <div className="overflow-hidden rounded-xl border border-pos-border bg-pos-surface shadow-sm">
          {filteredProducts.length === 0 ? (
            <div className="py-16 text-center text-sm text-pos-muted">
              {loading ? 'Loading inventory...' : 'No products match the current filter.'}
            </div>
          ) : (
            <>
              {/* Phone Cards (< 768px) */}
              <div className="divide-y divide-pos-border/60 md:hidden">
                {filteredProducts.map((product) => {
                  const profit = product.sale_price - product.cost_price;
                  const margin =
                    product.sale_price > 0
                      ? (profit / product.sale_price) * 100
                      : 0;
                  const isLow =
                    product.is_active &&
                    product.stock_qty > 0 &&
                    product.stock_qty <= LOW_STOCK_THRESHOLD;
                  const isOut = product.is_active && product.stock_qty <= 0;

                  return (
                    <div
                      key={product.id}
                      className={`p-3 ${!product.is_active ? 'opacity-60' : ''}`}
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <div className="text-sm font-bold text-pos-text">
                            {product.name}
                          </div>
                          <div className="mt-0.5 flex flex-wrap items-center gap-1.5 text-[11px] text-pos-muted">
                            <span className="font-mono">{product.barcode}</span>
                            <span>• {product.category}</span>
                          </div>
                        </div>
                        <span
                          className={`shrink-0 rounded-md px-2 py-0.5 font-mono text-xs font-bold ${
                            !product.is_active
                              ? 'bg-pos-chip text-pos-muted'
                              : isOut
                                ? 'bg-red-500/15 text-red-700 dark:text-red-300'
                                : isLow
                                  ? 'bg-amber-500/15 text-amber-700 dark:text-amber-300'
                                  : 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300'
                          }`}
                        >
                          {!product.is_active
                            ? 'Inactive'
                            : isOut
                              ? 'OUT'
                              : `${product.stock_qty} qty`}
                        </span>
                      </div>

                      <div className="mt-2 flex flex-wrap items-center justify-between gap-2 text-xs">
                        <div className="flex items-center gap-3">
                          <span className="font-mono font-extrabold text-emerald-600 dark:text-emerald-400">
                            {formatPKR(product.sale_price, false)}
                          </span>
                          <span className="text-pos-muted">
                            Cost {formatPKR(product.cost_price, false)}
                          </span>
                          <span className="rounded bg-pos-chip px-1.5 py-0.5 text-[10px] font-semibold text-pos-secondary">
                            {margin.toFixed(0)}% margin
                          </span>
                        </div>
                        <span className="text-[10px] font-semibold text-pos-muted">
                          {product.tax_rate > 0 ? `GST ${product.tax_rate}%` : 'Exempt'}
                        </span>
                      </div>

                      <div className="mt-2.5 grid grid-cols-3 gap-1.5">
                        <button
                          type="button"
                          onClick={() => openStockModal(product)}
                          className="inline-flex items-center justify-center gap-1 rounded-lg border border-pos-border bg-pos-panel py-1.5 text-xs font-bold text-pos-text"
                        >
                          <PackagePlus className="h-3.5 w-3.5 text-sky-500" />
                          Stock
                        </button>
                        <button
                          type="button"
                          onClick={() => openEditModal(product)}
                          className="inline-flex items-center justify-center gap-1 rounded-lg border border-pos-border bg-pos-panel py-1.5 text-xs font-bold text-pos-text"
                        >
                          <Edit3 className="h-3.5 w-3.5 text-amber-500" />
                          Edit
                        </button>
                        <button
                          type="button"
                          onClick={() => void handleToggleActive(product)}
                          className="inline-flex items-center justify-center gap-1 rounded-lg border border-pos-border bg-pos-panel py-1.5 text-xs font-bold text-pos-secondary"
                        >
                          {product.is_active ? (
                            <>
                              <Archive className="h-3.5 w-3.5" />
                              Hide
                            </>
                          ) : (
                            <>
                              <ArchiveRestore className="h-3.5 w-3.5 text-emerald-500" />
                              Restore
                            </>
                          )}
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>

              {/* Tablet & Desktop Table (>= 768px) */}
              <div className="hidden overflow-x-auto md:block">
                <table className="w-full border-collapse text-left text-sm">
                  <thead className="border-b border-pos-border bg-pos-panel text-[11px] font-bold uppercase tracking-wider text-pos-muted">
                    <tr>
                      <th className="px-4 py-3">
                        <button
                          type="button"
                          onClick={() => toggleSort('name')}
                          className="inline-flex items-center gap-1 hover:text-pos-text"
                        >
                          Product / Barcode
                          <ArrowUpDown className="h-3 w-3" />
                        </button>
                      </th>
                      <th className="px-3 py-3">
                        <button
                          type="button"
                          onClick={() => toggleSort('category')}
                          className="inline-flex items-center gap-1 hover:text-pos-text"
                        >
                          Category
                          <ArrowUpDown className="h-3 w-3" />
                        </button>
                      </th>
                      <th className="px-3 py-3 text-right">Cost</th>
                      <th className="px-3 py-3 text-right">
                        <button
                          type="button"
                          onClick={() => toggleSort('sale_price')}
                          className="inline-flex items-center gap-1 hover:text-pos-text"
                        >
                          Sale Price
                          <ArrowUpDown className="h-3 w-3" />
                        </button>
                      </th>
                      <th className="px-3 py-3 text-right">Margin</th>
                      <th className="px-3 py-3 text-center">GST</th>
                      <th className="px-3 py-3 text-right">
                        <button
                          type="button"
                          onClick={() => toggleSort('stock_qty')}
                          className="inline-flex items-center gap-1 hover:text-pos-text"
                        >
                          Stock
                          <ArrowUpDown className="h-3 w-3" />
                        </button>
                      </th>
                      <th className="px-4 py-3 text-right">Actions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-pos-border/60">
                    {filteredProducts.map((product) => {
                      const profit = product.sale_price - product.cost_price;
                      const margin =
                        product.sale_price > 0
                          ? (profit / product.sale_price) * 100
                          : 0;
                      const isLow =
                        product.is_active &&
                        product.stock_qty > 0 &&
                        product.stock_qty <= LOW_STOCK_THRESHOLD;
                      const isOut = product.is_active && product.stock_qty <= 0;

                      return (
                        <tr
                          key={product.id}
                          className={`transition hover:bg-pos-panel/60 ${
                            !product.is_active ? 'opacity-55' : ''
                          }`}
                        >
                          <td className="px-4 py-2.5">
                            <div className="flex items-center gap-2 font-semibold text-pos-text">
                              <span>{product.name}</span>
                              {!product.is_active && (
                                <span className="rounded bg-pos-chip px-1.5 py-0.5 text-[10px] font-bold uppercase text-pos-muted">
                                  Inactive
                                </span>
                              )}
                            </div>
                            <div className="font-mono text-[11px] text-pos-muted">
                              {product.barcode}
                            </div>
                          </td>
                          <td className="px-3 py-2.5 text-xs text-pos-secondary">
                            {product.category}
                          </td>
                          <td className="px-3 py-2.5 text-right font-mono text-xs text-pos-muted">
                            {product.cost_price.toFixed(2)}
                          </td>
                          <td className="px-3 py-2.5 text-right font-mono font-bold text-pos-text">
                            {product.sale_price.toFixed(2)}
                          </td>
                          <td className="px-3 py-2.5 text-right font-mono text-xs">
                            <span
                              className={
                                profit >= 0
                                  ? 'text-emerald-600 dark:text-emerald-400'
                                  : 'text-red-500'
                              }
                            >
                              {margin.toFixed(1)}%
                            </span>
                          </td>
                          <td className="px-3 py-2.5 text-center">
                            <span
                              className={`rounded px-1.5 py-0.5 text-[10px] font-bold ${
                                product.tax_rate > 0
                                  ? 'bg-sky-500/15 text-sky-700 dark:text-sky-300'
                                  : 'bg-pos-chip text-pos-muted'
                              }`}
                            >
                              {product.tax_rate > 0 ? `${product.tax_rate}%` : 'Exempt'}
                            </span>
                          </td>
                          <td className="px-3 py-2.5 text-right">
                            <span
                              className={`inline-block rounded-md px-2 py-0.5 font-mono text-xs font-bold ${
                                isOut
                                  ? 'bg-red-500/15 text-red-700 dark:text-red-300'
                                  : isLow
                                    ? 'bg-amber-500/15 text-amber-700 dark:text-amber-300'
                                    : 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300'
                              }`}
                            >
                              {product.stock_qty}
                            </span>
                          </td>
                          <td className="px-4 py-2.5">
                            <div className="flex items-center justify-end gap-1.5">
                              <button
                                type="button"
                                onClick={() => openStockModal(product)}
                                className="inline-flex items-center gap-1 rounded-lg border border-pos-border bg-pos-panel px-2.5 py-1.5 text-[11px] font-bold text-pos-text transition hover:bg-pos-hover"
                                title="Quick adjust stock"
                              >
                                <PackagePlus className="h-3.5 w-3.5 text-sky-500" />
                                <span>± Stock</span>
                              </button>
                              <button
                                type="button"
                                onClick={() => openEditModal(product)}
                                className="rounded-lg border border-pos-border bg-pos-panel p-1.5 text-amber-500 transition hover:bg-pos-hover"
                                title="Edit product"
                                aria-label={`Edit ${product.name}`}
                              >
                                <Edit3 className="h-3.5 w-3.5" />
                              </button>
                              <button
                                type="button"
                                onClick={() => void handleToggleActive(product)}
                                className="rounded-lg border border-pos-border bg-pos-panel p-1.5 text-pos-muted transition hover:bg-pos-hover hover:text-pos-text"
                                title={
                                  product.is_active
                                    ? 'Deactivate (hide from billing)'
                                    : 'Restore to billing'
                                }
                                aria-label={
                                  product.is_active
                                    ? `Deactivate ${product.name}`
                                    : `Restore ${product.name}`
                                }
                              >
                                {product.is_active ? (
                                  <Archive className="h-3.5 w-3.5" />
                                ) : (
                                  <ArchiveRestore className="h-3.5 w-3.5 text-emerald-500" />
                                )}
                              </button>
                            </div>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </>
          )}
        </div>
      </div>

      {/* ── Add / Edit Product Modal ─────────────────────────────────────── */}
      {isProductModalOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-3 backdrop-blur-sm sm:p-4"
          role="dialog"
          aria-modal="true"
        >
          <form
            onSubmit={(e) => void handleSaveProduct(e)}
            className="flex max-h-[94dvh] w-full max-w-lg flex-col overflow-hidden rounded-2xl border border-pos-border bg-pos-surface shadow-2xl"
          >
            <div className="flex shrink-0 items-center justify-between border-b border-pos-border bg-pos-panel px-5 py-3.5">
              <h2 className="text-base font-extrabold text-pos-text">
                {editingProduct ? 'Edit Product' : 'Add New Product'}
              </h2>
              <button
                type="button"
                onClick={() => setIsProductModalOpen(false)}
                className="rounded-lg p-1.5 text-pos-muted hover:bg-pos-hover hover:text-pos-text"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <div className="grid gap-3.5 overflow-y-auto p-5 text-sm">
              {formError && (
                <div className="flex items-center gap-2 rounded-xl border border-red-500/40 bg-red-500/15 px-3 py-2 text-xs font-semibold text-red-700 dark:text-red-300">
                  <AlertTriangle className="h-4 w-4 shrink-0" />
                  <span>{formError}</span>
                </div>
              )}

              <div>
                <label className="mb-1 block text-xs font-bold text-pos-secondary">
                  Barcode (EAN-13 / SKU) *
                </label>
                <div className="flex gap-2">
                  <input
                    required
                    type="text"
                    value={form.barcode}
                    onChange={(e) => setForm({ ...form, barcode: e.target.value })}
                    placeholder="8961001009999"
                    className="min-w-0 flex-1 rounded-xl border border-pos-border bg-pos-panel px-3 py-2.5 font-mono text-sm font-semibold text-pos-text outline-none focus:border-emerald-500"
                  />
                  <button
                    type="button"
                    onClick={() =>
                      setForm({ ...form, barcode: generateEan13Barcode() })
                    }
                    className="inline-flex shrink-0 items-center gap-1.5 rounded-xl border border-pos-border bg-pos-panel px-3 py-2 text-xs font-bold text-pos-text hover:bg-pos-hover"
                    title="Generate random Pakistan EAN-13 barcode"
                  >
                    <Sparkles className="h-3.5 w-3.5 text-amber-500" />
                    Generate
                  </button>
                </div>
              </div>

              <div>
                <label className="mb-1 block text-xs font-bold text-pos-secondary">
                  Product Name *
                </label>
                <input
                  required
                  type="text"
                  value={form.name}
                  onChange={(e) => setForm({ ...form, name: e.target.value })}
                  placeholder="e.g., Tapal Danedar Tea 900g"
                  className="w-full rounded-xl border border-pos-border bg-pos-panel px-3 py-2.5 text-sm font-semibold text-pos-text outline-none focus:border-emerald-500"
                />
              </div>

              <div>
                <label className="mb-1 block text-xs font-bold text-pos-secondary">
                  Category
                </label>
                <input
                  type="text"
                  list="velo-categories-list"
                  value={form.category}
                  onChange={(e) => setForm({ ...form, category: e.target.value })}
                  placeholder="Select or type a category"
                  className="w-full rounded-xl border border-pos-border bg-pos-panel px-3 py-2.5 text-sm text-pos-text outline-none focus:border-emerald-500"
                />
                <datalist id="velo-categories-list">
                  {existingCategories.map((cat) => (
                    <option key={cat} value={cat} />
                  ))}
                </datalist>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="mb-1 block text-xs font-bold text-pos-secondary">
                    Cost Price (PKR)
                  </label>
                  <input
                    type="number"
                    min={0}
                    step="0.01"
                    value={form.cost_price}
                    onChange={(e) =>
                      setForm({ ...form, cost_price: e.target.value })
                    }
                    placeholder="0.00"
                    className="w-full rounded-xl border border-pos-border bg-pos-panel px-3 py-2.5 font-mono text-sm font-bold text-pos-text outline-none focus:border-emerald-500"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-bold text-pos-secondary">
                    Sale Price (PKR) *
                  </label>
                  <input
                    required
                    type="number"
                    min={0.01}
                    step="0.01"
                    value={form.sale_price}
                    onChange={(e) =>
                      setForm({ ...form, sale_price: e.target.value })
                    }
                    placeholder="0.00"
                    className="w-full rounded-xl border border-pos-border bg-pos-panel px-3 py-2.5 font-mono text-sm font-bold text-emerald-600 outline-none focus:border-emerald-500 dark:text-emerald-400"
                  />
                </div>
              </div>

              {/* Live Margin Preview */}
              {formSale > 0 && (
                <div className="flex items-center justify-between rounded-xl border border-pos-border bg-pos-panel px-3.5 py-2 text-xs">
                  <span className="text-pos-muted">Unit Profit / Margin</span>
                  <span
                    className={`font-mono font-bold ${
                      unitProfit >= 0
                        ? 'text-emerald-600 dark:text-emerald-400'
                        : 'text-red-500'
                    }`}
                  >
                    {formatPKR(unitProfit)} ({marginPct.toFixed(1)}%)
                  </span>
                </div>
              )}

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="mb-1 block text-xs font-bold text-pos-secondary">
                    GST Tax Rate (%)
                  </label>
                  <div className="flex gap-1.5">
                    <input
                      type="number"
                      min={0}
                      max={100}
                      step="0.1"
                      value={form.tax_rate}
                      onChange={(e) =>
                        setForm({ ...form, tax_rate: e.target.value })
                      }
                      className="min-w-0 flex-1 rounded-xl border border-pos-border bg-pos-panel px-3 py-2.5 font-mono text-sm font-bold text-pos-text outline-none focus:border-emerald-500"
                    />
                    {['0', '18'].map((rate) => (
                      <button
                        key={rate}
                        type="button"
                        onClick={() => setForm({ ...form, tax_rate: rate })}
                        className={`rounded-xl border px-2.5 text-xs font-bold ${
                          form.tax_rate === rate
                            ? 'border-sky-500 bg-sky-500/20 text-sky-700 dark:text-sky-300'
                            : 'border-pos-border bg-pos-panel text-pos-secondary'
                        }`}
                      >
                        {rate}%
                      </button>
                    ))}
                  </div>
                </div>
                <div>
                  <label className="mb-1 block text-xs font-bold text-pos-secondary">
                    Stock Quantity
                  </label>
                  <input
                    type="number"
                    min={0}
                    step={1}
                    value={form.stock_qty}
                    onChange={(e) =>
                      setForm({ ...form, stock_qty: e.target.value })
                    }
                    className="w-full rounded-xl border border-pos-border bg-pos-panel px-3 py-2.5 font-mono text-sm font-bold text-pos-text outline-none focus:border-emerald-500"
                  />
                </div>
              </div>

              <label className="flex cursor-pointer items-center gap-2.5 rounded-xl border border-pos-border bg-pos-panel px-3.5 py-2.5 text-xs font-semibold text-pos-text">
                <input
                  type="checkbox"
                  checked={form.is_active}
                  onChange={(e) =>
                    setForm({ ...form, is_active: e.target.checked })
                  }
                  className="h-4 w-4 accent-emerald-500"
                />
                <span>Active (visible on the Billing terminal)</span>
              </label>
            </div>

            <div className="flex shrink-0 items-center justify-end gap-2 border-t border-pos-border bg-pos-panel px-5 py-3.5">
              <button
                type="button"
                onClick={() => setIsProductModalOpen(false)}
                className="rounded-xl border border-pos-border bg-pos-surface px-4 py-2.5 text-xs font-bold text-pos-text hover:bg-pos-hover"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={savingProduct}
                className="rounded-xl bg-emerald-500 px-5 py-2.5 text-xs font-black text-slate-950 transition hover:bg-emerald-400 disabled:opacity-50"
              >
                {savingProduct
                  ? 'Saving...'
                  : editingProduct
                    ? 'Save Changes'
                    : 'Create Product'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* ── Quick Stock Adjustment Modal ─────────────────────────────────── */}
      {stockTarget && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-3 backdrop-blur-sm sm:p-4"
          role="dialog"
          aria-modal="true"
        >
          <form
            onSubmit={(e) => void handleConfirmStockAdjust(e)}
            className="w-full max-w-md overflow-hidden rounded-2xl border border-pos-border bg-pos-surface shadow-2xl"
          >
            <div className="flex items-center justify-between border-b border-pos-border bg-pos-panel px-5 py-3.5">
              <div className="min-w-0">
                <h2 className="text-base font-extrabold text-pos-text">
                  Adjust Stock
                </h2>
                <p className="truncate text-xs text-pos-muted">{stockTarget.name}</p>
              </div>
              <button
                type="button"
                onClick={() => setStockTarget(null)}
                className="rounded-lg p-1.5 text-pos-muted hover:bg-pos-hover hover:text-pos-text"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <div className="space-y-4 p-5">
              {stockError && (
                <div className="flex items-center gap-2 rounded-xl border border-red-500/40 bg-red-500/15 px-3 py-2 text-xs font-semibold text-red-700 dark:text-red-300">
                  <AlertTriangle className="h-4 w-4 shrink-0" />
                  <span>{stockError}</span>
                </div>
              )}

              <div className="grid grid-cols-3 gap-1.5 rounded-xl border border-pos-border bg-pos-panel p-1">
                {(
                  [
                    { key: 'ADD', label: '+ Restock' },
                    { key: 'REMOVE', label: '− Deduct' },
                    { key: 'SET', label: '= Set Exact' },
                  ] as Array<{ key: StockMode; label: string }>
                ).map((mode) => (
                  <button
                    key={mode.key}
                    type="button"
                    onClick={() => {
                      setStockMode(mode.key);
                      setStockError(null);
                    }}
                    className={`rounded-lg py-2 text-xs font-bold transition ${
                      stockMode === mode.key
                        ? 'bg-emerald-500 text-slate-950'
                        : 'text-pos-secondary hover:bg-pos-hover'
                    }`}
                  >
                    {mode.label}
                  </button>
                ))}
              </div>

              <div>
                <label className="mb-1.5 block text-xs font-bold text-pos-secondary">
                  Quantity
                </label>
                <input
                  type="number"
                  min={0}
                  step={1}
                  autoFocus
                  value={stockAmount}
                  onChange={(e) => {
                    setStockAmount(e.target.value);
                    setStockError(null);
                  }}
                  className="w-full rounded-xl border-2 border-pos-border bg-pos-panel px-4 py-3 text-right font-mono text-2xl font-black text-pos-text outline-none focus:border-emerald-500"
                />
                <div className="mt-2 grid grid-cols-4 gap-2">
                  {[6, 12, 24, 50].map((preset) => (
                    <button
                      key={preset}
                      type="button"
                      onClick={() => {
                        setStockAmount(String(preset));
                        setStockError(null);
                      }}
                      className="rounded-lg border border-pos-border bg-pos-panel py-1.5 font-mono text-xs font-bold text-pos-text hover:bg-pos-hover"
                    >
                      {preset}
                    </button>
                  ))}
                </div>
              </div>

              <div className="flex items-center justify-between rounded-xl border border-pos-border bg-pos-panel px-4 py-3 text-xs">
                <div>
                  <span className="text-pos-muted">Current: </span>
                  <span className="font-mono font-bold text-pos-text">
                    {stockTarget.stock_qty}
                  </span>
                </div>
                <div className="text-pos-muted">→</div>
                <div>
                  <span className="text-pos-muted">New Stock: </span>
                  <span
                    className={`font-mono text-base font-black ${
                      computedNextStock < 0
                        ? 'text-red-500'
                        : 'text-emerald-600 dark:text-emerald-400'
                    }`}
                  >
                    {computedNextStock}
                  </span>
                </div>
              </div>
            </div>

            <div className="flex items-center justify-end gap-2 border-t border-pos-border bg-pos-panel px-5 py-3.5">
              <button
                type="button"
                onClick={() => setStockTarget(null)}
                className="rounded-xl border border-pos-border bg-pos-surface px-4 py-2.5 text-xs font-bold text-pos-text hover:bg-pos-hover"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={savingStock || computedNextStock < 0}
                className="rounded-xl bg-emerald-500 px-5 py-2.5 text-xs font-black text-slate-950 hover:bg-emerald-400 disabled:opacity-50"
              >
                {savingStock ? 'Updating...' : 'Apply Stock Change'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* ── Bulk CSV Import Modal ────────────────────────────────────────── */}
      {isImportOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-3 backdrop-blur-sm sm:p-4"
          role="dialog"
          aria-modal="true"
        >
          <div className="flex max-h-[92dvh] w-full max-w-2xl flex-col overflow-hidden rounded-2xl border border-pos-border bg-pos-surface shadow-2xl">
            <div className="flex shrink-0 items-center justify-between border-b border-pos-border bg-pos-panel px-5 py-3.5">
              <div className="flex items-center gap-2">
                <FileSpreadsheet className="h-5 w-5 text-sky-500" />
                <div>
                  <h2 className="text-base font-extrabold text-pos-text">
                    Bulk CSV Import
                  </h2>
                  <p className="text-[11px] text-pos-muted">
                    Load hundreds of products at once (duplicates are safely skipped)
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setIsImportOpen(false)}
                className="rounded-lg p-1.5 text-pos-muted hover:bg-pos-hover hover:text-pos-text"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <div className="flex-1 space-y-4 overflow-y-auto p-5">
              <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-dashed border-pos-border bg-pos-panel p-4">
                <div className="text-xs text-pos-secondary">
                  <div className="font-bold text-pos-text">Required columns</div>
                  <div className="mt-0.5 font-mono text-[10.5px] text-pos-muted">
                    barcode, name, category, cost_price, sale_price, tax_rate, stock_qty
                  </div>
                </div>
                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    onClick={downloadSampleProductsCsv}
                    className="inline-flex items-center gap-1.5 rounded-xl border border-pos-border bg-pos-surface px-3 py-2 text-xs font-bold text-pos-text hover:bg-pos-hover"
                  >
                    <Download className="h-3.5 w-3.5" />
                    Sample CSV
                  </button>
                  <button
                    type="button"
                    onClick={() => fileInputRef.current?.click()}
                    className="inline-flex items-center gap-1.5 rounded-xl bg-sky-500 px-3.5 py-2 text-xs font-bold text-slate-950 hover:bg-sky-400"
                  >
                    <Upload className="h-3.5 w-3.5" />
                    Choose CSV File
                  </button>
                  <input
                    ref={fileInputRef}
                    type="file"
                    accept=".csv,text/csv"
                    onChange={(e) => void handleCsvFileSelected(e)}
                    className="hidden"
                  />
                </div>
              </div>

              {csvHeaderError && (
                <div className="flex items-center gap-2 rounded-xl border border-red-500/40 bg-red-500/15 px-3 py-2 text-xs font-semibold text-red-700 dark:text-red-300">
                  <AlertTriangle className="h-4 w-4 shrink-0" />
                  <span>{csvHeaderError}</span>
                </div>
              )}

              {importResult && (
                <div className="rounded-xl border border-emerald-500/40 bg-emerald-500/15 px-4 py-3 text-xs text-emerald-700 dark:text-emerald-300">
                  <div className="font-bold">Import Complete</div>
                  <div className="mt-0.5">
                    Inserted: <strong>{importResult.inserted}</strong> • Skipped
                    duplicates: <strong>{importResult.skippedDuplicates}</strong> •
                    Errors: <strong>{importResult.errors.length}</strong>
                  </div>
                </div>
              )}

              {parsedRows.length > 0 && (
                <>
                  <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                    <span className="font-semibold text-pos-secondary">
                      File: <span className="font-mono text-pos-text">{csvFileName}</span>
                    </span>
                    <div className="flex gap-2 font-bold">
                      <span className="rounded bg-emerald-500/15 px-2 py-0.5 text-emerald-700 dark:text-emerald-300">
                        {csvSummary.validNew.length} New
                      </span>
                      <span className="rounded bg-amber-500/15 px-2 py-0.5 text-amber-700 dark:text-amber-300">
                        {csvSummary.duplicateCount} Duplicate
                      </span>
                      <span className="rounded bg-red-500/15 px-2 py-0.5 text-red-700 dark:text-red-300">
                        {csvSummary.invalidCount} Invalid
                      </span>
                    </div>
                  </div>

                  <div className="max-h-56 overflow-auto rounded-xl border border-pos-border">
                    <table className="w-full border-collapse text-left text-xs">
                      <thead className="sticky top-0 bg-pos-panel text-[10px] font-bold uppercase text-pos-muted">
                        <tr>
                          <th className="px-3 py-2">Row</th>
                          <th className="px-3 py-2">Barcode / Name</th>
                          <th className="px-3 py-2 text-right">Sale</th>
                          <th className="px-3 py-2 text-right">Qty</th>
                          <th className="px-3 py-2 text-right">Status</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-pos-border/50">
                        {parsedRows.slice(0, 50).map((row) => {
                          const isDup =
                            row.data !== null &&
                            existingBarcodes.has(row.data.barcode);
                          return (
                            <tr key={row.rowNumber}>
                              <td className="px-3 py-1.5 font-mono text-pos-muted">
                                {row.rowNumber}
                              </td>
                              <td className="px-3 py-1.5">
                                {row.data ? (
                                  <div>
                                    <span className="font-semibold text-pos-text">
                                      {row.data.name}
                                    </span>
                                    <span className="ml-2 font-mono text-[10px] text-pos-muted">
                                      {row.data.barcode}
                                    </span>
                                  </div>
                                ) : (
                                  <span className="text-red-500">{row.error}</span>
                                )}
                              </td>
                              <td className="px-3 py-1.5 text-right font-mono">
                                {row.data ? row.data.sale_price.toFixed(2) : '—'}
                              </td>
                              <td className="px-3 py-1.5 text-right font-mono">
                                {row.data ? row.data.stock_qty : '—'}
                              </td>
                              <td className="px-3 py-1.5 text-right text-[10px] font-bold">
                                {!row.data ? (
                                  <span className="text-red-500">Invalid</span>
                                ) : isDup ? (
                                  <span className="text-amber-500">Skip (Dup)</span>
                                ) : (
                                  <span className="text-emerald-500">Ready</span>
                                )}
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                </>
              )}
            </div>

            <div className="flex shrink-0 items-center justify-end gap-2 border-t border-pos-border bg-pos-panel px-5 py-3.5">
              <button
                type="button"
                onClick={() => setIsImportOpen(false)}
                className="rounded-xl border border-pos-border bg-pos-surface px-4 py-2.5 text-xs font-bold text-pos-text hover:bg-pos-hover"
              >
                Close
              </button>
              <button
                type="button"
                disabled={importing || csvSummary.validNew.length === 0}
                onClick={() => void handleRunCsvImport()}
                className="rounded-xl bg-emerald-500 px-5 py-2.5 text-xs font-black text-slate-950 hover:bg-emerald-400 disabled:opacity-50"
              >
                {importing
                  ? 'Importing...'
                  : `Import ${csvSummary.validNew.length} Product(s)`}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ── Change Password Modal ────────────────────────────────────────── */}
      {isPasswordModalOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-3 backdrop-blur-sm sm:p-4"
          role="dialog"
          aria-modal="true"
        >
          <form
            onSubmit={(e) => void handleChangePassword(e)}
            className="w-full max-w-sm overflow-hidden rounded-2xl border border-pos-border bg-pos-surface shadow-2xl"
          >
            <div className="flex items-center justify-between border-b border-pos-border bg-pos-panel px-5 py-3.5">
              <div className="flex items-center gap-2">
                <KeyRound className="h-4 w-4 text-amber-500" />
                <h2 className="text-base font-extrabold text-pos-text">
                  Change Password
                </h2>
              </div>
              <button
                type="button"
                onClick={() => setIsPasswordModalOpen(false)}
                className="rounded-lg p-1.5 text-pos-muted hover:bg-pos-hover hover:text-pos-text"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <div className="space-y-3 p-5 text-sm">
              {pwdError && (
                <div className="flex items-center gap-2 rounded-xl border border-red-500/40 bg-red-500/15 px-3 py-2 text-xs font-semibold text-red-700 dark:text-red-300">
                  <AlertTriangle className="h-4 w-4 shrink-0" />
                  <span>{pwdError}</span>
                </div>
              )}

              <div>
                <label className="mb-1 block text-xs font-bold text-pos-secondary">
                  Current Password
                </label>
                <input
                  required
                  type="password"
                  value={currentPwd}
                  onChange={(e) => setCurrentPwd(e.target.value)}
                  className="w-full rounded-xl border border-pos-border bg-pos-panel px-3 py-2.5 text-sm text-pos-text outline-none focus:border-emerald-500"
                />
              </div>

              <div>
                <label className="mb-1 block text-xs font-bold text-pos-secondary">
                  New Password (min 6 chars)
                </label>
                <input
                  required
                  type="password"
                  minLength={6}
                  value={newPwd}
                  onChange={(e) => setNewPwd(e.target.value)}
                  className="w-full rounded-xl border border-pos-border bg-pos-panel px-3 py-2.5 text-sm text-pos-text outline-none focus:border-emerald-500"
                />
              </div>

              <div>
                <label className="mb-1 block text-xs font-bold text-pos-secondary">
                  Confirm New Password
                </label>
                <input
                  required
                  type="password"
                  minLength={6}
                  value={confirmPwd}
                  onChange={(e) => setConfirmPwd(e.target.value)}
                  className="w-full rounded-xl border border-pos-border bg-pos-panel px-3 py-2.5 text-sm text-pos-text outline-none focus:border-emerald-500"
                />
              </div>
            </div>

            <div className="flex items-center justify-end gap-2 border-t border-pos-border bg-pos-panel px-5 py-3.5">
              <button
                type="button"
                onClick={() => setIsPasswordModalOpen(false)}
                className="rounded-xl border border-pos-border bg-pos-surface px-4 py-2 text-xs font-bold text-pos-text hover:bg-pos-hover"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={savingPwd}
                className="rounded-xl bg-emerald-500 px-5 py-2 text-xs font-black text-slate-950 hover:bg-emerald-400 disabled:opacity-50"
              >
                {savingPwd ? 'Saving...' : 'Update Password'}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
};
