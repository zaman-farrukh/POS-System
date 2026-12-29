import React, { useEffect, useState } from 'react';
import {
  CheckCircle2,
  Printer,
  QrCode,
  ReceiptText,
  X,
  AlertTriangle,
  FileText,
} from 'lucide-react';
import { formatPKR, formatTimestamp } from '@/utils/format';
import type { CompletedSaleReceipt, ReceiptPrintResult } from '@/types/pos';

interface ReceiptPreviewModalProps {
  receipt: CompletedSaleReceipt | null;
  onClose: () => void;
}

/**
 * Deterministic placeholder SVG matrix simulating a FBR POS fiscalization QR code.
 * Replace with a real QR generator encoding the live FBR IMS invoice verification URL
 * once online fiscalization is wired into the main process.
 */
const FbrQrPlaceholder: React.FC<{ invoiceNumber: string; fbrNumber: string | null }> = ({
  invoiceNumber,
  fbrNumber,
}) => {
  const cells = 15;
  const seed = Array.from(`${invoiceNumber}:${fbrNumber ?? 'PENDING'}`).reduce(
    (acc, ch) => (acc * 31 + ch.charCodeAt(0)) >>> 0,
    7
  );

  const isFinder = (r: number, c: number): boolean | null => {
    const inCorner = (rr: number, cc: number) => {
      if (rr < 5 && cc < 5) {
        if (rr === 0 || rr === 4 || cc === 0 || cc === 4) return true;
        if (rr >= 1 && rr <= 3 && cc >= 1 && cc <= 3) {
          return rr === 2 && cc === 2;
        }
      }
      return null;
    };
    return (
      inCorner(r, c) ??
      inCorner(r, cells - 1 - c) ??
      inCorner(cells - 1 - r, c)
    );
  };

  const rects: React.ReactElement[] = [];
  for (let r = 0; r < cells; r++) {
    for (let c = 0; c < cells; c++) {
      const finder = isFinder(r, c);
      const filled =
        finder !== null
          ? finder
          : (((seed ^ (r * 131 + c * 977 + r * c * 17)) >>> ((r + c) % 16)) & 1) ===
            1;
      if (filled) {
        rects.push(
          <rect
            key={`${r}-${c}`}
            x={c * 6}
            y={r * 6}
            width={6}
            height={6}
            fill="#111827"
          />
        );
      }
    }
  }

  return (
    <div className="mx-auto flex flex-col items-center gap-1.5 rounded border border-dashed border-slate-400 bg-slate-50 px-3 py-2.5">
      <div className="flex items-center gap-1 text-[10px] font-bold uppercase tracking-wider text-slate-700">
        <QrCode className="h-3.5 w-3.5" />
        <span>FBR POS Digital Invoice QR</span>
      </div>
      <svg
        viewBox={`0 0 ${cells * 6} ${cells * 6}`}
        className="h-24 w-24 border border-slate-300 bg-white p-1"
        role="img"
        aria-label="FBR POS fiscalization QR code placeholder"
      >
        {rects}
      </svg>
      <div className="text-center leading-tight">
        <p className="text-[10px] font-bold text-slate-800">
          {fbrNumber ?? 'PENDING FISCALIZATION'}
        </p>
        <p className="text-[9px] text-slate-500">
          Placeholder — Verify at taxasaan.fbr.gov.pk
        </p>
      </div>
    </div>
  );
};

