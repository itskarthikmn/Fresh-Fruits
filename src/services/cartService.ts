import { doc, getDoc, setDoc } from 'firebase/firestore';
import { auth, db, handleFirestoreError, OperationType } from '../lib/firebase';
import { Cart, CartItem, Product } from '../types';

const LOCAL_CART_KEY = 'freshbasket_guest_cart_v1';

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

  async loadUserCart(userId: string): Promise<CartItem[]> {
    const path = `carts/${userId}`;
    try {
      const snap = await getDoc(doc(db, 'carts', userId));
      if (snap.exists()) {
        const data = snap.data() as Cart;
        return Array.isArray(data.items) ? data.items : [];
      }
      return [];
    } catch (error) {
      if (error instanceof Error && error.message.includes('Missing or insufficient permissions')) {
        handleFirestoreError(error, OperationType.GET, path);
      }
      return this.loadLocalCart();
    }
  },

  async saveUserCart(userId: string, items: CartItem[]): Promise<void> {
    const boundedItems = items.slice(0, 50).map((item) => ({
      productId: String(item.productId).slice(0, 128),
      quantity: Math.max(1, Math.round(Number(item.quantity) || 1)),
    }));
    this.saveLocalCart(boundedItems);
    if (!auth.currentUser || auth.currentUser.uid !== userId) return;

    const path = `carts/${userId}`;
    const payload: Cart = {
      userId,
      items: boundedItems,
      updatedAt: new Date().toISOString(),
    };
    try {
      await setDoc(doc(db, 'carts', userId), payload);
    } catch (error) {
      if (error instanceof Error && error.message.includes('Missing or insufficient permissions')) {
        handleFirestoreError(error, OperationType.WRITE, path);
      }
    }
  },

  calculateCartSummary(
    cartItems: CartItem[],
    products: Product[],
    couponCode = ''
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
    let discount = 0;
    const normalizedCode = couponCode.trim().toUpperCase();
    if (normalizedCode === 'FRESH10' && subtotal >= 300) {
      discount = Math.round(subtotal * 0.1);
    } else if (normalizedCode === 'ORCHARD50' && subtotal >= 500) {
      discount = 50;
    }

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
