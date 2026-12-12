// Seeds the LOCAL Firebase emulators only (never production): an admin + a customer account, one
// paid order and one delivered order. Run while `npm run dev:local` is running.
import { initializeApp } from 'firebase-admin/app';
import { getAuth } from 'firebase-admin/auth';
import { getFirestore } from 'firebase-admin/firestore';

process.env.FIRESTORE_EMULATOR_HOST = '127.0.0.1:8080';
process.env.FIREBASE_AUTH_EMULATOR_HOST = '127.0.0.1:9099';

initializeApp({ projectId: 'fresh-fruits-23' });
const auth = getAuth();
const db = getFirestore();

async function ensureUser(email, password, displayName) {
  try {
    return await auth.getUserByEmail(email);
  } catch {
    return auth.createUser({ email, password, displayName, emailVerified: true });
  }
}

const admin = await ensureUser('thekarthikmn@gmail.com', 'admin123', 'Shop Owner');
const customer = await ensureUser('customer@test.local', 'test1234', 'Test Customer');

const now = new Date().toISOString();
const orderId = 'ORD-LOCAL-DEMO1';
const items = [
  { productId: 'alphonso-mangoes', name: 'Alphonso Mangoes', unit: 'kg', unitPrice: 250, quantity: 2, lineTotal: 500, imageUrl: '/images/products/alphonso-mangoes.jpg' },
  { productId: 'kiwi', name: 'Kiwi', unit: 'box', unitPrice: 0, quantity: 1, lineTotal: 0, imageUrl: '/images/products/kiwi.jpg' },
];
// Opening the catalogue once makes the server create the products.
await fetch('http://localhost:3000/api/products').catch(() => {});
const kiwi = (await db.collection('products').doc('kiwi').get()).data();
if (kiwi) { items[1].unitPrice = kiwi.price; items[1].lineTotal = kiwi.price; items[1].unit = kiwi.unit; items[1].name = kiwi.name; }
const subtotal = items.reduce((s, i) => s + i.lineTotal, 0);

await db.collection('orders').doc(orderId).set({
  orderId,
  customerId: customer.uid,
  customerDetails: { fullName: 'Test Customer', email: 'customer@test.local', phone: '9876543210' },
  deliveryAddress: { address: '12 MG Road, 2nd Floor', city: 'Bengaluru', state: 'Karnataka', pinCode: '560001', instructions: 'Ring the bell twice' },
  items, subtotal, deliveryFee: 0, discount: 0, totalAmount: subtotal, currency: 'INR',
  razorpayOrderId: 'order_LOCALDEMO1', razorpayPaymentId: 'pay_LOCALDEMO1',
  paymentStatus: 'CAPTURED', orderStatus: 'Confirmed', paymentRecordId: 'PAY-LOCAL-DEMO1',
  stockDeducted: true, paidAt: now, createdAt: now, updatedAt: now,
});
await db.collection('payments').doc('PAY-LOCAL-DEMO1').set({
  paymentId: 'PAY-LOCAL-DEMO1', localOrderId: orderId, customerId: customer.uid,
  razorpayOrderId: 'order_LOCALDEMO1', razorpayPaymentId: 'pay_LOCALDEMO1',
  amount: subtotal, amountInPaise: subtotal * 100, currency: 'INR', status: 'CAPTURED',
  signatureVerified: true, capturedAt: now, createdAt: now,
});
await db.collection('orders').doc('ORD-LOCAL-DEMO2').set({
  ...(await db.collection('orders').doc(orderId).get()).data(),
  orderId: 'ORD-LOCAL-DEMO2', orderStatus: 'Delivered', paymentRecordId: 'PAY-LOCAL-DEMO2',
  razorpayOrderId: 'order_LOCALDEMO2', razorpayPaymentId: 'pay_LOCALDEMO2',
});
await db.collection('payments').doc('PAY-LOCAL-DEMO2').set({
  ...(await db.collection('payments').doc('PAY-LOCAL-DEMO1').get()).data(),
  paymentId: 'PAY-LOCAL-DEMO2', localOrderId: 'ORD-LOCAL-DEMO2',
  razorpayOrderId: 'order_LOCALDEMO2', razorpayPaymentId: 'pay_LOCALDEMO2',
});
console.log(`Seeded: admin ${admin.email}, customer ${customer.email}, order ${orderId} (₹${subtotal})`);
