import { create } from 'zustand';
import { calculateCartTotals } from '@/utils/calculations';
import type {
  CartItem,
  CartTotals,
  CashierSession,
  DiscountType,
  HeldCart,
  Product,
} from '@/types/pos';

export interface BarcodeScanFeedback {
  code: string;
  status: 'added' | 'not_found' | 'out_of_stock' | 'info';
  message: string;
  at: number;
}

interface AddProductResult {
  added: boolean;
  reason?: 'out_of_stock';
}

interface CartState {
  items: CartItem[];
  cartDiscountType: DiscountType;
  cartDiscountValue: number;
  heldCarts: HeldCart[];
  activeCashier: CashierSession;
  lastScan: BarcodeScanFeedback | null;

  // Cart item actions
  addProduct: (product: Product, qty?: number) => AddProductResult;
  incrementQty: (productId: number) => AddProductResult;
  decrementQty: (productId: number) => void;
  setItemQty: (productId: number, qty: number) => void;
  setItemDiscount: (
    productId: number,
    discountType: DiscountType,
    discountValue: number
  ) => void;
  removeItem: (productId: number) => void;

  // Cart-level actions
  setCartDiscount: (discountType: DiscountType, discountValue: number) => void;
  clearCart: () => void;
  syncProductStock: (products: Product[]) => void;

  // Hold / park bill actions
  holdCurrentCart: (label?: string) => HeldCart | null;
  recallHeldCart: (heldId: string) => void;
  deleteHeldCart: (heldId: string) => void;

  // Session & feedback
  setCashier: (session: CashierSession) => void;
  setLastScan: (feedback: BarcodeScanFeedback | null) => void;

  // Derived calculation selector
  getTotals: () => CartTotals;
}

export const useCartStore = create<CartState>((set, get) => ({
  items: [],
  cartDiscountType: 'FLAT',
  cartDiscountValue: 0,
  heldCarts: [],
  activeCashier: {
    id: 'CSH-01',
    name: 'Usman Ahmed',
    registerId: 'REG-01',
  },
  lastScan: null,

  addProduct: (product, qty = 1) => {
    const safeQty = Math.max(1, Math.floor(qty));
    const current = get().items;
    const existing = current.find((i) => i.product.id === product.id);
    const desiredQty = (existing?.qty ?? 0) + safeQty;

    if (desiredQty > product.stock_qty) {
      return { added: false, reason: 'out_of_stock' };
    }

    if (existing) {
      set({
        items: current.map((item) =>
          item.product.id === product.id
            ? { ...item, product, qty: desiredQty }
            : item
        ),
      });
    } else {
      set({
        items: [
          ...current,
          {
            product,
            qty: safeQty,
            discountType: 'FLAT',
            discountValue: 0,
          },
        ],
      });
    }

    return { added: true };
  },

  incrementQty: (productId) => {
    const existing = get().items.find((i) => i.product.id === productId);
    if (!existing) return { added: false };
    return get().addProduct(existing.product, 1);
  },

  decrementQty: (productId) => {
    const current = get().items;
    const target = current.find((i) => i.product.id === productId);
    if (!target) return;

    if (target.qty <= 1) {
      set({ items: current.filter((i) => i.product.id !== productId) });
    } else {
      set({
        items: current.map((i) =>
          i.product.id === productId ? { ...i, qty: i.qty - 1 } : i
        ),
      });
    }
  },

  setItemQty: (productId, qty) => {
    const parsed = Math.floor(qty);
    if (!Number.isFinite(parsed) || parsed <= 0) {
      get().removeItem(productId);
      return;
    }

    set({
      items: get().items.map((item) => {
        if (item.product.id !== productId) return item;
        const capped = Math.min(parsed, Math.max(1, item.product.stock_qty));
        return { ...item, qty: capped };
      }),
    });
  },

  setItemDiscount: (productId, discountType, discountValue) => {
    const safeVal = Number.isFinite(discountValue) ? Math.max(0, discountValue) : 0;
    const clampedVal = discountType === 'PERCENT' ? Math.min(100, safeVal) : safeVal;

    set({
      items: get().items.map((item) =>
        item.product.id === productId
          ? { ...item, discountType, discountValue: clampedVal }
          : item
      ),
    });
  },

  removeItem: (productId) => {
    set({ items: get().items.filter((i) => i.product.id !== productId) });
  },

  setCartDiscount: (discountType, discountValue) => {
    const safeVal = Number.isFinite(discountValue) ? Math.max(0, discountValue) : 0;
    const clampedVal = discountType === 'PERCENT' ? Math.min(100, safeVal) : safeVal;
    set({
      cartDiscountType: discountType,
      cartDiscountValue: clampedVal,
    });
  },

  clearCart: () => {
    set({
      items: [],
      cartDiscountType: 'FLAT',
      cartDiscountValue: 0,
    });
  },

  syncProductStock: (catalog) => {
    if (get().items.length === 0) return;
    const byId = new Map(catalog.map((p) => [p.id, p]));
    set({
      items: get().items.map((item) => {
        const fresh = byId.get(item.product.id);
        return fresh ? { ...item, product: fresh } : item;
      }),
    });
  },

  holdCurrentCart: (label) => {
    const { items, cartDiscountType, cartDiscountValue, heldCarts } = get();
    if (items.length === 0) return null;

    const totals = calculateCartTotals(items, cartDiscountType, cartDiscountValue);
    const holdNumber = heldCarts.length + 1;
    const held: HeldCart = {
      id: `HOLD-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      label: label?.trim() || `Bill #${holdNumber}`,
      createdAt: new Date().toISOString(),
      items: items.map((i) => ({ ...i })),
      cartDiscountType,
      cartDiscountValue,
      grandTotal: totals.grandTotal,
      itemCount: totals.itemCount,
    };

    set({
      heldCarts: [held, ...heldCarts],
      items: [],
      cartDiscountType: 'FLAT',
      cartDiscountValue: 0,
    });

    return held;
  },

  recallHeldCart: (heldId) => {
    const { heldCarts, items, cartDiscountType, cartDiscountValue } = get();
    const target = heldCarts.find((h) => h.id === heldId);
    if (!target) return;

    let remaining = heldCarts.filter((h) => h.id !== heldId);

    // If cashier already has active items, auto-park them so nothing is lost
    if (items.length > 0) {
      const currentTotals = calculateCartTotals(
        items,
        cartDiscountType,
        cartDiscountValue
      );
      const parked: HeldCart = {
        id: `HOLD-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        label: `Auto-Parked (${currentTotals.itemCount} items)`,
        createdAt: new Date().toISOString(),
        items: items.map((i) => ({ ...i })),
        cartDiscountType,
        cartDiscountValue,
        grandTotal: currentTotals.grandTotal,
        itemCount: currentTotals.itemCount,
      };
      remaining = [parked, ...remaining];
    }

    set({
      items: target.items.map((i) => ({ ...i })),
      cartDiscountType: target.cartDiscountType,
      cartDiscountValue: target.cartDiscountValue,
      heldCarts: remaining,
    });
  },

  deleteHeldCart: (heldId) => {
    set({ heldCarts: get().heldCarts.filter((h) => h.id !== heldId) });
  },

  setCashier: (session) => set({ activeCashier: session }),

  setLastScan: (feedback) => set({ lastScan: feedback }),

  getTotals: () => {
    const { items, cartDiscountType, cartDiscountValue } = get();
    return calculateCartTotals(items, cartDiscountType, cartDiscountValue);
  },
}));
