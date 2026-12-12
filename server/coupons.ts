import type { Firestore } from 'firebase-admin/firestore';
import type { Coupon } from '../src/types.ts';
import { HttpError } from './http.ts';

export const COUPON_CODE_PATTERN = /^[A-Z0-9]{3,20}$/;

/** The two codes that used to be hard-coded; admins can now edit or delete them. */
const INITIAL_COUPONS: Coupon[] = [
  { code: 'FRESH10', type: 'percent', value: 10, minSubtotal: 300, maxDiscount: 0, active: true, expiresAt: '' },
  { code: 'ORCHARD50', type: 'flat', value: 50, minSubtotal: 500, maxDiscount: 0, active: true, expiresAt: '' },
];

let ready: Promise<void> | null = null;

/** Creates the initial coupons exactly once per database, so deleted coupons stay deleted. */
export function ensureCoupons(db: Firestore): Promise<void> {
  ready ??= db
    .runTransaction(async (tx) => {
      const marker = db.collection('settings').doc('couponsSeeded');
      if ((await tx.get(marker)).exists) return;
      for (const coupon of INITIAL_COUPONS) tx.set(db.collection('coupons').doc(coupon.code), coupon);
      tx.set(marker, { at: new Date().toISOString() });
    })
    .catch((err) => {
      ready = null; // retry on the next request
      throw err;
    });
  return ready;
}

/** Returns a usable coupon, null for an empty code, or throws COUPON_INVALID. */
export async function loadCoupon(db: Firestore, rawCode: unknown): Promise<Coupon | null> {
  const code = String(rawCode ?? '').trim().toUpperCase();
  if (!code) return null;
  await ensureCoupons(db);
  const snap = COUPON_CODE_PATTERN.test(code) ? await db.collection('coupons').doc(code).get() : null;
  const coupon = snap?.exists ? (snap.data() as Coupon) : null;
  if (!coupon || !coupon.active) {
    throw new HttpError(400, 'COUPON_INVALID', `Coupon ${code.slice(0, 20)} is not valid. Remove it from your basket to continue.`);
  }
  if (coupon.expiresAt && Date.parse(coupon.expiresAt) <= Date.now()) {
    throw new HttpError(400, 'COUPON_INVALID', `Coupon ${code} has expired. Remove it from your basket to continue.`);
  }
  return coupon;
}

export function parseCoupon(body: any): Coupon {
  const bad = (message: string) => new HttpError(400, 'INVALID_INPUT', message);
  const code = String(body?.code || '').trim().toUpperCase();
  if (!COUPON_CODE_PATTERN.test(code)) throw bad('Code must be 3 to 20 letters or digits.');
  const type = body?.type;
  if (type !== 'percent' && type !== 'flat') throw bad('Type must be percent or flat.');
  const number = (value: unknown, label: string, min: number, max: number) => {
    const n = Number(value ?? 0);
    if (!Number.isInteger(n) || n < min || n > max) throw bad(`${label} must be a whole number from ${min} to ${max}.`);
    return n;
  };
  const value = number(body.value, 'Discount', 1, type === 'percent' ? 100 : 100000);
  const minSubtotal = number(body.minSubtotal, 'Minimum order', 0, 1000000);
  const maxDiscount = type === 'percent' ? number(body.maxDiscount, 'Maximum discount', 0, 100000) : 0;
  let expiresAt = '';
  if (body.expiresAt) {
    const time = Date.parse(String(body.expiresAt));
    if (!Number.isFinite(time)) throw bad('Expiry date is not valid.');
    expiresAt = new Date(time).toISOString();
  }
  return { code, type, value, minSubtotal, maxDiscount, active: body.active !== false, expiresAt };
}
