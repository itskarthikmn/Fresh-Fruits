import type { Firestore, Transaction } from 'firebase-admin/firestore';
import type { Order, OrderStatus, Product } from '../src/types.ts';

/** Goods are still in the shop in these states; once out for delivery they are not resellable. */
const RESTOCKABLE: OrderStatus[] = ['Confirmed', 'Preparing'];

/**
 * Reads what is needed to put an order's stock back, and returns a function that performs the
 * writes (Firestore transactions require every read before the first write). Returns null when
 * there is nothing to restore, so stock can never be added twice for one order.
 */
export async function prepareRestock(
  db: Firestore,
  tx: Transaction,
  order: Order,
  statusBefore: OrderStatus
): Promise<((now: string) => void) | null> {
  if (!order.stockDeducted || order.stockRestored || !RESTOCKABLE.includes(statusBefore)) return null;
  const refs = order.items.map((line) => db.collection('products').doc(line.productId));
  const snaps = refs.length ? await tx.getAll(...refs) : [];
  return (now) => {
    snaps.forEach((snap, idx) => {
      if (!snap.exists) return; // product was deleted from the catalogue
      const line = order.items[idx];
      const units = order.stockDeductions?.[line.productId] ?? line.quantity;
      tx.update(snap.ref, { stock: (snap.data() as Product).stock + units, updatedAt: now });
    });
  };
}
