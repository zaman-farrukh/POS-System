import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  Banknote,
  Calendar,
  CheckCircle2,
  Clock,
  CreditCard,
  FileBarChart2,
  Minus,
  Plus,
  Printer,
  ReceiptText,
  RefreshCw,
  RotateCcw,
  Search,
  Undo2,
  X,
} from 'lucide-react';
import { ReceiptPreviewModal } from '@/components/ReceiptPreviewModal';
import { roundCurrency } from '@/utils/calculations';
import { formatPKR, formatTimestamp } from '@/utils/format';
import {
  PAYMENT_METHODS,
  type CompletedSaleReceipt,
  type PaymentMethod,
  type SaleReturnRecord,
  type SaleSummaryRecord,
  type ShiftRecord,
  type ZReportSummary,
} from '@/types/pos';

type SubTab = 'invoices' | 'zreport' | 'shifts';
type DatePreset = 'TODAY' | '7DAYS' | 'ALL';

interface HistoryAndReportsProps {
  cashierName: string;
  onInventoryRestored: () => void;
}

function getLocalToday(): string {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(
    d.getDate()
  ).padStart(2, '0')}`;
}

function getDateDaysAgo(days: number): string {
  const d = new Date();
  d.setDate(d.getDate() - days);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(
    d.getDate()
  ).padStart(2, '0')}`;
}

