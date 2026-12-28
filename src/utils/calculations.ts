import type {
  CalculatedLineItem,
  CartItem,
  CartTotals,
  DiscountType,
} from '../types/pos';

/**
 * Rounds currency figures strictly to 2 decimal places using half-away-from-zero
 * epsilon padding to prevent IEEE-754 floating-point drift (e.g., 0.1 + 0.2).
 */
export function roundCurrency(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.round((value + Number.EPSILON) * 100) / 100;
}

export function clampDiscount(
  baseAmount: number,
  discountType: DiscountType,
  discountValue: number
): number {
  const safeBase = Math.max(0, roundCurrency(baseAmount));
  const safeVal = Number.isFinite(discountValue) ? Math.max(0, discountValue) : 0;

  if (discountType === 'PERCENT') {
    const pct = Math.min(100, safeVal);
    return roundCurrency((safeBase * pct) / 100);
  }

  return roundCurrency(Math.min(safeBase, safeVal));
}

/**
 * Single source of truth for cart & invoice math (shared by React UI and Electron main).
 *
 * Tax rule (Pakistan retail GST):
 * 1. Line-level discount reduces the line's net amount first.
 * 2. Cart-level discount is allocated proportionally across lines after item discounts.
 * 3. Each line's GST (`tax_rate`) is calculated on its final discounted taxable value.
 */
export function calculateCartTotals(
  items: CartItem[],
  cartDiscountType: DiscountType,
  cartDiscountValue: number
): CartTotals {
  const preCartLines = items.map((item) => {
    const qty = Math.max(0, Math.floor(item.qty));
    const unitPrice = roundCurrency(item.product.sale_price);
    const grossAmount = roundCurrency(unitPrice * qty);
    const itemDiscount = clampDiscount(
      grossAmount,
      item.discountType,
      item.discountValue
    );
    const netAfterItemDiscount = roundCurrency(Math.max(0, grossAmount - itemDiscount));

    return {
      item,
      qty,
      unitPrice,
      grossAmount,
      itemDiscount,
      netAfterItemDiscount,
    };
  });

  const subtotal = roundCurrency(
    preCartLines.reduce((sum, l) => sum + l.grossAmount, 0)
  );
  const itemDiscountTotal = roundCurrency(
    preCartLines.reduce((sum, l) => sum + l.itemDiscount, 0)
  );
  const netBeforeCartDiscount = roundCurrency(
    Math.max(0, subtotal - itemDiscountTotal)
  );
  const cartDiscountTotal = clampDiscount(
    netBeforeCartDiscount,
    cartDiscountType,
    cartDiscountValue
  );

  // Allocate cart-level discount proportionally while ensuring pennies sum exactly
  let remainingCartDiscount = cartDiscountTotal;
  const lines: CalculatedLineItem[] = preCartLines.map((entry, idx) => {
    let allocatedCartDiscount = 0;
    if (cartDiscountTotal > 0 && netBeforeCartDiscount > 0) {
      if (idx === preCartLines.length - 1) {
        allocatedCartDiscount = roundCurrency(
          Math.min(entry.netAfterItemDiscount, remainingCartDiscount)
        );
      } else {
        const share = entry.netAfterItemDiscount / netBeforeCartDiscount;
        allocatedCartDiscount = roundCurrency(
          Math.min(entry.netAfterItemDiscount, cartDiscountTotal * share)
        );
      }
      remainingCartDiscount = roundCurrency(
        Math.max(0, remainingCartDiscount - allocatedCartDiscount)
      );
    }

    const totalDiscount = roundCurrency(entry.itemDiscount + allocatedCartDiscount);
    const taxableAmount = roundCurrency(
      Math.max(0, entry.grossAmount - totalDiscount)
    );
    const taxRate = Math.max(0, entry.item.product.tax_rate);
    const taxAmount = roundCurrency((taxableAmount * taxRate) / 100);
    const lineTotal = roundCurrency(taxableAmount + taxAmount);

    return {
      productId: entry.item.product.id,
      barcode: entry.item.product.barcode,
      name: entry.item.product.name,
      qty: entry.qty,
      unitPrice: entry.unitPrice,
      taxRate,
      grossAmount: entry.grossAmount,
      itemDiscount: entry.itemDiscount,
      allocatedCartDiscount,
      totalDiscount,
      taxableAmount,
      taxAmount,
      lineTotal,
    };
  });

  const discountTotal = roundCurrency(
    lines.reduce((sum, l) => sum + l.totalDiscount, 0)
  );
  const taxTotal = roundCurrency(lines.reduce((sum, l) => sum + l.taxAmount, 0));
  const grandTotal = roundCurrency(
    lines.reduce((sum, l) => sum + l.lineTotal, 0)
  );
  const itemCount = lines.reduce((sum, l) => sum + l.qty, 0);

  return {
    itemCount,
    subtotal,
    itemDiscountTotal,
    cartDiscountTotal,
    discountTotal,
    taxTotal,
    grandTotal,
    lines,
  };
}
