import type { Product } from '../src/types.ts';

/** Server-authoritative pricing. Must match cartService.calculateCartSummary on the client. */
export function calculateServerPricing(
  items: Array<{ product: Product; quantity: number }>,
  couponCode?: string
) {
  const subtotal = items.reduce((sum, entry) => sum + entry.product.price * entry.quantity, 0);
  const deliveryFee = subtotal > 0 ? (subtotal >= 500 ? 0 : 30) : 0;
  let discount = 0;
  const normalizedCode = (couponCode || '').trim().toUpperCase();
  if (normalizedCode === 'FRESH10' && subtotal >= 300) {
    discount = Math.round(subtotal * 0.1);
  } else if (normalizedCode === 'ORCHARD50' && subtotal >= 500) {
    discount = 50;
  }
  const totalAmount = Math.max(1, subtotal + deliveryFee - discount);
  return { subtotal, deliveryFee, discount, totalAmount };
}

/** Rupees (integer catalogue prices) to paise, the unit Razorpay uses. */
export function toPaise(rupees: number): number {
  return Math.round(rupees * 100);
}
