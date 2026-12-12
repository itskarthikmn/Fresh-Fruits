import { couponDiscount } from '../src/lib/coupons.ts';
import type { Coupon, Product } from '../src/types.ts';

/** Server-authoritative pricing. Must match cartService.calculateCartSummary on the client. */
export function calculateServerPricing(
  items: Array<{ product: Product; quantity: number }>,
  coupon?: Coupon | null
) {
  const subtotal = items.reduce((sum, entry) => sum + entry.product.price * entry.quantity, 0);
  const deliveryFee = 0; // Free delivery on all orders.
  const discount = couponDiscount(coupon, subtotal);
  // Nothing purchasable -> nothing to pay (matches the client). Otherwise never below ₹1,
  // Razorpay's minimum order amount.
  const totalAmount = subtotal > 0 ? Math.max(1, subtotal + deliveryFee - discount) : 0;
  return { subtotal, deliveryFee, discount, totalAmount };
}

/** Rupees (integer catalogue prices) to paise, the unit Razorpay uses. */
export function toPaise(rupees: number): number {
  return Math.round(rupees * 100);
}
