import type { Firestore } from 'firebase-admin/firestore';
import type { StoreSettings } from '../src/types.ts';
import { HttpError } from './http.ts';

/** Indian PIN codes have 6 digits and never start with 0. */
export const PIN_PATTERN = /^[1-9]\d{5}$/;

export async function loadSettings(db: Firestore): Promise<StoreSettings> {
  const data = (await db.collection('settings').doc('store').get()).data();
  return { deliveryPinPrefixes: Array.isArray(data?.deliveryPinPrefixes) ? data.deliveryPinPrefixes : [] };
}

export function parseSettings(body: any): StoreSettings {
  if (!Array.isArray(body?.deliveryPinPrefixes) || body.deliveryPinPrefixes.length > 500) {
    throw new HttpError(400, 'INVALID_INPUT', 'deliveryPinPrefixes must be a list of at most 500 entries.');
  }
  const prefixes: string[] = body.deliveryPinPrefixes.map((p: unknown) => String(p).trim()).filter(Boolean);
  const invalid = prefixes.find((p) => !/^[1-9]\d{0,5}$/.test(p));
  if (invalid) {
    throw new HttpError(400, 'INVALID_INPUT', `"${invalid.slice(0, 20)}" is not a PIN code or the start of one.`);
  }
  return { deliveryPinPrefixes: [...new Set(prefixes)].sort() };
}

export function isDeliverable(settings: StoreSettings, pinCode: string): boolean {
  if (!PIN_PATTERN.test(pinCode)) return false;
  return settings.deliveryPinPrefixes.length === 0 || settings.deliveryPinPrefixes.some((p) => pinCode.startsWith(p));
}