export const ReceiptPreviewModal: React.FC<ReceiptPreviewModalProps> = ({
  receipt,
  onClose,
}) => {
  const [printing, setPrinting] = useState(false);
  const [printResult, setPrintResult] = useState<ReceiptPrintResult | null>(null);
  const [printError, setPrintError] = useState<string | null>(null);

  useEffect(() => {
    setPrintResult(null);
    setPrintError(null);
  }, [receipt?.sale.id]);

  if (!receipt) return null;

  const { sale, items, store, cashierName } = receipt;

  const handleThermalPrint = async (): Promise<void> => {
    setPrinting(true);
    setPrintError(null);
    try {
      const result = await window.posAPI.printer.printReceipt(receipt);
      setPrintResult(result);
    } catch (err) {
      setPrintError(
        err instanceof Error ? err.message : 'Failed to dispatch receipt to printer.'
      );
    } finally {
      setPrinting(false);
    }
  };

  const handleSystemPrint = (): void => {
    window.print();
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-4 backdrop-blur-sm"
      role="dialog"
      aria-modal="true"
      aria-labelledby="receipt-modal-title"
    >
      <div className="flex max-h-[94dvh] w-full max-w-lg flex-col overflow-hidden rounded-2xl border border-pos-border bg-pos-surface shadow-2xl">
        {/* Modal Header */}
        <div className="flex items-center justify-between border-b border-pos-border bg-pos-panel px-4 py-3 sm:px-5 sm:py-3.5">
          <div className="flex items-center gap-2.5">
            <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-emerald-500/20 text-emerald-600 dark:text-emerald-400">
              <CheckCircle2 className="h-5 w-5" />
            </div>
            <div>
              <h2
                id="receipt-modal-title"
                className="text-base font-bold text-pos-text"
              >
                Sale Completed — {sale.invoice_number}
              </h2>
              <p className="text-xs text-pos-muted">
                80mm thermal receipt preview (saved locally to SQLite)
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1.5 text-pos-muted transition hover:bg-pos-hover hover:text-pos-text"
            aria-label="Close receipt preview"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* Status Feedback */}
        {printResult && (
          <div className="flex items-center gap-2 border-b border-emerald-500/30 bg-emerald-500/10 px-5 py-2 text-xs font-medium text-emerald-700 dark:text-emerald-300">
            <ReceiptText className="h-4 w-4 shrink-0" />
            <span>{printResult.message}</span>
          </div>
        )}
        {printError && (
          <div className="flex items-center gap-2 border-b border-red-500/30 bg-red-500/10 px-5 py-2 text-xs font-medium text-red-700 dark:text-red-300">
            <AlertTriangle className="h-4 w-4 shrink-0" />
            <span>{printError}</span>
          </div>
        )}

        {/* Scrollable 80mm Paper Preview */}
        <div className="flex-1 overflow-y-auto bg-slate-200/80 px-3 py-4 dark:bg-slate-950/70 sm:px-6 sm:py-5">
          <div className="mx-auto w-full max-w-[320px] drop-shadow-2xl">
            <div className="receipt-edge-top" />
            <div
              id="thermal-receipt-print-area"
              className="bg-white px-4 py-4 font-receipt text-[11px] leading-snug text-slate-900"
            >
              {/* Store Header */}
              <div className="text-center">
                <h3 className="text-sm font-extrabold uppercase tracking-wide text-black">
                  {store.name}
                </h3>
                <p className="text-[10px] font-semibold text-slate-700">
                  {store.branch}
                </p>
                <p className="text-[10px] text-slate-600">{store.address}</p>
                <p className="text-[10px] text-slate-600">Tel: {store.phone}</p>
                <p className="mt-0.5 text-[10px] font-medium text-slate-700">
                  NTN: {store.ntn} | STRN: {store.strn}
                </p>
              </div>

              <div className="my-2.5 border-t border-dashed border-slate-500" />

              {/* Metadata */}
              <div className="space-y-0.5 text-[10.5px]">
                <div className="flex justify-between gap-2">
                  <span className="text-slate-600">Invoice #:</span>
                  <span className="font-bold text-black">{sale.invoice_number}</span>
                </div>
                <div className="flex justify-between gap-2">
                  <span className="text-slate-600">Date/Time:</span>
                  <span>{formatTimestamp(sale.created_at)}</span>
                </div>
                <div className="flex justify-between gap-2">
                  <span className="text-slate-600">Cashier:</span>
                  <span>{cashierName}</span>
                </div>
                <div className="flex justify-between gap-2">
                  <span className="text-slate-600">Payment:</span>
                  <span className="font-bold uppercase">{sale.payment_method}</span>
                </div>
              </div>

              <div className="my-2.5 border-t border-dashed border-slate-500" />

              {/* Items Table */}
              <div className="flex justify-between pb-1 text-[10px] font-bold uppercase text-slate-700">
                <span>Item / Qty × Price</span>
                <span>Amount</span>
              </div>
              <div className="space-y-2 border-t border-slate-300 pt-1.5">
                {items.map((item) => (
                  <div key={item.id} className="text-[10.5px]">
                    <div className="font-bold text-black">{item.product_name}</div>
                    <div className="flex justify-between text-slate-700">
                      <span>
                        {item.qty} × {item.unit_price.toFixed(2)}{' '}
                        <span className="text-[9.5px] text-slate-500">
                          {item.tax_rate > 0 ? `(GST ${item.tax_rate}%)` : '(EXEMPT)'}
                        </span>
                      </span>
                      <span className="font-semibold text-black">
                        {item.line_total.toFixed(2)}
                      </span>
                    </div>
                    {item.discount > 0 && (
                      <div className="flex justify-between text-[9.5px] text-slate-600">
                        <span className="pl-2">Item/Share Discount</span>
                        <span>-{item.discount.toFixed(2)}</span>
                      </div>
                    )}
                  </div>
                ))}
              </div>

              <div className="my-2.5 border-t border-dashed border-slate-500" />

              {/* Totals Breakdown */}
              <div className="space-y-1 text-[11px]">
                <div className="flex justify-between">
                  <span className="text-slate-700">Subtotal</span>
                  <span>{formatPKR(sale.subtotal)}</span>
                </div>
                {sale.discount_total > 0 && (
                  <div className="flex justify-between text-slate-700">
                    <span>Total Discount</span>
                    <span>-{formatPKR(sale.discount_total)}</span>
                  </div>
                )}
                <div className="flex justify-between">
                  <span className="text-slate-700">Sales Tax (GST)</span>
                  <span>{formatPKR(sale.tax_total)}</span>
                </div>
                <div className="flex justify-between border-y-2 border-slate-900 py-1.5 text-sm font-extrabold text-black">
                  <span>GRAND TOTAL</span>
                  <span>{formatPKR(sale.grand_total)}</span>
                </div>
                <div className="flex justify-between pt-1">
                  <span className="text-slate-700">Amount Tendered</span>
                  <span className="font-semibold">{formatPKR(sale.amount_tendered)}</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-slate-700">Change Due</span>
                  <span className="font-bold text-black">{formatPKR(sale.change_due)}</span>
                </div>
              </div>

              <div className="my-3 border-t border-dashed border-slate-500" />

              {/* FBR Fiscalization Block */}
              <div className="mb-2.5 text-center text-[9.5px] text-slate-600">
                <span className="font-semibold">FBR POS ID:</span> {store.fbrPosId}
                <span className="mx-1.5">•</span>
                <span className="font-semibold">Sync:</span> {sale.sync_status}
              </div>

              <FbrQrPlaceholder
                invoiceNumber={sale.invoice_number}
                fbrNumber={sale.fbr_invoice_number}
              />

              <div className="mt-3 text-center text-[10px] text-slate-700">
                <p className="font-bold">Thank you for shopping with us!</p>
                <p className="mt-0.5 text-[9px] text-slate-500">
                  Goods may be exchanged within 7 days with original receipt.
                </p>
              </div>
            </div>
            <div className="receipt-edge-bottom" />
          </div>
        </div>

        {/* Footer Actions */}
        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-pos-border bg-pos-panel px-3.5 py-3 sm:gap-2.5 sm:px-5 sm:py-3.5">
          <button
            type="button"
            onClick={handleSystemPrint}
            className="flex flex-1 items-center justify-center gap-1.5 rounded-xl border border-pos-border bg-pos-chip px-3 py-2.5 text-xs font-semibold text-pos-text transition hover:bg-pos-hover sm:flex-initial sm:gap-2 sm:px-3.5"
          >
            <FileText className="h-4 w-4" />
            <span>System Print</span>
          </button>

          <button
            type="button"
            onClick={handleThermalPrint}
            disabled={printing}
            className="flex flex-1 items-center justify-center gap-1.5 rounded-xl bg-amber-500 px-3 py-2.5 text-xs font-bold text-slate-950 transition hover:bg-amber-400 disabled:opacity-60 sm:flex-initial sm:gap-2 sm:px-4"
          >
            <Printer className="h-4 w-4" />
            <span>{printing ? 'Sending...' : 'ESC/POS Print'}</span>
          </button>

          <button
            type="button"
            onClick={onClose}
            className="w-full rounded-xl bg-emerald-500 px-5 py-2.5 text-xs font-bold text-slate-950 transition hover:bg-emerald-400 sm:ml-auto sm:w-auto"
          >
            New Sale (Esc)
          </button>
        </div>
      </div>
    </div>
  );
};
