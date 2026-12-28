import type {
  CompletedSaleReceipt,
  PrinterStatus,
  ReceiptPrintResult,
} from '../../src/types/pos';

/**
 * Modular ESC/POS Thermal Receipt Printer Service (80mm / 48-character paper width).
 *
 * Design:
 * - Builds raw ESC/POS command buffers compatible with standard USB/Serial/LAN thermal
 *   printers (Epson TM-T88, Xprinter XP-N160II, Black Copper BC-85AC, etc.).
 * - Provides a clean `PrinterTransport` interface so plugging in `node-thermal-printer`,
 *   direct TCP port 9100 sockets, or USB HID/WinUSB drivers requires zero changes to IPC/UI.
 * - Defaults to `mock` console + HTML/text preview fallback when no hardware printer is attached.
 */

const LINE_WIDTH = 48; // Standard 80mm thermal receipt font-A columns

// Raw ESC/POS control byte sequences
const ESC = 0x1b;
const GS = 0x1d;
const CMD = {
  INIT: Buffer.from([ESC, 0x40]),
  ALIGN_LEFT: Buffer.from([ESC, 0x61, 0x00]),
  ALIGN_CENTER: Buffer.from([ESC, 0x61, 0x01]),
  ALIGN_RIGHT: Buffer.from([ESC, 0x61, 0x02]),
  BOLD_ON: Buffer.from([ESC, 0x45, 0x01]),
  BOLD_OFF: Buffer.from([ESC, 0x45, 0x00]),
  DOUBLE_SIZE_ON: Buffer.from([GS, 0x21, 0x11]),
  NORMAL_SIZE: Buffer.from([GS, 0x21, 0x00]),
  CUT_PARTIAL: Buffer.from([GS, 0x56, 0x42, 0x00]),
  // Standard RJ11 cash drawer kick pulse on pin 2
  KICK_DRAWER: Buffer.from([ESC, 0x70, 0x00, 0x19, 0xfa]),
  LINE_FEED: (lines = 1) => Buffer.from([ESC, 0x64, lines]),
} as const;

export interface PrinterTransport {
  readonly mode: PrinterStatus['mode'];
  readonly deviceName: string;
  isConnected(): boolean;
  sendRaw(buffer: Buffer): Promise<void>;
}

/**
 * Dev/fallback transport that logs ESC/POS buffer metadata instead of writing to hardware.
 */
class MockPrinterTransport implements PrinterTransport {
  readonly mode = 'mock' as const;
  readonly deviceName = 'Mock 80mm Thermal Preview (Console Fallback)';

  isConnected(): boolean {
    return true;
  }

  async sendRaw(buffer: Buffer): Promise<void> {
    console.info(
      `[PRINTER:MOCK] Emulated raw ESC/POS dispatch (${buffer.byteLength} bytes).`
    );
  }
}

