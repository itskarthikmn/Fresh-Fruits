import { auth, getAuthHeaders, safeFetchJson } from '../lib/firebase';
import { couponDiscount } from '../lib/coupons';
import { CartItem, Coupon, Product } from '../types';

const LOCAL_CART_KEY = 'freshfruits_guest_cart_v1';

export const cartService = {
  loadLocalCart(): CartItem[] {
    try {
      const raw = localStorage.getItem(LOCAL_CART_KEY);
      if (!raw) return [];
      const parsed = JSON.parse(raw);
      return Array.isArray(parsed) ? parsed : [];
    } catch {
      return [];
    }
  },

  saveLocalCart(items: CartItem[]): void {
    try {
      localStorage.setItem(LOCAL_CART_KEY, JSON.stringify(items.slice(0, 50)));
    } catch {
      // Ignore storage quota errors
    }
  },

  /** Signed-in cart, read through the backend (GET /api/cart). Falls back to the local copy. */
  async loadUserCart(userId: string): Promise<CartItem[]> {
    if (!auth.currentUser || auth.currentUser.uid !== userId) return this.loadLocalCart();
    try {
      const headers = await getAuthHeaders();
      const { ok, data } = await safeFetchJson<{ items?: CartItem[] }>('/api/cart', { headers });
      if (ok && Array.isArray(data?.items)) return data.items;
    } catch {
      // Backend unreachable: keep shopping with the device copy.
    }
    return this.loadLocalCart();
  },

  /** Saves locally right away, then to the backend (PUT /api/cart), which validates the items. */
  async saveUserCart(userId: string, items: CartItem[]): Promise<void> {
    const boundedItems = items.slice(0, 50).map((item) => ({
      productId: String(item.productId).slice(0, 128),
      quantity: Math.min(100, Math.max(1, Math.round(Number(item.quantity) || 1))),
    }));
    this.saveLocalCart(boundedItems);
    if (!auth.currentUser || auth.currentUser.uid !== userId) return;

    try {
      const headers = await getAuthHeaders();
      const { ok, data } = await safeFetchJson<any>('/api/cart', {
        method: 'PUT',
        headers,
        body: JSON.stringify({ items: boundedItems }),
      });
      if (!ok) console.warn('[cart] could not save cart:', data?.error || 'unknown error');
    } catch {
      // Offline: the local copy is kept and synced on the next change.
    }
  },

  calculateCartSummary(
    cartItems: CartItem[],
    products: Product[],
    coupon: Coupon | null = null
  ): {
    detailedItems: Array<{
      product: Product;
      quantity: number;
      lineTotal: number;
      hasStockIssue: boolean;
      stockMessage?: string;
    }>;
    subtotal: number;
    deliveryFee: number;
    discount: number;
    totalAmount: number;
    totalItemsCount: number;
    canCheckout: boolean;
  } {
    const detailedItems: Array<{
      product: Product;
      quantity: number;
      lineTotal: number;
      hasStockIssue: boolean;
      stockMessage?: string;
    }> = [];

    for (const item of cartItems) {
      const product = products.find((p) => p.id === item.productId);
      if (!product) continue;

      const hasStockIssue = !product.enabled || product.stock <= 0 || product.stock < item.quantity;
      let stockMessage: string | undefined;
      if (!product.enabled || product.stock <= 0) {
        stockMessage = 'Out of stock — remove item to proceed';
      } else if (product.stock < item.quantity) {
        stockMessage = `Only ${product.stock} ${product.unit} available in stock`;
      }

      detailedItems.push({
        product,
        quantity: item.quantity,
        lineTotal: product.price * item.quantity,
        hasStockIssue,
        stockMessage,
      });
    }

    const subtotal = detailedItems.reduce((sum, entry) => sum + entry.lineTotal, 0);
    const deliveryFee = 0; // Free delivery on all orders (must match server/pricing.ts).
    const discount = couponDiscount(coupon, subtotal);

    const totalAmount = subtotal > 0 ? Math.max(1, subtotal + deliveryFee - discount) : 0;
    const totalItemsCount = detailedItems.reduce((sum, entry) => sum + entry.quantity, 0);
    const canCheckout =
      detailedItems.length > 0 && detailedItems.every((entry) => !entry.hasStockIssue);

    return {
      detailedItems,
      subtotal,
      deliveryFee,
      discount,
      totalAmount,
      totalItemsCount,
      canCheckout,
    };
  },
};