export const HistoryAndReports: React.FC<HistoryAndReportsProps> = ({
  cashierName,
  onInventoryRestored,
}) => {
  const [subTab, setSubTab] = useState<SubTab>('invoices');
  const [toast, setToast] = useState<{
    type: 'success' | 'error';
    message: string;
  } | null>(null);

  // Invoices state
  const [salesList, setSalesList] = useState<SaleSummaryRecord[]>([]);
  const [loadingSales, setLoadingSales] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [methodFilter, setMethodFilter] = useState<PaymentMethod | 'ALL'>('ALL');
  const [datePreset, setDatePreset] = useState<DatePreset>('ALL');
  const [previewReceipt, setPreviewReceipt] =
    useState<CompletedSaleReceipt | null>(null);

  // Return modal state
  const [returnReceipt, setReturnReceipt] =
    useState<CompletedSaleReceipt | null>(null);
  const [existingReturns, setExistingReturns] = useState<SaleReturnRecord[]>([]);
  const [returnQtyMap, setReturnQtyMap] = useState<Record<number, number>>({});
  const [refundMethod, setRefundMethod] = useState<PaymentMethod>('CASH');
  const [returnReason, setReturnReason] = useState('Customer Return');
  const [returnError, setReturnError] = useState<string | null>(null);
  const [submittingReturn, setSubmittingReturn] = useState(false);

  // Z-Report & Shift state
  const [reportDate, setReportDate] = useState(getLocalToday);
  const [zReport, setZReport] = useState<ZReportSummary | null>(null);
  const [currentShift, setCurrentShift] = useState<ShiftRecord | null>(null);
  const [pastShifts, setPastShifts] = useState<ShiftRecord[]>([]);
  const [openingCashInput, setOpeningCashInput] = useState('5000');
  const [closingCashInput, setClosingCashInput] = useState('');
  const [closingNotes, setClosingNotes] = useState('');
  const [shiftError, setShiftError] = useState<string | null>(null);
  const [shiftBusy, setShiftBusy] = useState(false);

  const loadSales = useCallback(async () => {
    setLoadingSales(true);
    try {
      const today = getLocalToday();
      const dateFrom =
        datePreset === 'TODAY'
          ? today
          : datePreset === '7DAYS'
            ? getDateDaysAgo(6)
            : undefined;
      const list = await window.posAPI.sales.search({
        query: searchQuery,
        payment_method: methodFilter,
        date_from: dateFrom,
        date_to: datePreset === 'ALL' ? undefined : today,
        limit: 200,
      });
      setSalesList(list);
    } catch (err) {
      setToast({
        type: 'error',
        message: err instanceof Error ? err.message : 'Failed to load sales history.',
      });
    } finally {
      setLoadingSales(false);
    }
  }, [datePreset, methodFilter, searchQuery]);

  const loadReportAndShifts = useCallback(async () => {
    try {
      const [report, openShift, shiftList] = await Promise.all([
        window.posAPI.reports.getZReport(reportDate),
        window.posAPI.shifts.getCurrent(),
        window.posAPI.shifts.listRecent(30),
      ]);
      setZReport(report);
      setCurrentShift(openShift);
      setPastShifts(shiftList);
    } catch (err) {
      setToast({
        type: 'error',
        message: err instanceof Error ? err.message : 'Failed to load Z-Report.',
      });
    }
  }, [reportDate]);

  useEffect(() => {
    void loadSales();
  }, [loadSales]);

  useEffect(() => {
    void loadReportAndShifts();
  }, [loadReportAndShifts]);

  useEffect(() => {
    if (!toast) return;
    const id = window.setTimeout(() => setToast(null), 4000);
    return () => window.clearTimeout(id);
  }, [toast]);

  const handleOpenReprint = async (saleId: number) => {
    try {
      const full = await window.posAPI.sales.getById(saleId);
      if (full) setPreviewReceipt(full);
    } catch (err) {
      setToast({
        type: 'error',
        message: err instanceof Error ? err.message : 'Failed to load invoice.',
      });
    }
  };

  const handleOpenReturnModal = async (saleId: number) => {
    setReturnError(null);
    try {
      const [full, returns] = await Promise.all([
        window.posAPI.sales.getById(saleId),
        window.posAPI.sales.getReturnsBySaleId(saleId),
      ]);
      if (!full) {
        setToast({ type: 'error', message: 'Invoice not found.' });
        return;
      }
      setReturnReceipt(full);
      setExistingReturns(returns);
      setReturnQtyMap({});
      setRefundMethod(full.sale.payment_method);
      setReturnReason('Customer Return');
    } catch (err) {
      setToast({
        type: 'error',
        message: err instanceof Error ? err.message : 'Failed to load return details.',
      });
    }
  };

  const returnedByLineId = useMemo(() => {
    const map = new Map<number, number>();
    for (const r of existingReturns) {
      for (const item of r.items) {
        map.set(item.sale_item_id, (map.get(item.sale_item_id) ?? 0) + item.qty);
      }
    }
    return map;
  }, [existingReturns]);

  const pendingRefundTotal = useMemo(() => {
    if (!returnReceipt) return 0;
    let total = 0;
    for (const line of returnReceipt.items) {
      const reqQty = returnQtyMap[line.id] ?? 0;
      if (reqQty <= 0) continue;
      const prevQty = returnedByLineId.get(line.id) ?? 0;
      const remaining = line.qty - prevQty;
      const amt =
        reqQty === remaining && prevQty === 0
          ? line.line_total
          : roundCurrency((line.line_total / line.qty) * reqQty);
      total = roundCurrency(total + amt);
    }
    return total;
  }, [returnQtyMap, returnReceipt, returnedByLineId]);

  const handleConfirmReturn = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!returnReceipt) return;
    setReturnError(null);

    const items = Object.entries(returnQtyMap)
      .map(([saleItemId, qty]) => ({
        sale_item_id: Number(saleItemId),
        qty: Math.floor(qty),
      }))
      .filter((entry) => entry.qty > 0);

    if (items.length === 0) {
      setReturnError('Select at least 1 unit to return.');
      return;
    }

    setSubmittingReturn(true);
    try {
      const created = await window.posAPI.sales.createReturn({
        sale_id: returnReceipt.sale.id,
        refund_method: refundMethod,
        reason: returnReason,
        items,
      });
      setReturnReceipt(null);
      setToast({
        type: 'success',
        message: `Return ${created.return_number} saved — refunded ${formatPKR(
          created.refund_total
        )} and stock restored.`,
      });
      await Promise.all([loadSales(), loadReportAndShifts()]);
      onInventoryRestored();
    } catch (err) {
      setReturnError(err instanceof Error ? err.message : 'Return failed.');
    } finally {
      setSubmittingReturn(false);
    }
  };

  const handleOpenShift = async (e: React.FormEvent) => {
    e.preventDefault();
    setShiftError(null);
    setShiftBusy(true);
    try {
      const cash = Number.parseFloat(openingCashInput) || 0;
      const shift = await window.posAPI.shifts.open(cash, cashierName);
      setCurrentShift(shift);
      setClosingCashInput('');
      setClosingNotes('');
      setToast({
        type: 'success',
        message: `Shift #${shift.id} opened with ${formatPKR(shift.opening_cash)} float.`,
      });
      await loadReportAndShifts();
    } catch (err) {
      setShiftError(err instanceof Error ? err.message : 'Failed to open shift.');
    } finally {
      setShiftBusy(false);
    }
  };

  const handleCloseShift = async (e: React.FormEvent) => {
    e.preventDefault();
    setShiftError(null);
    if (closingCashInput.trim() === '') {
      setShiftError('Enter the counted cash in drawer before closing the shift.');
      return;
    }
    setShiftBusy(true);
    try {
      const actual = Number.parseFloat(closingCashInput) || 0;
      const closed = await window.posAPI.shifts.close(actual, closingNotes);
      setCurrentShift(null);
      setClosingCashInput('');
      setClosingNotes('');
      setToast({
        type: 'success',
        message: `Shift #${closed.id} closed — diff: ${formatPKR(
          closed.cash_difference ?? 0
        )}.`,
      });
      await loadReportAndShifts();
    } catch (err) {
      setShiftError(err instanceof Error ? err.message : 'Failed to close shift.');
    } finally {
      setShiftBusy(false);
    }
  };

  const maxPaymentBar = useMemo(() => {
    if (!zReport) return 1;
    return Math.max(
      1,
      ...zReport.by_payment_method.map((m) => m.net_total)
    );
  }, [zReport]);

  return (
    <div className="flex min-h-0 flex-1 flex-col overflow-hidden bg-pos-bg">
      {/* Toast */}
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
          <button type="button" onClick={() => setToast(null)}>
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      )}

      {/* Sub-navigation bar */}
      <div className="flex shrink-0 flex-wrap items-center justify-between gap-2 border-b border-pos-border bg-pos-panel px-3 py-2 sm:px-5">
        <div className="flex gap-1.5">
          {(
            [
              { key: 'invoices', label: 'Invoices & Returns', icon: ReceiptText },
              { key: 'zreport', label: 'Daily Z-Report & Shift', icon: FileBarChart2 },
              { key: 'shifts', label: 'Past Shifts', icon: Clock },
            ] as const
          ).map((tab) => {
            const Icon = tab.icon;
            const active = subTab === tab.key;
            return (
              <button
                key={tab.key}
                type="button"
                onClick={() => setSubTab(tab.key)}
                className={`inline-flex items-center gap-1.5 rounded-xl px-3 py-2 text-xs font-bold transition ${
                  active
                    ? 'bg-emerald-500 text-slate-950 shadow-sm'
                    : 'border border-pos-border/60 bg-pos-surface text-pos-secondary hover:bg-pos-hover'
                }`}
              >
                <Icon className="h-3.5 w-3.5" />
                <span>{tab.label}</span>
              </button>
            );
          })}
        </div>

        <button
          type="button"
          onClick={() => {
            void loadSales();
            void loadReportAndShifts();
          }}
          className="inline-flex items-center gap-1.5 rounded-xl border border-pos-border bg-pos-surface px-3 py-2 text-xs font-bold text-pos-text hover:bg-pos-hover"
        >
          <RefreshCw
            className={`h-3.5 w-3.5 ${loadingSales ? 'animate-spin' : ''}`}
          />
          <span className="hidden sm:inline">Refresh</span>
        </button>
      </div>

      {/* Main Scrollable Content */}
      <div className="flex-1 overflow-y-auto p-3 sm:p-4 lg:p-5">
        {/* ── SUB-TAB 1: INVOICES & RETURNS ────────────────────────────────── */}
        {subTab === 'invoices' && (
          <div className="space-y-3">
            {/* Search & Filters */}
            <div className="flex flex-col gap-2.5 rounded-xl border border-pos-border bg-pos-surface p-3 shadow-sm md:flex-row md:items-center md:justify-between">
              <div className="relative flex-1 md:max-w-sm">
                <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-pos-muted" />
                <input
                  type="text"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Search invoice # (e.g. INV-2026...)"
                  className="w-full rounded-xl border border-pos-border bg-pos-panel py-2 pl-9 pr-3 text-sm font-mono font-medium text-pos-text placeholder-pos-muted outline-none focus:border-emerald-500"
                />
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <div className="flex gap-1 rounded-lg border border-pos-border bg-pos-panel p-0.5 text-[11px] font-bold">
                  {(
                    [
                      { key: 'TODAY', label: 'Today' },
                      { key: '7DAYS', label: '7 Days' },
                      { key: 'ALL', label: 'All' },
                    ] as const
                  ).map((d) => (
                    <button
                      key={d.key}
                      type="button"
                      onClick={() => setDatePreset(d.key)}
                      className={`rounded-md px-2.5 py-1 transition ${
                        datePreset === d.key
                          ? 'bg-emerald-500 text-slate-950'
                          : 'text-pos-secondary hover:bg-pos-hover'
                      }`}
                    >
                      {d.label}
                    </button>
                  ))}
                </div>

                <select
                  value={methodFilter}
                  onChange={(e) =>
                    setMethodFilter(e.target.value as PaymentMethod | 'ALL')
                  }
                  className="rounded-lg border border-pos-border bg-pos-panel px-2.5 py-1.5 text-xs font-bold text-pos-text outline-none focus:border-emerald-500"
                >
                  <option value="ALL">All Payments</option>
                  {PAYMENT_METHODS.map((m) => (
                    <option key={m} value={m}>
                      {m}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            {/* Invoices List */}
            <div className="overflow-hidden rounded-xl border border-pos-border bg-pos-surface shadow-sm">
              {salesList.length === 0 ? (
                <div className="py-16 text-center text-sm text-pos-muted">
                  No invoices found for the selected filter.
                </div>
              ) : (
                <>
                  {/* Phone cards */}
                  <div className="divide-y divide-pos-border/60 md:hidden">
                    {salesList.map((sale) => (
                      <div key={sale.id} className="space-y-2 p-3">
                        <div className="flex items-start justify-between gap-2">
                          <div>
                            <div className="font-mono text-sm font-black text-pos-text">
                              {sale.invoice_number}
                            </div>
                            <div className="text-[11px] text-pos-muted">
                              {formatTimestamp(sale.created_at)}
                            </div>
                          </div>
                          <div className="text-right">
                            <div className="font-mono text-sm font-extrabold text-emerald-600 dark:text-emerald-400">
                              {formatPKR(sale.grand_total)}
                            </div>
                            <span className="rounded bg-pos-chip px-1.5 py-0.5 text-[10px] font-bold text-pos-secondary">
                              {sale.payment_method}
                            </span>
                          </div>
                        </div>

                        {sale.refunded_total > 0 && (
                          <div className="text-[11px] font-semibold text-amber-600 dark:text-amber-400">
                            Returned: -{formatPKR(sale.refunded_total)} (
                            {sale.return_status})
                          </div>
                        )}

                        <div className="grid grid-cols-2 gap-2">
                          <button
                            type="button"
                            onClick={() => void handleOpenReprint(sale.id)}
                            className="inline-flex items-center justify-center gap-1.5 rounded-lg border border-pos-border bg-pos-panel py-2 text-xs font-bold text-pos-text"
                          >
                            <Printer className="h-3.5 w-3.5 text-amber-500" />
                            Receipt
                          </button>
                          <button
                            type="button"
                            disabled={sale.return_status === 'FULL'}
                            onClick={() => void handleOpenReturnModal(sale.id)}
                            className="inline-flex items-center justify-center gap-1.5 rounded-lg border border-pos-border bg-pos-panel py-2 text-xs font-bold text-pos-text disabled:opacity-40"
                          >
                            <Undo2 className="h-3.5 w-3.5 text-sky-500" />
                            Return
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>

                  {/* Tablet & Desktop table */}
                  <div className="hidden overflow-x-auto md:block">
                    <table className="w-full border-collapse text-left text-sm">
                      <thead className="border-b border-pos-border bg-pos-panel text-[11px] font-bold uppercase tracking-wider text-pos-muted">
                        <tr>
                          <th className="px-4 py-3">Invoice #</th>
                          <th className="px-3 py-3">Date / Time</th>
                          <th className="px-3 py-3">Payment</th>
                          <th className="px-3 py-3 text-right">GST</th>
                          <th className="px-3 py-3 text-right">Total</th>
                          <th className="px-3 py-3 text-center">Status</th>
                          <th className="px-4 py-3 text-right">Actions</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-pos-border/60">
                        {salesList.map((sale) => (
                          <tr
                            key={sale.id}
                            className="transition hover:bg-pos-panel/60"
                          >
                            <td className="px-4 py-2.5 font-mono text-xs font-bold text-pos-text">
                              {sale.invoice_number}
                            </td>
                            <td className="px-3 py-2.5 text-xs text-pos-secondary">
                              {formatTimestamp(sale.created_at)}
                            </td>
                            <td className="px-3 py-2.5">
                              <span className="rounded bg-pos-chip px-2 py-0.5 text-[10px] font-bold text-pos-secondary">
                                {sale.payment_method}
                              </span>
                            </td>
                            <td className="px-3 py-2.5 text-right font-mono text-xs text-pos-muted">
                              {sale.tax_total.toFixed(2)}
                            </td>
                            <td className="px-3 py-2.5 text-right">
                              <div className="font-mono font-bold text-pos-text">
                                {formatPKR(sale.grand_total)}
                              </div>
                              {sale.refunded_total > 0 && (
                                <div className="font-mono text-[10px] text-amber-600 dark:text-amber-400">
                                  -{formatPKR(sale.refunded_total)} returned
                                </div>
                              )}
                            </td>
                            <td className="px-3 py-2.5 text-center">
                              <span
                                className={`rounded-md px-2 py-0.5 text-[10px] font-bold ${
                                  sale.return_status === 'FULL'
                                    ? 'bg-red-500/15 text-red-700 dark:text-red-300'
                                    : sale.return_status === 'PARTIAL'
                                      ? 'bg-amber-500/15 text-amber-700 dark:text-amber-300'
                                      : 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300'
                                }`}
                              >
                                {sale.return_status === 'NONE'
                                  ? 'PAID'
                                  : sale.return_status === 'PARTIAL'
                                    ? 'PARTIAL REFUND'
                                    : 'REFUNDED'}
                              </span>
                            </td>
                            <td className="px-4 py-2.5">
                              <div className="flex items-center justify-end gap-1.5">
                                <button
                                  type="button"
                                  onClick={() => void handleOpenReprint(sale.id)}
                                  className="inline-flex items-center gap-1 rounded-lg border border-pos-border bg-pos-panel px-2.5 py-1.5 text-[11px] font-bold text-pos-text hover:bg-pos-hover"
                                >
                                  <Printer className="h-3.5 w-3.5 text-amber-500" />
                                  Reprint
                                </button>
                                <button
                                  type="button"
                                  disabled={sale.return_status === 'FULL'}
                                  onClick={() =>
                                    void handleOpenReturnModal(sale.id)
                                  }
                                  className="inline-flex items-center gap-1 rounded-lg border border-pos-border bg-pos-panel px-2.5 py-1.5 text-[11px] font-bold text-pos-text hover:bg-pos-hover disabled:opacity-40"
                                >
                                  <Undo2 className="h-3.5 w-3.5 text-sky-500" />
                                  Return
                                </button>
                              </div>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </>
              )}
            </div>
          </div>
        )}

        {/* ── SUB-TAB 2: DAILY Z-REPORT & SHIFT CONTROL ────────────────────── */}
        {subTab === 'zreport' && (
          <div className="space-y-4">
            {/* Report Date Bar */}
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-pos-border bg-pos-surface p-3 shadow-sm">
              <div className="flex items-center gap-2 text-sm font-bold text-pos-text">
                <Calendar className="h-4 w-4 text-emerald-500" />
                <span>Daily Z-Report Date:</span>
                <input
                  type="date"
                  value={reportDate}
                  onChange={(e) => setReportDate(e.target.value)}
                  className="rounded-lg border border-pos-border bg-pos-panel px-2.5 py-1.5 font-mono text-xs font-bold text-pos-text outline-none focus:border-emerald-500"
                />
              </div>
              <button
                type="button"
                onClick={() => window.print()}
                className="inline-flex items-center gap-1.5 rounded-xl border border-pos-border bg-pos-panel px-3.5 py-2 text-xs font-bold text-pos-text hover:bg-pos-hover"
              >
                <Printer className="h-3.5 w-3.5 text-amber-500" />
                Print Report
              </button>
            </div>

            {zReport && (
              <>
                {/* KPI Grid */}
                <div className="grid grid-cols-2 gap-2.5 lg:grid-cols-4 lg:gap-3">
                  <div className="rounded-xl border border-pos-border bg-pos-surface p-4 shadow-sm">
                    <div className="text-[11px] font-bold uppercase tracking-wider text-pos-muted">
                      Net Sales
                    </div>
                    <div className="mt-1.5 font-mono text-xl font-black text-emerald-600 dark:text-emerald-400">
                      {formatPKR(zReport.net_sales)}
                    </div>
                    <div className="mt-0.5 text-[11px] text-pos-muted">
                      {zReport.invoice_count} invoice(s)
                    </div>
                  </div>
                  <div className="rounded-xl border border-pos-border bg-pos-surface p-4 shadow-sm">
                    <div className="text-[11px] font-bold uppercase tracking-wider text-pos-muted">
                      Gross Sales
                    </div>
                    <div className="mt-1.5 font-mono text-xl font-black text-pos-text">
                      {formatPKR(zReport.gross_sales)}
                    </div>
                    <div className="mt-0.5 text-[11px] text-pos-muted">
                      Discounts: {formatPKR(zReport.discount_total)}
                    </div>
                  </div>
                  <div className="rounded-xl border border-pos-border bg-pos-surface p-4 shadow-sm">
                    <div className="text-[11px] font-bold uppercase tracking-wider text-pos-muted">
                      Returns / Refunds
                    </div>
                    <div className="mt-1.5 font-mono text-xl font-black text-amber-600 dark:text-amber-400">
                      {formatPKR(zReport.refunds_total)}
                    </div>
                    <div className="mt-0.5 text-[11px] text-pos-muted">
                      {zReport.return_count} return(s)
                    </div>
                  </div>
                  <div className="rounded-xl border border-pos-border bg-pos-surface p-4 shadow-sm">
                    <div className="text-[11px] font-bold uppercase tracking-wider text-pos-muted">
                      GST Collected
                    </div>
                    <div className="mt-1.5 font-mono text-xl font-black text-sky-600 dark:text-sky-400">
                      {formatPKR(zReport.tax_total)}
                    </div>
                    <div className="mt-0.5 text-[11px] text-pos-muted">
                      Cash Net: {formatPKR(zReport.net_cash_sales)}
                    </div>
                  </div>
                </div>

                {/* Payment Method Breakdown + Shift Reconciliation */}
                <div className="grid gap-4 lg:grid-cols-2">
                  <div className="rounded-xl border border-pos-border bg-pos-surface p-4 shadow-sm">
                    <h3 className="mb-3 flex items-center gap-2 text-sm font-extrabold text-pos-text">
                      <CreditCard className="h-4 w-4 text-emerald-500" />
                      Payment Method Breakdown
                    </h3>
                    <div className="space-y-3">
                      {zReport.by_payment_method.map((row) => {
                        const pct = Math.max(
                          0,
                          Math.min(100, (row.net_total / maxPaymentBar) * 100)
                        );
                        return (
                          <div key={row.method} className="space-y-1">
                            <div className="flex items-center justify-between text-xs">
                              <span className="font-bold text-pos-text">
                                {row.method}{' '}
                                <span className="font-normal text-pos-muted">
                                  ({row.invoice_count})
                                </span>
                              </span>
                              <span className="font-mono font-bold text-pos-text">
                                {formatPKR(row.net_total)}
                              </span>
                            </div>
                            <div className="h-2 overflow-hidden rounded-full bg-pos-panel">
                              <div
                                className="h-full rounded-full bg-emerald-500 transition-all"
                                style={{ width: `${pct}%` }}
                              />
                            </div>
                            {row.returns_total > 0 && (
                              <div className="text-[10px] text-amber-600 dark:text-amber-400">
                                Sales {formatPKR(row.sales_total)} − Refunds{' '}
                                {formatPKR(row.returns_total)}
                              </div>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  </div>

                  {/* Active Shift Drawer Reconciliation Card */}
                  <div className="rounded-xl border border-pos-border bg-pos-surface p-4 shadow-sm">
                    <h3 className="mb-3 flex items-center gap-2 text-sm font-extrabold text-pos-text">
                      <Banknote className="h-4 w-4 text-amber-500" />
                      Register Shift & Cash Drawer
                    </h3>

                    {shiftError && (
                      <div className="mb-3 flex items-center gap-2 rounded-xl border border-red-500/40 bg-red-500/15 px-3 py-2 text-xs font-semibold text-red-700 dark:text-red-300">
                        <AlertTriangle className="h-4 w-4 shrink-0" />
                        <span>{shiftError}</span>
                      </div>
                    )}

                    {currentShift ? (
                      <form
                        onSubmit={(e) => void handleCloseShift(e)}
                        className="space-y-3"
                      >
                        <div className="rounded-xl border border-emerald-500/35 bg-emerald-500/10 p-3 text-xs">
                          <div className="flex items-center justify-between font-bold text-emerald-700 dark:text-emerald-300">
                            <span>Shift #{currentShift.id} is OPEN</span>
                            <span>{currentShift.opened_by}</span>
                          </div>
                          <div className="mt-1 text-pos-muted">
                            Opened: {formatTimestamp(currentShift.opened_at)}
                          </div>
                          <div className="mt-1 font-mono font-bold text-pos-text">
                            Opening Float: {formatPKR(currentShift.opening_cash)}
                          </div>
                        </div>

                        <div>
                          <label className="mb-1 block text-xs font-bold text-pos-secondary">
                            Actual Cash Counted in Drawer (PKR) *
                          </label>
                          <input
                            required
                            type="number"
                            min={0}
                            step="0.01"
                            value={closingCashInput}
                            onChange={(e) => setClosingCashInput(e.target.value)}
                            placeholder="Enter counted cash..."
                            className="w-full rounded-xl border-2 border-pos-border bg-pos-panel px-3 py-2.5 text-right font-mono text-lg font-black text-pos-text outline-none focus:border-emerald-500"
                          />
                        </div>

                        <div>
                          <label className="mb-1 block text-xs font-bold text-pos-secondary">
                            Closing Note (optional)
                          </label>
                          <input
                            type="text"
                            value={closingNotes}
                            onChange={(e) => setClosingNotes(e.target.value)}
                            placeholder="e.g., Handed cash to manager"
                            className="w-full rounded-xl border border-pos-border bg-pos-panel px-3 py-2 text-xs text-pos-text outline-none focus:border-emerald-500"
                          />
                        </div>

                        <button
                          type="submit"
                          disabled={shiftBusy}
                          className="w-full rounded-xl bg-amber-500 py-3 text-xs font-black uppercase tracking-wide text-slate-950 hover:bg-amber-400 disabled:opacity-50"
                        >
                          {shiftBusy ? 'Closing...' : 'Close Shift & Save Z-Report'}
                        </button>
                      </form>
                    ) : (
                      <form
                        onSubmit={(e) => void handleOpenShift(e)}
                        className="space-y-3"
                      >
                        <p className="text-xs text-pos-muted">
                          No shift is currently open. Enter your starting cash
                          drawer float to begin tracking drawer reconciliation.
                        </p>
                        <div>
                          <label className="mb-1 block text-xs font-bold text-pos-secondary">
                            Opening Cash Float (PKR)
                          </label>
                          <input
                            type="number"
                            min={0}
                            step="0.01"
                            value={openingCashInput}
                            onChange={(e) => setOpeningCashInput(e.target.value)}
                            className="w-full rounded-xl border-2 border-pos-border bg-pos-panel px-3 py-2.5 text-right font-mono text-lg font-black text-pos-text outline-none focus:border-emerald-500"
                          />
                        </div>
                        <button
                          type="submit"
                          disabled={shiftBusy}
                          className="w-full rounded-xl bg-emerald-500 py-3 text-xs font-black uppercase tracking-wide text-slate-950 hover:bg-emerald-400 disabled:opacity-50"
                        >
                          {shiftBusy ? 'Opening...' : 'Open New Register Shift'}
                        </button>
                      </form>
                    )}
                  </div>
                </div>
              </>
            )}
          </div>
        )}

        {/* ── SUB-TAB 3: PAST SHIFTS ───────────────────────────────────────── */}
        {subTab === 'shifts' && (
          <div className="overflow-hidden rounded-xl border border-pos-border bg-pos-surface shadow-sm">
            {pastShifts.length === 0 ? (
              <div className="py-16 text-center text-sm text-pos-muted">
                No shifts recorded yet. Open a shift from the Z-Report tab.
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full border-collapse text-left text-sm">
                  <thead className="border-b border-pos-border bg-pos-panel text-[11px] font-bold uppercase tracking-wider text-pos-muted">
                    <tr>
                      <th className="px-4 py-3">Shift #</th>
                      <th className="px-3 py-3">Opened</th>
                      <th className="px-3 py-3">Closed</th>
                      <th className="px-3 py-3 text-right">Opening</th>
                      <th className="px-3 py-3 text-right">Expected</th>
                      <th className="px-3 py-3 text-right">Actual</th>
                      <th className="px-3 py-3 text-right">Diff</th>
                      <th className="px-4 py-3 text-center">Status</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-pos-border/60 text-xs">
                    {pastShifts.map((s) => (
                      <tr key={s.id}>
                        <td className="px-4 py-2.5 font-mono font-bold text-pos-text">
                          #{s.id}
                          <div className="font-sans text-[10px] font-normal text-pos-muted">
                            {s.opened_by}
                          </div>
                        </td>
                        <td className="px-3 py-2.5 text-pos-secondary">
                          {formatTimestamp(s.opened_at)}
                        </td>
                        <td className="px-3 py-2.5 text-pos-secondary">
                          {s.closed_at ? formatTimestamp(s.closed_at) : '—'}
                        </td>
                        <td className="px-3 py-2.5 text-right font-mono">
                          {formatPKR(s.opening_cash)}
                        </td>
                        <td className="px-3 py-2.5 text-right font-mono">
                          {s.closing_cash_expected !== null
                            ? formatPKR(s.closing_cash_expected)
                            : '—'}
                        </td>
                        <td className="px-3 py-2.5 text-right font-mono font-bold">
                          {s.closing_cash_actual !== null
                            ? formatPKR(s.closing_cash_actual)
                            : '—'}
                        </td>
                        <td
                          className={`px-3 py-2.5 text-right font-mono font-bold ${
                            s.cash_difference === null
                              ? 'text-pos-muted'
                              : s.cash_difference < 0
                                ? 'text-red-500'
                                : s.cash_difference > 0
                                  ? 'text-amber-500'
                                  : 'text-emerald-500'
                          }`}
                        >
                          {s.cash_difference !== null
                            ? formatPKR(s.cash_difference)
                            : '—'}
                        </td>
                        <td className="px-4 py-2.5 text-center">
                          <span
                            className={`rounded px-2 py-0.5 text-[10px] font-bold ${
                              s.status === 'OPEN'
                                ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300'
                                : 'bg-pos-chip text-pos-secondary'
                            }`}
                          >
                            {s.status}
                          </span>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        )}
      </div>

      {/* ── Return / Refund Modal ────────────────────────────────────────── */}
      {returnReceipt && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-3 backdrop-blur-sm sm:p-4"
          role="dialog"
          aria-modal="true"
        >
          <form
            onSubmit={(e) => void handleConfirmReturn(e)}
            className="flex max-h-[92dvh] w-full max-w-xl flex-col overflow-hidden rounded-2xl border border-pos-border bg-pos-surface shadow-2xl"
          >
            <div className="flex shrink-0 items-center justify-between border-b border-pos-border bg-pos-panel px-5 py-3.5">
              <div>
                <h2 className="text-base font-extrabold text-pos-text">
                  Return / Refund — {returnReceipt.sale.invoice_number}
                </h2>
                <p className="text-xs text-pos-muted">
                  Returned items are automatically added back to inventory stock.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setReturnReceipt(null)}
                className="rounded-lg p-1.5 text-pos-muted hover:bg-pos-hover"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <div className="flex-1 space-y-3 overflow-y-auto p-5 text-sm">
              {returnError && (
                <div className="flex items-center gap-2 rounded-xl border border-red-500/40 bg-red-500/15 px-3 py-2 text-xs font-semibold text-red-700 dark:text-red-300">
                  <AlertTriangle className="h-4 w-4 shrink-0" />
                  <span>{returnError}</span>
                </div>
              )}

              <div className="divide-y divide-pos-border/60 overflow-hidden rounded-xl border border-pos-border">
                {returnReceipt.items.map((line) => {
                  const prev = returnedByLineId.get(line.id) ?? 0;
                  const remaining = line.qty - prev;
                  const selected = returnQtyMap[line.id] ?? 0;

                  return (
                    <div
                      key={line.id}
                      className="flex flex-wrap items-center justify-between gap-2 bg-pos-panel/50 p-3"
                    >
                      <div className="min-w-0 flex-1">
                        <div className="font-semibold text-pos-text">
                          {line.product_name}
                        </div>
                        <div className="text-[11px] text-pos-muted">
                          Sold: {line.qty} • Already returned: {prev} •{' '}
                          <strong className="text-pos-secondary">
                            Returnable: {remaining}
                          </strong>
                        </div>
                      </div>
                      <div className="flex items-center gap-1.5 rounded-lg border border-pos-border bg-pos-surface p-0.5">
                        <button
                          type="button"
                          disabled={selected <= 0}
                          onClick={() =>
                            setReturnQtyMap((m) => ({
                              ...m,
                              [line.id]: Math.max(0, selected - 1),
                            }))
                          }
                          className="flex h-8 w-8 items-center justify-center rounded text-pos-text hover:bg-pos-hover disabled:opacity-30"
                        >
                          <Minus className="h-3.5 w-3.5" />
                        </button>
                        <span className="w-8 text-center font-mono text-sm font-bold text-pos-text">
                          {selected}
                        </span>
                        <button
                          type="button"
                          disabled={selected >= remaining}
                          onClick={() =>
                            setReturnQtyMap((m) => ({
                              ...m,
                              [line.id]: Math.min(remaining, selected + 1),
                            }))
                          }
                          className="flex h-8 w-8 items-center justify-center rounded text-pos-text hover:bg-pos-hover disabled:opacity-30"
                        >
                          <Plus className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>

              <div className="grid gap-3 sm:grid-cols-2">
                <div>
                  <label className="mb-1 block text-xs font-bold text-pos-secondary">
                    Refund Method
                  </label>
                  <select
                    value={refundMethod}
                    onChange={(e) =>
                      setRefundMethod(e.target.value as PaymentMethod)
                    }
                    className="w-full rounded-xl border border-pos-border bg-pos-panel px-3 py-2.5 text-xs font-bold text-pos-text outline-none focus:border-emerald-500"
                  >
                    {PAYMENT_METHODS.map((m) => (
                      <option key={m} value={m}>
                        {m}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="mb-1 block text-xs font-bold text-pos-secondary">
                    Reason
                  </label>
                  <input
                    type="text"
                    value={returnReason}
                    onChange={(e) => setReturnReason(e.target.value)}
                    placeholder="Customer Return / Damaged"
                    className="w-full rounded-xl border border-pos-border bg-pos-panel px-3 py-2.5 text-xs text-pos-text outline-none focus:border-emerald-500"
                  />
                </div>
              </div>

              <div className="flex items-center justify-between rounded-xl border border-amber-500/35 bg-amber-500/10 px-4 py-3">
                <span className="text-xs font-bold uppercase text-amber-700 dark:text-amber-300">
                  Total Refund (PKR)
                </span>
                <span className="font-mono text-2xl font-black text-amber-600 dark:text-amber-400">
                  {formatPKR(pendingRefundTotal)}
                </span>
              </div>
            </div>

            <div className="flex shrink-0 items-center justify-end gap-2 border-t border-pos-border bg-pos-panel px-5 py-3.5">
              <button
                type="button"
                onClick={() => setReturnReceipt(null)}
                className="rounded-xl border border-pos-border bg-pos-surface px-4 py-2.5 text-xs font-bold text-pos-text hover:bg-pos-hover"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={submittingReturn || pendingRefundTotal <= 0}
                className="inline-flex items-center gap-1.5 rounded-xl bg-amber-500 px-5 py-2.5 text-xs font-black text-slate-950 hover:bg-amber-400 disabled:opacity-40"
              >
                <RotateCcw className="h-3.5 w-3.5" />
                {submittingReturn ? 'Processing...' : 'Confirm Refund & Restock'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Reprint Receipt Modal */}
      <ReceiptPreviewModal
        receipt={previewReceipt}
        onClose={() => setPreviewReceipt(null)}
      />
    </div>
  );
};
