import type { Coupon } from '../types.ts';

/** The single discount formula, used by both the browser (display) and the server (charge). */
export function couponDiscount(coupon: Coupon | null | undefined, subtotal: number): number {
  if (!coupon || subtotal <= 0 || subtotal < coupon.minSubtotal) return 0;
  let discount = coupon.type === 'percent' ? Math.round((subtotal * coupon.value) / 100) : coupon.value;
  if (coupon.type === 'percent' && coupon.maxDiscount > 0) discount = Math.min(discount, coupon.maxDiscount);
  return Math.min(discount, subtotal);
}

export function describeCoupon(coupon: Coupon): string {
  const off = coupon.type === 'percent' ? `${coupon.value}% off` : `₹${coupon.value} off`;
  const cap = coupon.type === 'percent' && coupon.maxDiscount > 0 ? ` (up to ₹${coupon.maxDiscount})` : '';
  return `${off}${cap}${coupon.minSubtotal > 0 ? ` on orders from ₹${coupon.minSubtotal}` : ''}`;
}
