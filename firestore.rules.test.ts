/**
 * Firestore Security Rules Test Suite for FreshBasket
 * Verifies that all "Dirty Dozen" adversarial payloads return PERMISSION_DENIED.
 */

export interface DirtyDozenTestCase {
  id: number;
  name: string;
  collection: string;
  operation: 'get' | 'list' | 'create' | 'update' | 'delete';
  auth: {
    uid: string;
    email: string;
    email_verified: boolean;
  } | null;
  payload?: Record<string, unknown>;
  expectedResult: 'PERMISSION_DENIED';
}

export const DIRTY_DOZEN_TESTS: DirtyDozenTestCase[] = [
  {
    id: 1,
    name: 'Privilege Escalation / Self-Admin Registration',
    collection: '/users/user_attacker',
    operation: 'create',
    auth: { uid: 'user_attacker', email: 'attacker@example.com', email_verified: true },
    payload: {
      uid: 'user_attacker',
      name: 'Attacker',
      email: 'attacker@example.com',
      phone: '9999999999',
      address: '123 Fake St',
      city: 'Mumbai',
      state: 'Maharashtra',
      pinCode: '400001',
      role: 'admin',
    },
    expectedResult: 'PERMISSION_DENIED',
  },
  {
    id: 2,
    name: 'Cross-User PII Read',
    collection: '/users/user_victim',
    operation: 'get',
    auth: { uid: 'user_attacker', email: 'attacker@example.com', email_verified: true },
    expectedResult: 'PERMISSION_DENIED',
  },
  {
    id: 3,
    name: 'Unverified Email Admin Spoof',
    collection: '/products/kashmir-apples',
    operation: 'update',
    auth: { uid: 'spoof_admin', email: 'thekarthikmn@gmail.com', email_verified: false },
    payload: { price: 1 },
    expectedResult: 'PERMISSION_DENIED',
  },
  {
    id: 4,
    name: 'Shadow Field Injection on User Profile',
    collection: '/users/user_1',
    operation: 'update',
    auth: { uid: 'user_1', email: 'user1@example.com', email_verified: true },
    payload: { name: 'Valid Name', isSuperAdmin: true },
    expectedResult: 'PERMISSION_DENIED',
  },
  {
    id: 5,
    name: 'Customer Fake Payment Verification on Order',
    collection: '/orders/ord_1',
    operation: 'update',
    auth: { uid: 'user_1', email: 'user1@example.com', email_verified: true },
    payload: { paymentStatus: 'CAPTURED', orderStatus: 'Confirmed' },
    expectedResult: 'PERMISSION_DENIED',
  },
  {
    id: 6,
    name: 'Client Direct Write to /payments/{paymentId}',
    collection: '/payments/pay_1',
    operation: 'create',
    auth: { uid: 'user_1', email: 'user1@example.com', email_verified: true },
    payload: {
      paymentId: 'pay_1',
      localOrderId: 'ord_1',
      customerId: 'user_1',
      razorpayOrderId: 'order_fake',
      razorpayPaymentId: 'pay_fake',
      amount: 270,
      currency: 'INR',
      status: 'CAPTURED',
      signatureVerified: true,
    },
    expectedResult: 'PERMISSION_DENIED',
  },
  {
    id: 7,
    name: 'Order Identity Spoofing',
    collection: '/orders/ord_spoof',
    operation: 'create',
    auth: { uid: 'user_attacker', email: 'attacker@example.com', email_verified: true },
    payload: {
      orderId: 'ord_spoof',
      customerId: 'user_victim',
      orderStatus: 'Pending Payment',
      paymentStatus: 'PENDING',
    },
    expectedResult: 'PERMISSION_DENIED',
  },
  {
    id: 8,
    name: 'Unbounded Array Resource Exhaustion on Cart',
    collection: '/carts/user_1',
    operation: 'create',
    auth: { uid: 'user_1', email: 'user1@example.com', email_verified: true },
    payload: {
      userId: 'user_1',
      items: new Array(60).fill({ productId: 'kashmir-apples', quantity: 1 }),
    },
    expectedResult: 'PERMISSION_DENIED',
  },
  {
    id: 9,
    name: 'Unauthorized Product Price Tampering',
    collection: '/products/kashmir-apples',
    operation: 'update',
    auth: { uid: 'user_1', email: 'user1@example.com', email_verified: true },
    payload: { price: 1 },
    expectedResult: 'PERMISSION_DENIED',
  },
  {
    id: 10,
    name: 'Cross-Tenant Order Query Scraping',
    collection: '/orders',
    operation: 'list',
    auth: { uid: 'user_attacker', email: 'attacker@example.com', email_verified: true },
    expectedResult: 'PERMISSION_DENIED',
  },
  {
    id: 11,
    name: 'Terminal Order State Mutation',
    collection: '/orders/ord_delivered',
    operation: 'update',
    auth: { uid: 'user_1', email: 'user1@example.com', email_verified: true },
    payload: { orderStatus: 'Cancelled' },
    expectedResult: 'PERMISSION_DENIED',
  },
  {
    id: 12,
    name: 'Value Poisoning on User Update',
    collection: '/users/user_1',
    operation: 'update',
    auth: { uid: 'user_1', email: 'user1@example.com', email_verified: true },
    payload: { name: 'A'.repeat(5000) },
    expectedResult: 'PERMISSION_DENIED',
  },
];