function formatPkrPlain(amount: number): string {
  return `Rs. ${amount.toLocaleString('en-PK', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;
}

function padPair(left: string, right: string, width = LINE_WIDTH): string {
  const safeRight = right.slice(0, width - 2);
  const maxLeft = Math.max(1, width - safeRight.length - 1);
  const trimmedLeft =
    left.length > maxLeft ? `${left.slice(0, maxLeft - 1)}.` : left;
  const spaces = Math.max(1, width - trimmedLeft.length - safeRight.length);
  return `${trimmedLeft}${' '.repeat(spaces)}${safeRight}`;
}

function divider(char = '-'): string {
  return char.repeat(LINE_WIDTH);
}

function escapeHtml(text: string): string {
  return text
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}

export class ThermalPrinterService {
  private transport: PrinterTransport;

  constructor(transport?: PrinterTransport) {
    this.transport = transport ?? new MockPrinterTransport();
  }

  /**
   * Allows hot-swapping to a hardware transport (e.g. `node-thermal-printer` or TCP 9100).
   */
  public setTransport(transport: PrinterTransport): void {
    this.transport = transport;
  }

  public getStatus(): PrinterStatus {
    return {
      mode: this.transport.mode,
      connected: this.transport.isConnected(),
      deviceName: this.transport.deviceName,
      paperWidthMm: 80,
    };
  }

  /**
   * Renders a plain-text 48-column receipt preview mirroring physical 80mm thermal output.
   */
  public formatTextReceipt(receipt: CompletedSaleReceipt): string {
    const { sale, items, store, cashierName } = receipt;
    const lines: string[] = [];

    lines.push(store.name.toUpperCase());
    lines.push(store.branch);
    lines.push(store.address);
    lines.push(`Tel: ${store.phone}`);
    lines.push(`NTN: ${store.ntn} | STRN: ${store.strn}`);
    lines.push(divider('='));
    lines.push(padPair('Invoice #:', sale.invoice_number));
    lines.push(
      padPair(
        'Date/Time:',
        new Date(sale.created_at).toLocaleString('en-PK', {
          dateStyle: 'medium',
          timeStyle: 'short',
        })
      )
    );
    lines.push(padPair('Cashier:', cashierName));
    lines.push(padPair('Payment:', sale.payment_method));
    lines.push(divider('-'));
    lines.push(padPair('ITEM (QTY x PRICE)', 'TOTAL (PKR)'));
    lines.push(divider('-'));

    for (const item of items) {
      lines.push(item.product_name);
      const detailLeft = `  ${item.qty} x ${item.unit_price.toFixed(2)}${
        item.tax_rate > 0 ? ` (GST ${item.tax_rate}%)` : ' (EXEMPT)'
      }`;
      lines.push(padPair(detailLeft, item.line_total.toFixed(2)));
      if (item.discount > 0) {
        lines.push(padPair('  Discount:', `-${item.discount.toFixed(2)}`));
      }
    }

    lines.push(divider('-'));
    lines.push(padPair('Subtotal:', formatPkrPlain(sale.subtotal)));
    if (sale.discount_total > 0) {
      lines.push(padPair('Total Discount:', `-${formatPkrPlain(sale.discount_total)}`));
    }
    lines.push(padPair('Sales Tax (GST):', formatPkrPlain(sale.tax_total)));
    lines.push(divider('='));
    lines.push(padPair('GRAND TOTAL:', formatPkrPlain(sale.grand_total)));
    lines.push(divider('='));
    lines.push(padPair('Amount Tendered:', formatPkrPlain(sale.amount_tendered)));
    lines.push(padPair('Change Due:', formatPkrPlain(sale.change_due)));
    lines.push(divider('-'));
    lines.push(`FBR POS ID: ${store.fbrPosId}`);
    lines.push(
      `FBR Invoice #: ${sale.fbr_invoice_number ?? 'PENDING FISCALIZATION'}`
    );
    lines.push(`Sync Status: ${sale.sync_status}`);
    lines.push(divider('-'));
    lines.push('Thank you for shopping with us!');
    lines.push('Goods once sold may be exchanged within 7 days');
    lines.push('with original receipt.');

    return lines.join('\n');
  }

  /**
   * Builds a binary ESC/POS command buffer ready to stream to any 80mm thermal printer.
   */
  public buildEscPosBuffer(receipt: CompletedSaleReceipt): Buffer {
    const { sale, items, store, cashierName } = receipt;
    const chunks: Buffer[] = [];
    const write = (text: string) => chunks.push(Buffer.from(`${text}\n`, 'ascii'));

    chunks.push(CMD.INIT);
    chunks.push(CMD.ALIGN_CENTER);
    chunks.push(CMD.BOLD_ON, CMD.DOUBLE_SIZE_ON);
    write(store.name.toUpperCase());
    chunks.push(CMD.NORMAL_SIZE, CMD.BOLD_OFF);
    write(store.branch);
    write(store.address);
    write(`Tel: ${store.phone}`);
    write(`NTN: ${store.ntn} | STRN: ${store.strn}`);
    write(divider('='));

    chunks.push(CMD.ALIGN_LEFT);
    write(padPair('Invoice #:', sale.invoice_number));
    write(
      padPair(
        'Date:',
        new Date(sale.created_at).toLocaleString('en-PK', {
          dateStyle: 'short',
          timeStyle: 'short',
        })
      )
    );
    write(padPair('Cashier:', cashierName));
    write(padPair('Payment:', sale.payment_method));
    write(divider('-'));
    write(padPair('ITEM', 'TOTAL'));
    write(divider('-'));

    for (const item of items) {
      write(item.product_name.slice(0, LINE_WIDTH));
      write(
        padPair(
          `  ${item.qty} x ${item.unit_price.toFixed(2)}`,
          item.line_total.toFixed(2)
        )
      );
      if (item.discount > 0) {
        write(padPair('  Discount:', `-${item.discount.toFixed(2)}`));
      }
    }

    write(divider('-'));
    write(padPair('Subtotal:', formatPkrPlain(sale.subtotal)));
    if (sale.discount_total > 0) {
      write(padPair('Discount:', `-${formatPkrPlain(sale.discount_total)}`));
    }
    write(padPair('GST Tax:', formatPkrPlain(sale.tax_total)));
    write(divider('='));
    chunks.push(CMD.BOLD_ON);
    write(padPair('GRAND TOTAL:', formatPkrPlain(sale.grand_total)));
    chunks.push(CMD.BOLD_OFF);
    write(divider('='));
    write(padPair('Tendered:', formatPkrPlain(sale.amount_tendered)));
    write(padPair('Change Due:', formatPkrPlain(sale.change_due)));
    write(divider('-'));

    chunks.push(CMD.ALIGN_CENTER);
    write(`FBR POS ID: ${store.fbrPosId}`);
    write(`FBR #: ${sale.fbr_invoice_number ?? 'PENDING FISCALIZATION'}`);
    chunks.push(CMD.LINE_FEED(1));
    write('Thank you for shopping with us!');
    chunks.push(CMD.LINE_FEED(3));
    chunks.push(CMD.CUT_PARTIAL);

    return Buffer.concat(chunks);
  }

  /**
   * Produces a standalone HTML preview snippet useful for dev inspection or fallback printing.
   */
  public formatHtmlReceipt(receipt: CompletedSaleReceipt): string {
    const text = this.formatTextReceipt(receipt);
    return `<!doctype html><html><head><meta charset="utf-8"><style>
      body { font-family: "Courier New", monospace; width: 80mm; margin: 0 auto; padding: 8px; font-size: 11px; color: #000; }
      pre { margin: 0; white-space: pre-wrap; word-break: break-word; }
    </style></head><body><pre>${escapeHtml(text)}</pre></body></html>`;
  }

  public async printReceipt(
    receipt: CompletedSaleReceipt
  ): Promise<ReceiptPrintResult> {
    const textPreview = this.formatTextReceipt(receipt);
    const htmlPreview = this.formatHtmlReceipt(receipt);
    const escPosBuffer = this.buildEscPosBuffer(receipt);

    if (this.transport.mode === 'mock') {
      console.info('\n' + '='.repeat(52));
      console.info(' 80mm THERMAL RECEIPT PREVIEW (DEV MOCK MODE)');
      console.info('='.repeat(52));
      console.info(textPreview);
      console.info('='.repeat(52) + '\n');
    }

    await this.transport.sendRaw(escPosBuffer);

    // Automatically kick cash drawer on CASH payments
    if (receipt.sale.payment_method === 'CASH') {
      await this.transport.sendRaw(CMD.KICK_DRAWER);
    }

    return {
      success: true,
      mode: this.transport.mode,
      message:
        this.transport.mode === 'mock'
          ? `Mock printed invoice ${receipt.sale.invoice_number} (${escPosBuffer.byteLength} ESC/POS bytes logged to console).`
          : `Sent invoice ${receipt.sale.invoice_number} to ${this.transport.deviceName}.`,
      bytesWritten: escPosBuffer.byteLength,
      textPreview,
      htmlPreview,
    };
  }

  public async kickCashDrawer(): Promise<{ success: boolean; message: string }> {
    await this.transport.sendRaw(CMD.KICK_DRAWER);
    return {
      success: true,
      message:
        this.transport.mode === 'mock'
          ? 'Cash drawer pulse simulated (ESC p 0 25 250).'
          : 'Cash drawer pulse sent.',
    };
  }
}

export const printerService = new ThermalPrinterService();
