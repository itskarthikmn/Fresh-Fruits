import { getAuthHeaders, safeFetchJson } from '../lib/firebase';
import { Coupon, Order, RefundRecord, Review, StoreSettings } from '../types';

async function call<T>(path: string, method = 'GET', body?: unknown): Promise<T> {
  const { ok, data } = await safeFetchJson<any>(path, {
    method,
    headers: await getAuthHeaders(),
    ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
  });
  if (!ok) throw new Error(data?.error || 'Something went wrong. Please try again.');
  return data as T;
}

const enc = encodeURIComponent;

export const shopService = {
  validateCoupon: (code: string) => call<{ coupon: Coupon }>('/api/coupons/validate', 'POST', { code }).then((r) => r.coupon),
  checkDelivery: (pinCode: string) =>
    call<{ deliverable: boolean }>(`/api/delivery/check?pinCode=${enc(pinCode)}`).then((r) => r.deliverable),

  fetchWishlist: () => call<{ productIds: string[] }>('/api/wishlist').then((r) => r.productIds),
  setWishlisted: (productId: string, saved: boolean) => call(`/api/wishlist/${enc(productId)}`, saved ? 'PUT' : 'DELETE'),

  fetchReviews: (productId: string) => call<{ reviews: Review[] }>(`/api/products/${enc(productId)}/reviews`).then((r) => r.reviews),
  fetchMyReview: (productId: string) =>
    call<{ canReview: boolean; review: Review | null }>(`/api/products/${enc(productId)}/reviews/mine`),
  saveMyReview: (productId: string, rating: number, comment: string) =>
    call<{ review: Review }>(`/api/products/${enc(productId)}/reviews/mine`, 'PUT', { rating, comment }).then((r) => r.review),

  cancelOrder: (orderId: string) => call<{ order: Order; refund?: RefundRecord }>(`/api/orders/${enc(orderId)}/cancel`, 'POST', {}),

  // Admin
  fetchCoupons: () => call<{ coupons: Coupon[] }>('/api/admin/coupons').then((r) => r.coupons),
  saveCoupon: (coupon: Coupon) => call(`/api/admin/coupons/${enc(coupon.code)}`, 'PUT', coupon),
  deleteCoupon: (code: string) => call(`/api/admin/coupons/${enc(code)}`, 'DELETE'),
  fetchSettings: () => call<{ settings: StoreSettings }>('/api/admin/settings').then((r) => r.settings),
  saveSettings: (settings: StoreSettings) => call<{ settings: StoreSettings }>('/api/admin/settings', 'PUT', settings).then((r) => r.settings),
  fetchAllReviews: () => call<{ reviews: Review[] }>('/api/admin/reviews').then((r) => r.reviews),
  deleteReview: (reviewId: string) => call(`/api/admin/reviews/${enc(reviewId)}`, 'DELETE'),
  syncRefund: (refundId: string) => call<{ refund: RefundRecord }>(`/api/admin/refunds/${enc(refundId)}/sync`, 'POST', {}).then((r) => r.refund),

  /** Crops and shrinks a photo to 800x600 in the browser, then uploads it. Returns its URL. */
  async uploadProductImage(file: File): Promise<string> {
    const photo = await resizePhoto(file);
    const headers = { ...(await getAuthHeaders()), 'Content-Type': photo.type };
    const { ok, data } = await safeFetchJson<any>('/api/admin/images', { method: 'POST', headers, body: photo });
    if (!ok) throw new Error(data?.error || 'The image could not be uploaded.');
    return data.imageUrl;
  },
};

async function resizePhoto(file: File): Promise<Blob> {
  let bitmap: ImageBitmap;
  try {
    bitmap = await createImageBitmap(file);
  } catch {
    throw new Error('This file is not an image your browser can read. Use JPEG, PNG or WebP.');
  }
  const [width, height] = [800, 600];
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = '#ffffff'; // JPEG has no transparency
  ctx.fillRect(0, 0, width, height);
  const scale = Math.max(width / bitmap.width, height / bitmap.height);
  const [w, h] = [bitmap.width * scale, bitmap.height * scale];
  ctx.drawImage(bitmap, (width - w) / 2, (height - h) / 2, w, h);
  bitmap.close();
  return new Promise((resolve, reject) =>
    canvas.toBlob((blob) => (blob ? resolve(blob) : reject(new Error('The image could not be processed.'))), 'image/jpeg', 0.82)
  );
}
