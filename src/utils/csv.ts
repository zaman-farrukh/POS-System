import type { CsvImportRowInput } from '@/types/pos';

export interface ParsedCsvRow {
  rowNumber: number;
  data: CsvImportRowInput | null;
  error?: string;
}

/**
 * Generates a valid EAN-13 barcode using the GS1 Pakistan prefix (896).
 */
export function generateEan13Barcode(): string {
  const randomDigits = Array.from({ length: 9 }, () =>
    Math.floor(Math.random() * 10)
  ).join('');
  const base12 = `896${randomDigits}`;
  let sum = 0;
  for (let i = 0; i < 12; i++) {
    const digit = Number(base12[i]);
    sum += i % 2 === 0 ? digit : digit * 3;
  }
  const checkDigit = (10 - (sum % 10)) % 10;
  return `${base12}${checkDigit}`;
}

/**
 * Splits a single CSV line respecting double-quoted values and escaped quotes.
 */
function parseCsvLine(line: string): string[] {
  const fields: string[] = [];
  let current = '';
  let inQuotes = false;

  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (ch === '"') {
      if (inQuotes && line[i + 1] === '"') {
        current += '"';
        i++;
      } else {
        inQuotes = !inQuotes;
      }
    } else if (ch === ',' && !inQuotes) {
      fields.push(current.trim());
      current = '';
    } else {
      current += ch;
    }
  }
  fields.push(current.trim());
  return fields;
}

const REQUIRED_HEADERS = [
  'barcode',
  'name',
  'category',
  'cost_price',
  'sale_price',
  'tax_rate',
  'stock_qty',
] as const;

export function parseProductsCsv(csvText: string): {
  rows: ParsedCsvRow[];
  headerError?: string;
} {
  // Strip UTF-8 BOM if exported from Excel
  const cleaned = csvText.replace(/^\uFEFF/, '');
  const rawLines = cleaned
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter((l) => l.length > 0);

  if (rawLines.length === 0) {
    return { rows: [], headerError: 'The CSV file is empty.' };
  }

  const headerFields = parseCsvLine(rawLines[0] ?? '').map((h) =>
    h.toLowerCase().replace(/\s+/g, '_')
  );

  const indexMap: Record<string, number> = {};
  headerFields.forEach((h, idx) => {
    indexMap[h] = idx;
  });

  const missing = REQUIRED_HEADERS.filter((h) => indexMap[h] === undefined);
  if (missing.length > 0) {
    return {
      rows: [],
      headerError: `Missing required column(s): ${missing.join(', ')}`,
    };
  }

  const rows: ParsedCsvRow[] = [];

  for (let i = 1; i < rawLines.length; i++) {
    const cols = parseCsvLine(rawLines[i] ?? '');
    const get = (key: (typeof REQUIRED_HEADERS)[number]) =>
      cols[indexMap[key] ?? -1]?.trim() ?? '';

    const barcode = get('barcode');
    const name = get('name');
    const category = get('category') || 'General';
    const costPrice = Number.parseFloat(get('cost_price') || '0');
    const salePrice = Number.parseFloat(get('sale_price'));
    const taxRate = Number.parseFloat(get('tax_rate') || '0');
    const stockQty = Number.parseInt(get('stock_qty') || '0', 10);

    if (!barcode) {
      rows.push({ rowNumber: i + 1, data: null, error: 'Missing barcode' });
      continue;
    }
    if (!name) {
      rows.push({ rowNumber: i + 1, data: null, error: 'Missing product name' });
      continue;
    }
    if (!Number.isFinite(costPrice) || costPrice < 0) {
      rows.push({ rowNumber: i + 1, data: null, error: 'Invalid cost price' });
      continue;
    }
    if (!Number.isFinite(salePrice) || salePrice <= 0) {
      rows.push({
        rowNumber: i + 1,
        data: null,
        error: 'Sale price must be greater than 0',
      });
      continue;
    }
    if (!Number.isFinite(taxRate) || taxRate < 0 || taxRate > 100) {
      rows.push({
        rowNumber: i + 1,
        data: null,
        error: 'Tax rate must be between 0 and 100',
      });
      continue;
    }
    if (!Number.isFinite(stockQty) || stockQty < 0) {
      rows.push({
        rowNumber: i + 1,
        data: null,
        error: 'Stock qty must be 0 or greater',
      });
      continue;
    }

    rows.push({
      rowNumber: i + 1,
      data: {
        barcode,
        name,
        category,
        cost_price: costPrice,
        sale_price: salePrice,
        tax_rate: taxRate,
        stock_qty: stockQty,
      },
    });
  }

  return { rows };
}

export function downloadSampleProductsCsv(): void {
  const sample = [
    'barcode,name,category,cost_price,sale_price,tax_rate,stock_qty',
    '8961001009010,"Lipton Yellow Label Tea 450g",Beverages & Tea,820,960,18,40',
    '8961001009027,"Sufi Banaspati Ghee 1kg",Oils & Ghee,510,565,0,60',
    '8961001009034,"Colgate Toothpaste MaxFresh 150g",Personal Care,240,295,18,55',
  ].join('\n');

  const blob = new Blob([sample], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = 'velo-pos-sample-products.csv';
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}
