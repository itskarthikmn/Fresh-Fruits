// End-to-end tests against the Firebase Emulator Suite (Auth + Firestore) — no production data,
// no mocked responses. Run with:  npm run test:emulator
// Razorpay API keys are intentionally NOT configured: gateway calls must fail closed (503), and
// payment success is exercised through signed webhooks, exactly as Razorpay delivers them.
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { after, before, describe, test } from 'node:test';
import { startServer } from './helpers.ts';

const EMULATED = Boolean(process.env.FIRESTORE_EMULATOR_HOST && process.env.FIREBASE_AUTH_EMULATOR_HOST);
const PROJECT = 'fresh-fruits-23';
const WEBHOOK_SECRET = 'emulator_webhook_secret';

describe('emulator end-to-end', { skip: !EMULATED && 'Firebase emulators not running' }, () => {
  let srv: Awaited<ReturnType<typeof startServer>>;
  let db: import('firebase-admin/firestore').Firestore;
  let adminAuth: import('firebase-admin/auth').Auth;
  const tokens: Record<string, string> = {};
  const uids: Record<string, string> = {};

  const authBase = () => `http://${process.env.FIREBASE_AUTH_EMULATOR_HOST}/identitytoolkit.googleapis.com/v1`;
  const fsBase = () => `http://${process.env.FIRESTORE_EMULATOR_HOST}/v1/projects/${PROJECT}/databases/(default)/documents`;

  async function signUp(email: string): Promise<{ idToken: string; localId: string }> {
    const res = await fetch(`${authBase()}/accounts:signUp?key=emulator-key`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email, password: 'Passw0rd!x', returnSecureToken: true }),
    });
    return res.json();
  }
  async function signIn(email: string): Promise<string> {
    const res = await fetch(`${authBase()}/accounts:signInWithPassword?key=emulator-key`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email, password: 'Passw0rd!x', returnSecureToken: true }),
    });
    return (await res.json()).idToken;
  }

  function signedWebhook(event: object, eventId: string, secret = WEBHOOK_SECRET) {
    const body = JSON.stringify(event);
    return {
      body,
      headers: {
        'Content-Type': 'application/json',
        'X-Razorpay-Signature': crypto.createHmac('sha256', secret).update(body).digest('hex'),
        'X-Razorpay-Event-Id': eventId,
      },
    };
  }
  const capturedEvent = (rzpOrderId: string, payId: string, amount: number) => ({
    entity: 'event',
    event: 'payment.captured',
    payload: { payment: { entity: { id: payId, order_id: rzpOrderId, amount, currency: 'INR', status: 'captured' } } },
  });

  async function seedPendingOrder(orderId: string, customerUid: string, items: Array<[string, number, number]>) {
    const subtotal = items.reduce((s, [, price, qty]) => s + price * qty, 0);
    const deliveryFee = 0;
    const now = new Date().toISOString();
    const order = {
      orderId,
      customerId: customerUid,
      customerDetails: { fullName: 'Test Buyer', email: 'buyer@example.com', phone: '9876543210' },
      deliveryAddress: { address: '12 MG Road', city: 'Bengaluru', state: 'Karnataka', pinCode: '560001', instructions: '' },
      items: items.map(([productId, unitPrice, quantity]) => ({
        productId, name: productId, unit: 'kg', unitPrice, quantity, lineTotal: unitPrice * quantity, imageUrl: '',
      })),
      subtotal, deliveryFee, discount: 0, totalAmount: subtotal + deliveryFee,
      currency: 'INR', razorpayOrderId: `order_${orderId}`, paymentStatus: 'PENDING', orderStatus: 'Pending Payment',
      paymentRecordId: `PAY-${orderId}`, stockDeducted: false, createdAt: now, updatedAt: now,
    };
    await db.collection('orders').doc(orderId).set(order);
    await db.collection('payments').doc(`PAY-${orderId}`).set({
      paymentId: `PAY-${orderId}`, localOrderId: orderId, customerId: customerUid, razorpayOrderId: `order_${orderId}`,
      razorpayPaymentId: '', amount: order.totalAmount, amountInPaise: order.totalAmount * 100, currency: 'INR',
      status: 'CREATED', signatureVerified: false, capturedAt: '', createdAt: now,
    });
    return order;
  }
  const stockOf = async (id: string) => (await db.collection('products').doc(id).get()).data()!.stock as number;
  const orderOf = async (id: string) => (await db.collection('orders').doc(id).get()).data()!;

  before(async () => {
    process.env.RAZORPAY_WEBHOOK_SECRET = WEBHOOK_SECRET;
    delete process.env.RAZORPAY_KEY_ID;
    delete process.env.RAZORPAY_KEY_SECRET;
    delete process.env.FIREBASE_SERVICE_ACCOUNT_KEY;

    await fetch(`http://${process.env.FIRESTORE_EMULATOR_HOST}/emulator/v1/projects/${PROJECT}/databases/(default)/documents`, { method: 'DELETE' });
    await fetch(`http://${process.env.FIREBASE_AUTH_EMULATOR_HOST}/emulator/v1/projects/${PROJECT}/accounts`, { method: 'DELETE' });

    const { default: app } = await import('../server/app.ts');
    const fa = await import('../server/firebaseAdmin.ts');
    db = fa.getDb();
    adminAuth = fa.getAdminAuth();

    // Simulate today's production catalogue: all 12 products with the broken legacy image refs.
    const { SEED_PRODUCTS } = await import('../src/data/seedProducts.ts');
    for (const p of SEED_PRODUCTS) {
      const legacy = p.id === 'kashmir-apples' ? '/src/assets/images/product_kashmir_apples_1794570400451.jpg' : `fruit://${p.id}`;
      await db.collection('products').doc(p.id).set({ ...p, imageUrl: legacy });
    }

    for (const who of ['alice', 'bob']) {
      const r = await signUp(`${who}@example.com`);
      tokens[who] = r.idToken;
      uids[who] = r.localId;
    }
    const admin = await signUp('thekarthikmn@gmail.com');
    uids.admin = admin.localId;
    await adminAuth.updateUser(admin.localId, { emailVerified: true });
    tokens.admin = await signIn('thekarthikmn@gmail.com');

    srv = await startServer(app);
  });
  after(() => srv?.close());

  test('catalogue: legacy image refs migrated to 12 distinct per-product images', async () => {
    const res = await srv.request('GET', '/api/products');
    assert.equal(res.status, 200);
    const urls = res.data.products.map((p: any) => p.imageUrl);
    assert.equal(urls.length, 12);
    assert.equal(new Set(urls).size, 12);
    for (const p of res.data.products) assert.equal(p.imageUrl, `/images/products/${p.id}.jpg`);
    assert.equal((await db.collection('products').doc('papaya').get()).data()!.imageUrl, '/images/products/papaya.jpg');
  });

  test('auth: valid token -> profile created with customer role', async () => {
    const res = await srv.request('GET', '/api/auth/me', { token: tokens.alice });
    assert.equal(res.status, 200);
    assert.equal(res.data.isAdmin, false);
    assert.equal(res.data.user.role, 'customer');
    assert.equal(res.data.user.email, 'alice@example.com');
    assert.ok((await db.collection('users').doc(uids.alice).get()).exists);
  });

  test('auth: stale role "admin" in Firestore does NOT grant admin and is corrected', async () => {
    await db.collection('users').doc(uids.bob).set({ uid: uids.bob, name: 'Bob', email: 'bob@example.com', phone: '', address: '', city: '', state: '', pinCode: '', role: 'admin', createdAt: 'x', updatedAt: 'x' });
    const me = await srv.request('GET', '/api/auth/me', { token: tokens.bob });
    assert.equal(me.data.isAdmin, false);
    assert.equal(me.data.user.role, 'customer');
    const overview = await srv.request('GET', '/api/admin/overview', { token: tokens.bob });
    assert.equal(overview.status, 403);
  });

  test('auth: unverified bootstrap email is not admin; verified bootstrap email is admin', async () => {
    const unverified = await signUp('thekarthikmn+x@gmail.com');
    const r1 = await srv.request('GET', '/api/admin/overview', { token: unverified.idToken });
    assert.equal(r1.status, 403);
    const r2 = await srv.request('GET', '/api/admin/overview', { token: tokens.admin });
    assert.equal(r2.status, 200);
    assert.equal(r2.data.stats.lowStockCount >= 0, true);
  });

  test('auth: admins/{uid} document grants admin to a verified user', async () => {
    const carol = await signUp('carol@example.com');
    await adminAuth.updateUser(carol.localId, { emailVerified: true });
    const carolToken = await signIn('carol@example.com');
    assert.equal((await srv.request('GET', '/api/admin/orders', { token: carolToken })).status, 403);
    await db.collection('admins').doc(carol.localId).set({ uid: carol.localId, email: 'carol@example.com', createdAt: new Date().toISOString() });
    assert.equal((await srv.request('GET', '/api/admin/orders', { token: carolToken })).status, 200);
  });

  test('profile: saved delivery details persist and are returned for checkout prefill', async () => {
    const put = await srv.request('PUT', '/api/auth/profile', {
      token: tokens.alice,
      json: { name: 'Alice A', phone: '9876543210', address: '4 Residency Rd', city: 'Bengaluru', state: 'Karnataka', pinCode: '560025', role: 'admin' },
    });
    assert.equal(put.status, 200);
    assert.equal(put.data.user.role, 'customer', 'role cannot be set via profile update');
    const me = await srv.request('GET', '/api/auth/me', { token: tokens.alice });
    assert.equal(me.data.user.address, '4 Residency Rd');
    assert.equal(me.data.user.pinCode, '560025');
    const bad = await srv.request('PUT', '/api/auth/profile', { token: tokens.alice, json: { pinCode: '12' } });
    assert.equal(bad.status, 400);
  });

  test('checkout without Razorpay keys fails closed with JSON 503 (no simulated gateway)', async () => {
    const res = await srv.request('POST', '/api/payments/create-order', {
      token: tokens.alice,
      json: {
        items: [{ productId: 'kiwi', quantity: 2 }],
        customerDetails: { fullName: 'Alice A', email: 'alice@example.com', phone: '9876543210' },
        deliveryAddress: { address: '4 Residency Rd', city: 'Bengaluru', state: 'Karnataka', pinCode: '560025' },
      },
    });
    assert.equal(res.status, 503);
    assert.equal(res.data.code, 'SERVER_NOT_CONFIGURED');
    const verify = await srv.request('POST', '/api/payments/verify', {
      token: tokens.alice,
      json: { localOrderId: 'ORD-X', razorpay_order_id: 'order_x', razorpay_payment_id: 'pay_x', razorpay_signature: 'ab'.repeat(32) },
    });
    assert.equal(verify.status, 503);
  });

  test('regression: unpaid order with a Razorpay id from another key/mode is NOT handed to Checkout', async () => {
    // Production bug: create-order returned 200 (reuse) with a stored Test/sandbox order id while
    // Checkout used the Live key -> Razorpay "The id provided does not exist".
    const now = new Date().toISOString();
    await db.collection('orders').doc('ORD-STALE').set({
      orderId: 'ORD-STALE', customerId: uids.alice,
      customerDetails: { fullName: 'Alice A', email: 'alice@example.com', phone: '9876543210' },
      deliveryAddress: { address: '4 Residency Rd', city: 'Bengaluru', state: 'Karnataka', pinCode: '560025', instructions: '' },
      items: [{ productId: 'kiwi', name: 'Kiwi', unit: '500g', unitPrice: 180, quantity: 1, lineTotal: 180, imageUrl: '' }],
      subtotal: 180, deliveryFee: 0, discount: 0, totalAmount: 180, currency: 'INR',
      razorpayOrderId: 'order_test_0123456789abcdef', paymentStatus: 'PENDING', orderStatus: 'Pending Payment',
      createdAt: now, updatedAt: now,
    });
    // Live-format but invalid credentials: a fresh order attempt reaches the real Razorpay API and is
    // rejected (401) -> 502. Before the fix this returned 200 with the stale id without calling Razorpay.
    process.env.RAZORPAY_KEY_ID = 'rzp_live_RegressionFake01';
    process.env.RAZORPAY_KEY_SECRET = 'not-a-real-secret';
    try {
      const res = await srv.request('POST', '/api/payments/create-order', {
        token: tokens.alice,
        json: {
          items: [{ productId: 'kiwi', quantity: 1 }],
          customerDetails: { fullName: 'Alice A', email: 'alice@example.com', phone: '9876543210' },
          deliveryAddress: { address: '4 Residency Rd', city: 'Bengaluru', state: 'Karnataka', pinCode: '560025' },
          existingOrderId: 'ORD-STALE',
        },
      });
      assert.notEqual(res.status, 200, 'stale Razorpay order id must not be reused');
      assert.notEqual(res.data?.razorpayOrder?.id, 'order_test_0123456789abcdef');
      assert.equal(res.status, 502);
      assert.equal(res.data.code, 'PAYMENT_GATEWAY_AUTH_FAILED');
      assert.equal(res.data.stage, 'create_order', 'stale order skipped without a lookup, then fresh create attempted');
    } finally {
      delete process.env.RAZORPAY_KEY_ID;
      delete process.env.RAZORPAY_KEY_SECRET;
    }
  });

  test('lookup auth failure on a same-key stored order fails safely and creates no new order', async () => {
    const now = new Date().toISOString();
    const fakeKey = 'rzp_live_RegressionFake02';
    await db.collection('orders').doc('ORD-SAMEKEY').set({
      orderId: 'ORD-SAMEKEY', customerId: uids.alice,
      customerDetails: { fullName: 'Alice A', email: 'alice@example.com', phone: '9876543210' },
      deliveryAddress: { address: '4 Residency Rd', city: 'Bengaluru', state: 'Karnataka', pinCode: '560025', instructions: '' },
      items: [{ productId: 'pomegranate', name: 'Pomegranate', unit: 'kg', unitPrice: 160, quantity: 1, lineTotal: 160, imageUrl: '' }],
      subtotal: 160, deliveryFee: 0, discount: 0, totalAmount: 160, currency: 'INR',
      razorpayOrderId: 'order_SameKeyStored01', razorpayKeyId: fakeKey,
      paymentStatus: 'PENDING', orderStatus: 'Pending Payment', createdAt: now, updatedAt: now,
    });
    const countOrders = async () => (await db.collection('orders').where('customerId', '==', uids.alice).get()).size;
    const before = await countOrders();
    process.env.RAZORPAY_KEY_ID = fakeKey;
    process.env.RAZORPAY_KEY_SECRET = 'not-a-real-secret';
    try {
      const res = await srv.request('POST', '/api/payments/create-order', {
        token: tokens.alice,
        json: {
          items: [{ productId: 'pomegranate', quantity: 1 }],
          customerDetails: { fullName: 'Alice A', email: 'alice@example.com', phone: '9876543210' },
          deliveryAddress: { address: '4 Residency Rd', city: 'Bengaluru', state: 'Karnataka', pinCode: '560025' },
          existingOrderId: 'ORD-SAMEKEY',
        },
      });
      // Real Razorpay answers 401 for the lookup -> must stop, not fall through to creating an order.
      assert.equal(res.status, 502);
      assert.equal(res.data.code, 'PAYMENT_GATEWAY_AUTH_FAILED');
      assert.equal(res.data.stage, 'verify_existing_order');
      assert.equal(await countOrders(), before, 'no new order may be created');
    } finally {
      delete process.env.RAZORPAY_KEY_ID;
      delete process.env.RAZORPAY_KEY_SECRET;
    }
  });

  test('active checkout lease: concurrent requests for the same cart are all rejected, none reach Razorpay', async () => {
    const { checkoutSessionId } = await import('../server/payments.ts');
    const price = (await db.collection('products').doc('watermelon').get()).data()!.price as number;
    const subtotal = price * 2;
    const total = subtotal;
    const sessionId = checkoutSessionId(uids.alice, [{ productId: 'watermelon', quantity: 2, unitPrice: price }], total * 100);
    const sessionRef = db.collection('checkoutSessions').doc(sessionId);
    process.env.RAZORPAY_KEY_ID = 'rzp_live_RegressionFake03';
    process.env.RAZORPAY_KEY_SECRET = 'not-a-real-secret';
    const payload = {
      items: [{ productId: 'watermelon', quantity: 2 }],
      customerDetails: { fullName: 'Alice A', email: 'alice@example.com', phone: '9876543210' },
      deliveryAddress: { address: '4 Residency Rd', city: 'Bengaluru', state: 'Karnataka', pinCode: '560025' },
    };
    try {
      // Another request currently holds the lease (e.g. it is waiting on Razorpay).
      await sessionRef.set({ customerId: uids.alice, leaseId: 'held-by-other-request', leaseUntil: Date.now() + 60_000 });
      const blocked = await Promise.all(
        [1, 2, 3, 4, 5].map(() => srv.request('POST', '/api/payments/create-order', { token: tokens.alice, json: payload }))
      );
      for (const r of blocked) {
        assert.equal(r.status, 409);
        assert.equal(r.data.code, 'CHECKOUT_IN_PROGRESS');
      }
      // Rejected requests must not steal or clear the other request's lease.
      assert.equal((await sessionRef.get()).data()!.leaseId, 'held-by-other-request');

      // An expired lease (crashed request) does not block forever.
      await sessionRef.set({ leaseUntil: Date.now() - 1 }, { merge: true });
      const after = await srv.request('POST', '/api/payments/create-order', { token: tokens.alice, json: payload });
      assert.equal(after.status, 502);
      assert.equal(after.data.stage, 'create_order');
      // Our lease is released after the request finishes.
      assert.equal((await sessionRef.get()).data()!.leaseId, undefined);
    } finally {
      delete process.env.RAZORPAY_KEY_ID;
      delete process.env.RAZORPAY_KEY_SECRET;
    }
  });

  test('burst of simultaneous checkouts creates exactly one Razorpay order', async () => {
    process.env.RAZORPAY_KEY_ID = 'rzp_test_BurstFake04';
    process.env.RAZORPAY_KEY_SECRET = 'not-a-real-secret';
    const { getRazorpayClient } = await import('../server/razorpay.ts');
    const client = getRazorpayClient().client as any;
    const created: any[] = [];
    client.orders.create = async (params: any) => {
      const order = { id: `order_Burst${created.length + 1}`, amount: params.amount, currency: params.currency, status: 'created' };
      created.push(order);
      await new Promise((r) => setTimeout(r, 400)); // a realistic gateway delay, so requests overlap
      return order;
    };
    client.orders.fetch = async (id: string) => created.find((o) => o.id === id);
    const payload = {
      items: [{ productId: 'robusta-bananas', quantity: 3 }],
      customerDetails: { fullName: 'Alice A', email: 'alice@example.com', phone: '9876543210' },
      deliveryAddress: { address: '4 Residency Rd', city: 'Bengaluru', state: 'Karnataka', pinCode: '560025' },
    };
    try {
      const results = await Promise.all(
        [1, 2, 3, 4, 5].map(() => srv.request('POST', '/api/payments/create-order', { token: tokens.alice, json: payload }))
      );
      const statuses = results.map((r) => `${r.status}:${r.data.code || r.data.razorpayOrder?.id}`);
      assert.equal(created.length, 1, `Razorpay orders created: ${created.length} (${statuses})`);
      assert.equal(results.filter((r) => r.status === 201).length, 1, `${statuses}`);
      for (const r of results) {
        // Everyone else either waits their turn and reuses that order, or is asked to retry.
        const ok = r.status === 409 ? r.data.code === 'CHECKOUT_IN_PROGRESS' : r.data.razorpayOrder?.id === 'order_Burst1';
        assert.ok(ok, `unexpected response ${statuses}`);
      }
    } finally {
      delete process.env.RAZORPAY_KEY_ID;
      delete process.env.RAZORPAY_KEY_SECRET;
    }
  });

  test('cart/calculate uses server prices, ignores client prices', async () => {
    const res = await srv.request('POST', '/api/cart/calculate', {
      json: { items: [{ productId: 'kashmir-apples', quantity: 2, clientUnitPrice: 1 }], couponCode: 'FRESH10' },
    });
    assert.equal(res.status, 200);
    assert.equal(res.data.subtotal, 360);
    assert.equal(res.data.totalAmount, 324);
    assert.equal(res.data.deliveryFee, 0);
  });

  test('cart/calculate: a cart with only unavailable products totals ₹0, not ₹1', async () => {
    const res = await srv.request('POST', '/api/cart/calculate', {
      json: { items: [{ productId: 'no-such-fruit', quantity: 2 }] },
    });
    assert.equal(res.status, 200);
    assert.equal(res.data.subtotal, 0);
    assert.equal(res.data.totalAmount, 0);
    assert.equal(res.data.canCheckout, false);
    assert.equal(res.data.stockIssues.length, 1);
  });

  test('cart API: saved per user, validated, merged, cleared; requires sign-in', async () => {
    assert.equal((await srv.request('GET', '/api/cart')).status, 401);
    assert.equal((await srv.request('PUT', '/api/cart', { json: { items: [] } })).status, 401);

    const empty = await srv.request('GET', '/api/cart', { token: tokens.bob });
    assert.equal(empty.status, 200);
    assert.deepEqual(empty.data.items, []);

    const saved = await srv.request('PUT', '/api/cart', {
      token: tokens.bob,
      json: { items: [{ productId: 'kiwi', quantity: 2 }, { productId: 'kiwi', quantity: 1 }, { productId: 'kashmir-apples', quantity: 1 }] },
    });
    assert.equal(saved.status, 200);
    assert.deepEqual(saved.data.items, [{ productId: 'kiwi', quantity: 3 }, { productId: 'kashmir-apples', quantity: 1 }]);

    const doc = (await db.collection('carts').doc(uids.bob).get()).data()!;
    assert.equal(doc.userId, uids.bob);
    assert.equal(doc.items.length, 2);

    // Alice cannot see Bob's cart: each user only ever gets their own carts/{uid}.
    assert.deepEqual((await srv.request('GET', '/api/cart', { token: tokens.alice })).data.items, []);

    for (const items of [
      'not-an-array',
      [{ productId: 'kiwi', quantity: 0 }],
      [{ productId: 'kiwi', quantity: 101 }],
      [{ productId: '../etc', quantity: 1 }],
      Array.from({ length: 51 }, (_, i) => ({ productId: `p${i}`, quantity: 1 })),
    ]) {
      const bad = await srv.request('PUT', '/api/cart', { token: tokens.bob, json: { items } });
      assert.equal(bad.status, 400, `expected 400 for ${JSON.stringify(items).slice(0, 60)}`);
    }

    const cleared = await srv.request('PUT', '/api/cart', { token: tokens.bob, json: { items: [] } });
    assert.equal(cleared.status, 200);
    assert.deepEqual((await srv.request('GET', '/api/cart', { token: tokens.bob })).data.items, []);
  });

  test('admin: edit delivery details (validated, admin-only, locked once delivered)', async () => {
    await seedPendingOrder('ORD-DELIV', uids.alice, [['kiwi', 120, 1]]);
    await db.collection('orders').doc('ORD-DELIV').update({ paymentStatus: 'CAPTURED', orderStatus: 'Confirmed' });
    const details = {
      customerDetails: { fullName: 'Alice Kumar', email: 'alice.new@example.com', phone: '+91 98450 12345' },
      deliveryAddress: { address: '7 Residency Road, Flat 3B', city: 'Bengaluru', state: 'Karnataka', pinCode: '560025', instructions: 'Call on arrival' },
    };

    const asCustomer = await srv.request('PATCH', '/api/admin/orders/ORD-DELIV/delivery', { token: tokens.alice, json: details });
    assert.equal(asCustomer.status, 403);

    const badPin = await srv.request('PATCH', '/api/admin/orders/ORD-DELIV/delivery', {
      token: tokens.admin,
      json: { ...details, deliveryAddress: { ...details.deliveryAddress, pinCode: '12' } },
    });
    assert.equal(badPin.status, 400);

    const missing = await srv.request('PATCH', '/api/admin/orders/ORD-NOPE/delivery', { token: tokens.admin, json: details });
    assert.equal(missing.status, 404);

    const ok = await srv.request('PATCH', '/api/admin/orders/ORD-DELIV/delivery', { token: tokens.admin, json: details });
    assert.equal(ok.status, 200);
    const stored = await orderOf('ORD-DELIV');
    assert.equal(stored.deliveryAddress.pinCode, '560025');
    assert.equal(stored.deliveryAddress.instructions, 'Call on arrival');
    assert.equal(stored.customerDetails.phone, '9845012345'); // normalised like checkout
    assert.equal(stored.deliveryUpdatedBy, 'thekarthikmn@gmail.com');
    assert.equal(stored.paymentStatus, 'CAPTURED'); // nothing else touched
    assert.equal(stored.totalAmount, 120);

    // The customer sees the change on their own order page.
    const seen = await srv.request('GET', '/api/orders/ORD-DELIV', { token: tokens.alice });
    assert.equal(seen.data.order.deliveryAddress.address, '7 Residency Road, Flat 3B');

    await db.collection('orders').doc('ORD-DELIV').update({ orderStatus: 'Delivered' });
    const locked = await srv.request('PATCH', '/api/admin/orders/ORD-DELIV/delivery', { token: tokens.admin, json: details });
    assert.equal(locked.status, 400);
    assert.equal(locked.data.code, 'DELIVERY_LOCKED');
  });

  test('successful payment (signed webhook): order confirmed, stock deducted exactly once', async () => {
    const before = await stockOf('kiwi');
    const order = await seedPendingOrder('ORD-PAID1', uids.alice, [['kiwi', 150, 2]]);
    const amount = order.totalAmount * 100;

    const first = await srv.request('POST', '/api/payments/webhook', signedWebhook(capturedEvent(order.razorpayOrderId, 'pay_P1', amount), 'evt_P1'));
    assert.equal(first.status, 200);
    assert.equal(first.data.event.status, 'PROCESSED');
    const o = await orderOf('ORD-PAID1');
    assert.equal(o.paymentStatus, 'CAPTURED');
    assert.equal(o.orderStatus, 'Confirmed');
    assert.equal(o.razorpayPaymentId, 'pay_P1');
    assert.equal(await stockOf('kiwi'), before - 2);
    const pay = (await db.collection('payments').doc('PAY-ORD-PAID1').get()).data()!;
    assert.equal(pay.status, 'CAPTURED');
    assert.equal(pay.signatureVerified, true);

    // Same event delivered again (Razorpay retry) -> duplicate, no second deduction.
    const dup = await srv.request('POST', '/api/payments/webhook', signedWebhook(capturedEvent(order.razorpayOrderId, 'pay_P1', amount), 'evt_P1'));
    assert.equal(dup.data.duplicate, true);
    // Different event for the same payment (order.paid) -> idempotent, no second deduction.
    const orderPaid = { ...capturedEvent(order.razorpayOrderId, 'pay_P1', amount), event: 'order.paid' };
    const again = await srv.request('POST', '/api/payments/webhook', signedWebhook(orderPaid, 'evt_P1b'));
    assert.equal(again.status, 200);
    assert.match(again.data.event.summary, /already paid/);
    assert.equal(await stockOf('kiwi'), before - 2);

    // Late payment.failed must not downgrade a captured order.
    const lateFail = { event: 'payment.failed', payload: { payment: { entity: { id: 'pay_P0', order_id: order.razorpayOrderId, amount, currency: 'INR', status: 'failed' } } } };
    const stale = await srv.request('POST', '/api/payments/webhook', signedWebhook(lateFail, 'evt_P1c'));
    assert.equal(stale.data.event.status, 'IGNORED_STALE');
    assert.equal((await orderOf('ORD-PAID1')).paymentStatus, 'CAPTURED');
  });

  test('concurrent duplicate payment events deduct stock exactly once (transaction)', async () => {
    const before = await stockOf('pineapple');
    const order = await seedPendingOrder('ORD-RACE', uids.alice, [['pineapple', 80, 3]]);
    const amount = order.totalAmount * 100;
    const results = await Promise.all(
      [1, 2, 3, 4, 5].map((n) =>
        srv.request('POST', '/api/payments/webhook', signedWebhook(capturedEvent(order.razorpayOrderId, 'pay_RACE', amount), `evt_race_${n}`))
      )
    );
    for (const r of results) assert.equal(r.status, 200);
    assert.equal(await stockOf('pineapple'), before - 3);
    assert.equal((await orderOf('ORD-RACE')).paymentStatus, 'CAPTURED');
  });

  test('failed payment (signed webhook) marks the pending order FAILED, stock untouched', async () => {
    const before = await stockOf('papaya');
    const order = await seedPendingOrder('ORD-FAIL', uids.alice, [['papaya', 70, 1]]);
    const evt = { event: 'payment.failed', payload: { payment: { entity: { id: 'pay_F1', order_id: order.razorpayOrderId, amount: order.totalAmount * 100, currency: 'INR', status: 'failed', error_description: 'Card declined' } } } };
    const res = await srv.request('POST', '/api/payments/webhook', signedWebhook(evt, 'evt_F1'));
    assert.equal(res.status, 200);
    const o = await orderOf('ORD-FAIL');
    assert.equal(o.paymentStatus, 'FAILED');
    assert.equal(o.orderStatus, 'Pending Payment');
    assert.equal((await db.collection('payments').doc('PAY-ORD-FAIL').get()).data()!.failureReason, 'Card declined');
    assert.equal(await stockOf('papaya'), before);
  });

  test('amount mismatch is rejected; forged signature and unknown orders are not processed', async () => {
    const order = await seedPendingOrder('ORD-MISMATCH', uids.alice, [['watermelon', 60, 1]]);
    const low = await srv.request('POST', '/api/payments/webhook', signedWebhook(capturedEvent(order.razorpayOrderId, 'pay_M1', 100), 'evt_M1'));
    assert.equal(low.data.event.status, 'REJECTED_AMOUNT_MISMATCH');
    assert.equal((await orderOf('ORD-MISMATCH')).paymentStatus, 'PENDING');

    const forged = signedWebhook(capturedEvent(order.razorpayOrderId, 'pay_M2', order.totalAmount * 100), 'evt_M2', 'attacker_secret');
    const f = await srv.request('POST', '/api/payments/webhook', forged);
    assert.equal(f.status, 400);
    assert.equal((await orderOf('ORD-MISMATCH')).paymentStatus, 'PENDING');

    const unknown = await srv.request('POST', '/api/payments/webhook', signedWebhook(capturedEvent('order_nope', 'pay_U', 1000), 'evt_U1'));
    assert.equal(unknown.data.event.status, 'IGNORED_UNKNOWN_ORDER');
  });

  test('orders: customers see only their own orders; others get 404', async () => {
    const own = await srv.request('GET', '/api/orders/ORD-PAID1', { token: tokens.alice });
    assert.equal(own.status, 200);
    assert.equal(own.data.payment.status, 'CAPTURED');
    const other = await srv.request('GET', '/api/orders/ORD-PAID1', { token: tokens.bob });
    assert.equal(other.status, 404);
    const status = await srv.request('GET', '/api/payments/status/ORD-PAID1', { token: tokens.bob });
    assert.equal(status.status, 404);
    const list = await srv.request('GET', '/api/orders', { token: tokens.bob });
    assert.deepEqual(list.data.orders, []);
    const aliceList = await srv.request('GET', '/api/orders', { token: tokens.alice });
    assert.ok(aliceList.data.orders.length >= 4);
  });

  test('admin: unpaid orders cannot be confirmed or fulfilled; paid orders progress', async () => {
    const r1 = await srv.request('PATCH', '/api/admin/orders/ORD-MISMATCH/status', { token: tokens.admin, json: { orderStatus: 'Confirmed' } });
    assert.equal(r1.status, 400);
    const r2 = await srv.request('PATCH', '/api/admin/orders/ORD-MISMATCH/status', { token: tokens.admin, json: { orderStatus: 'Preparing' } });
    assert.equal(r2.status, 400);
    const r3 = await srv.request('PATCH', '/api/admin/orders/ORD-PAID1/status', { token: tokens.admin, json: { orderStatus: 'Preparing' } });
    assert.equal(r3.status, 200);
    assert.equal(r3.data.order.orderStatus, 'Preparing');
    const r4 = await srv.request('PATCH', '/api/admin/orders/ORD-PAID1/status', { token: tokens.alice, json: { orderStatus: 'Delivered' } });
    assert.equal(r4.status, 403);
  });

  test('admin: product validation rejects bad price / script image URLs', async () => {
    const bad = await srv.request('POST', '/api/admin/products', {
      token: tokens.admin,
      json: { name: 'Bad', category: 'Berries', description: 'x', price: 0, unit: 'kg', stock: 1 },
    });
    assert.equal(bad.status, 400);
    const js = await srv.request('POST', '/api/admin/products', {
      token: tokens.admin,
      json: { name: 'Guava', category: 'Tropical Fruits', description: 'Pink guava', price: 90, unit: 'kg', stock: 5, imageUrl: 'javascript:alert(1)' },
    });
    assert.equal(js.status, 400);
    const ok = await srv.request('POST', '/api/admin/products', {
      token: tokens.admin,
      json: { name: 'Guava', category: 'Tropical Fruits', description: 'Pink guava', price: 90, unit: 'kg', stock: 5 },
    });
    assert.equal(ok.status, 201);
    const put = await srv.request('PUT', `/api/admin/products/${ok.data.product.id}`, { token: tokens.admin, json: { price: 95 } });
    assert.equal(put.data.product.price, 95);
  });

  // --- Cancellation, refunds and stock ----------------------------------------------------------
  // Razorpay's refund API is replaced by a stand-in; everything else is the real code path.
  type FakeRefund = { id: string; payment_id: string; amount: number; status: string; notes: Record<string, string> };
  const fakeRazorpay = { mode: 'processed' as 'processed' | 'pending' | 'reject' | 'timeout', refunds: [] as FakeRefund[] };
  let emails: Array<{ to: string; subject: string }> = [];
  const refundOf = async (id: string) => (await db.collection('refunds').doc(id).get()).data()!;
  const settleEmails = () => new Promise((r) => setTimeout(r, 20));

  async function withFakeRazorpay(run: () => Promise<void>) {
    process.env.RAZORPAY_KEY_ID = 'rzp_test_RefundFake01';
    process.env.RAZORPAY_KEY_SECRET = 'not-a-real-secret';
    const { getRazorpayClient } = await import('../server/razorpay.ts');
    const { captureEmailsForTests } = await import('../server/email.ts');
    const client = getRazorpayClient().client as any;
    client.payments.refund = async (paymentId: string, params: any) => {
      if (fakeRazorpay.mode === 'reject') throw { statusCode: 400, error: { description: 'Not enough balance' } };
      const refund = { id: `rfnd_${fakeRazorpay.refunds.length + 1}`, payment_id: paymentId, amount: params.amount, notes: params.notes, status: 'pending' };
      if (fakeRazorpay.mode !== 'pending') refund.status = 'processed';
      fakeRazorpay.refunds.push(refund);
      if (fakeRazorpay.mode === 'timeout') throw new Error('socket hang up');
      return refund;
    };
    client.payments.fetchMultipleRefund = async (paymentId: string) => ({ items: fakeRazorpay.refunds.filter((r) => r.payment_id === paymentId) });
    client.refunds.fetch = async (id: string) => fakeRazorpay.refunds.find((r) => r.id === id);
    client.orders.fetchPayments = async () => ({ items: [] });
    emails = [];
    fakeRazorpay.mode = 'processed';
    captureEmailsForTests((mail) => emails.push(mail));
    try {
      await run();
    } finally {
      captureEmailsForTests(null);
      delete process.env.RAZORPAY_KEY_ID;
      delete process.env.RAZORPAY_KEY_SECRET;
    }
  }
  async function paidOrder(id: string, qty = 2) {
    const order = await seedPendingOrder(id, uids.alice, [['papaya-test', 50, qty]]);
    const paid = await srv.request('POST', '/api/payments/webhook', signedWebhook(capturedEvent(order.razorpayOrderId, `pay_${id}`, order.totalAmount * 100), `evt_${id}`));
    assert.equal(paid.data.event.status, 'PROCESSED');
    return order;
  }
  const setTestStock = (stock: number) =>
    db.collection('products').doc('papaya-test').set({
      id: 'papaya-test', name: 'Test Papaya', category: 'Tropical Fruits', description: 'x', price: 50, unit: 'kg', stock,
      imageUrl: '/x.jpg', featured: false, bestSeller: false, seasonal: false, enabled: true, origin: 'India',
      createdAt: '2026-01-01T00:00:00.000Z', updatedAt: '2026-01-01T00:00:00.000Z',
    });
  const refundEvent = (event: string, refund: FakeRefund, eventId: string, amount = refund.amount) =>
    srv.request('POST', '/api/payments/webhook', signedWebhook(
      { event, payload: { refund: { entity: { ...refund, amount, status: event.split('.')[1] } }, payment: { entity: { id: refund.payment_id } } } }, eventId));

  test('customer cancels a paid order: full refund, stock back once, emails sent', async () => {
    await withFakeRazorpay(async () => {
      await setTestStock(10);
      await paidOrder('ORD-CANCEL1', 3);
      assert.equal(await stockOf('papaya-test'), 7);

      assert.equal((await srv.request('POST', '/api/orders/ORD-CANCEL1/cancel', { token: tokens.bob, json: {} })).status, 404);
      const res = await srv.request('POST', '/api/orders/ORD-CANCEL1/cancel', { token: tokens.alice, json: {} });
      assert.equal(res.status, 200, JSON.stringify(res.data));
      assert.equal(res.data.order.orderStatus, 'Refunded');
      assert.equal(res.data.order.cancelledBy, 'customer');
      assert.equal(res.data.refund.amount, 150);
      assert.equal(await stockOf('papaya-test'), 10);

      const again = await srv.request('POST', '/api/orders/ORD-CANCEL1/cancel', { token: tokens.alice, json: {} });
      assert.equal(again.status, 409);
      assert.equal(await stockOf('papaya-test'), 10);
      await settleEmails();
      assert.deepEqual(emails.map((m) => m.subject.split(' – ')[0]), ['Order confirmed', 'Refund of ₹150 issued']);
      assert.equal(emails[0].to, 'buyer@example.com');
    });
  });

  test('customer cannot cancel once packing has started; nothing is refunded', async () => {
    await withFakeRazorpay(async () => {
      await setTestStock(10);
      await paidOrder('ORD-CANCEL2');
      await srv.request('PATCH', '/api/admin/orders/ORD-CANCEL2/status', { token: tokens.admin, json: { orderStatus: 'Preparing' } });
      const before = fakeRazorpay.refunds.length;
      const res = await srv.request('POST', '/api/orders/ORD-CANCEL2/cancel', { token: tokens.alice, json: {} });
      assert.equal(res.status, 409);
      assert.equal(fakeRazorpay.refunds.length, before);
      assert.equal((await orderOf('ORD-CANCEL2')).orderStatus, 'Preparing');
      assert.equal(await stockOf('papaya-test'), 8);
    });
  });

  test('unpaid order: customer cancels; a late payment does not take stock', async () => {
    await withFakeRazorpay(async () => {
      await setTestStock(10);
      const order = await seedPendingOrder('ORD-CANCEL3', uids.alice, [['papaya-test', 50, 2]]);
      const res = await srv.request('POST', '/api/orders/ORD-CANCEL3/cancel', { token: tokens.alice, json: {} });
      assert.equal(res.data.order.orderStatus, 'Cancelled');
      await srv.request('POST', '/api/payments/webhook', signedWebhook(capturedEvent(order.razorpayOrderId, 'pay_late', 10000), 'evt_late'));
      const late = await orderOf('ORD-CANCEL3');
      assert.equal(late.orderStatus, 'Cancelled');
      assert.equal(late.paymentStatus, 'CAPTURED');
      assert.equal(await stockOf('papaya-test'), 10);
    });
  });

  test('admin cancels then refunds: stock is restored once, only what was taken', async () => {
    await withFakeRazorpay(async () => {
      await setTestStock(1); // the order needs 2, so only 1 unit can be taken
      await paidOrder('ORD-CANCEL4');
      assert.equal(await stockOf('papaya-test'), 0);
      await srv.request('PATCH', '/api/admin/orders/ORD-CANCEL4/status', { token: tokens.admin, json: { orderStatus: 'Cancelled' } });
      assert.equal(await stockOf('papaya-test'), 1);
      const refund = await srv.request('POST', '/api/payments/PAY-ORD-CANCEL4/refund', { token: tokens.admin, json: {} });
      assert.equal(refund.status, 201);
      assert.equal(refund.data.order.orderStatus, 'Refunded');
      assert.equal(await stockOf('papaya-test'), 1);
    });
  });

  test('partial refund and refund after delivery do not touch stock', async () => {
    await withFakeRazorpay(async () => {
      await setTestStock(10);
      await paidOrder('ORD-PART');
      const part = await srv.request('POST', '/api/payments/PAY-ORD-PART/refund', { token: tokens.admin, json: { amount: 30 } });
      assert.equal(part.data.order.orderStatus, 'Confirmed');
      assert.equal(part.data.payment.status, 'PARTIALLY_REFUNDED');
      assert.equal(await stockOf('papaya-test'), 8);
      for (const orderStatus of ['Preparing', 'Out for Delivery', 'Delivered']) {
        assert.equal((await srv.request('PATCH', '/api/admin/orders/ORD-PART/status', { token: tokens.admin, json: { orderStatus } })).status, 200);
      }
      const rest = await srv.request('POST', '/api/payments/PAY-ORD-PART/refund', { token: tokens.admin, json: {} });
      assert.equal(rest.data.refund.amount, 70);
      assert.equal(rest.data.payment.status, 'REFUNDED');
      assert.equal(await stockOf('papaya-test'), 8);
    });
  });

  test('pending refund is completed by the refund.processed webhook', async () => {
    await withFakeRazorpay(async () => {
      await setTestStock(10);
      await paidOrder('ORD-RPEND');
      fakeRazorpay.mode = 'pending';
      const res = await srv.request('POST', '/api/payments/PAY-ORD-RPEND/refund', { token: tokens.admin, json: {} });
      assert.equal(res.data.refund.status, 'PENDING');
      const gateway = fakeRazorpay.refunds.at(-1)!;

      const wrong = await refundEvent('refund.processed', gateway, 'evt_r_wrong', 1);
      assert.equal(wrong.data.event.status, 'REJECTED_AMOUNT_MISMATCH');
      assert.equal((await refundOf(res.data.refund.refundId)).status, 'PENDING');

      assert.equal((await refundEvent('refund.processed', gateway, 'evt_r_ok')).data.event.status, 'PROCESSED');
      assert.equal((await refundOf(res.data.refund.refundId)).status, 'PROCESSED');
      const payment = (await db.collection('payments').doc('PAY-ORD-RPEND').get()).data()!;
      assert.equal(payment.refundedAmount, 100); // counted once
      assert.equal(await stockOf('papaya-test'), 10);

      const foreign = await refundEvent('refund.processed', { ...gateway, id: 'rfnd_other', notes: {} }, 'evt_r_other');
      assert.equal(foreign.data.event.status, 'IGNORED_UNKNOWN_ORDER');
    });
  });

  test('refund.failed webhook: balance is refundable again and the order is not left as Refunded', async () => {
    await withFakeRazorpay(async () => {
      await setTestStock(10);
      await paidOrder('ORD-RFAIL');
      fakeRazorpay.mode = 'pending';
      const res = await srv.request('POST', '/api/payments/PAY-ORD-RFAIL/refund', { token: tokens.admin, json: {} });
      await refundEvent('refund.failed', fakeRazorpay.refunds.at(-1)!, 'evt_r_fail');
      assert.equal((await refundOf(res.data.refund.refundId)).status, 'FAILED');
      const order = await orderOf('ORD-RFAIL');
      assert.equal(order.orderStatus, 'Cancelled');
      assert.equal(order.paymentStatus, 'CAPTURED');
      fakeRazorpay.mode = 'processed';
      const retry = await srv.request('POST', '/api/payments/PAY-ORD-RFAIL/refund', { token: tokens.admin, json: {} });
      assert.equal(retry.status, 201);
      assert.equal(retry.data.refund.amount, 100);
      assert.equal(await stockOf('papaya-test'), 10); // not restocked a second time
    });
  });

  test('refund refused by Razorpay is rolled back; a timeout stays pending until re-checked', async () => {
    await withFakeRazorpay(async () => {
      await setTestStock(10);
      await paidOrder('ORD-RERR');
      fakeRazorpay.mode = 'reject';
      const refused = await srv.request('POST', '/api/payments/PAY-ORD-RERR/refund', { token: tokens.admin, json: {} });
      assert.equal(refused.status, 502);
      assert.equal(refused.data.error, 'Not enough balance');
      assert.equal((await orderOf('ORD-RERR')).orderStatus, 'Confirmed');
      assert.equal(await stockOf('papaya-test'), 8);

      fakeRazorpay.mode = 'timeout';
      const unknown = await srv.request('POST', '/api/payments/PAY-ORD-RERR/refund', { token: tokens.admin, json: {} });
      assert.equal(unknown.data.code, 'REFUND_STATUS_UNKNOWN');
      const twice = await srv.request('POST', '/api/payments/PAY-ORD-RERR/refund', { token: tokens.admin, json: {} });
      assert.equal(twice.status, 400); // no double refund while the first is unresolved

      const pending = (await db.collection('refunds').where('localOrderId', '==', 'ORD-RERR').where('status', '==', 'PENDING').get()).docs[0].id;
      assert.equal((await srv.request('POST', `/api/admin/refunds/${pending}/sync`, { token: tokens.alice, json: {} })).status, 403);
      const synced = await srv.request('POST', `/api/admin/refunds/${pending}/sync`, { token: tokens.admin, json: {} });
      assert.equal(synced.data.refund.status, 'PROCESSED');
      assert.equal(synced.data.order.orderStatus, 'Refunded');
      assert.equal(await stockOf('papaya-test'), 10);
    });
  });

  // --- Coupons, delivery area, images, reviews, wishlist ----------------------------------------
  const checkoutBody = (extra: object = {}, pinCode = '560025') => ({
    items: [{ productId: 'robusta-bananas', quantity: 1 }],
    customerDetails: { fullName: 'Alice A', email: 'alice@example.com', phone: '9876543210' },
    deliveryAddress: { address: '4 Residency Rd', city: 'Bengaluru', state: 'Karnataka', pinCode },
    ...extra,
  });

  test('coupons: admin manages them; expired, off and unknown codes are refused', async () => {
    const save = (code: string, body: object, token = tokens.admin) => srv.request('PUT', `/api/admin/coupons/${code}`, { token, json: body });
    const coupon = { type: 'percent', value: 50, minSubtotal: 100, maxDiscount: 80, active: true, expiresAt: '' };
    assert.equal((await save('HALF', coupon, tokens.alice)).status, 403);
    assert.equal((await save('HALF', { ...coupon, value: 101 })).status, 400);
    assert.equal((await save('HALF', coupon)).status, 200);

    const calc = (couponCode: string) =>
      srv.request('POST', '/api/cart/calculate', { json: { items: [{ productId: 'kashmir-apples', quantity: 2 }], couponCode } });
    assert.equal((await calc('half')).data.discount, 80);
    assert.equal((await srv.request('POST', '/api/coupons/validate', { json: { code: 'half' } })).data.coupon.code, 'HALF');

    await save('HALF', { ...coupon, expiresAt: '2020-01-01T00:00:00.000Z' });
    const expired = await calc('HALF');
    assert.equal(expired.data.discount, 0);
    assert.match(expired.data.couponError, /expired/);
    await withFakeRazorpay(async () => {
      const res = await srv.request('POST', '/api/payments/create-order', { token: tokens.alice, json: checkoutBody({ couponCode: 'HALF' }) });
      assert.equal(res.data.code, 'COUPON_INVALID');
    });
    await save('HALF', { ...coupon, active: false });
    assert.match((await calc('HALF')).data.couponError, /not valid/);

    // Deleted built-in coupons stay deleted.
    assert.equal((await srv.request('DELETE', '/api/admin/coupons/ORCHARD50', { token: tokens.admin })).status, 200);
    const codes = (await srv.request('GET', '/api/admin/coupons', { token: tokens.admin })).data.coupons.map((c: any) => c.code);
    assert.deepEqual(codes.sort(), ['FRESH10', 'HALF']);
  });

  test('delivery area: checkout is refused outside the configured PIN codes', async () => {
    const check = async (pin: string) => (await srv.request('GET', `/api/delivery/check?pinCode=${pin}`)).data.deliverable;
    assert.equal(await check('110001'), true); // nothing configured: everywhere
    assert.equal((await srv.request('GET', '/api/delivery/check?pinCode=012345')).status, 400);
    const save = (deliveryPinPrefixes: unknown, token = tokens.admin) =>
      srv.request('PUT', '/api/admin/settings', { token, json: { deliveryPinPrefixes } });
    assert.equal((await save(['560'], tokens.alice)).status, 403);
    assert.equal((await save(['56a'])).status, 400);
    assert.equal((await save(['560', '562114'])).status, 200);
    assert.deepEqual([await check('560038'), await check('562114'), await check('562115')], [true, true, false]);
    await withFakeRazorpay(async () => {
      const res = await srv.request('POST', '/api/payments/create-order', { token: tokens.alice, json: checkoutBody({}, '110001') });
      assert.equal(res.data.code, 'NOT_DELIVERABLE');
    });
    await save([]);
  });

  test('product images: real images only, admin only, served back unchanged', async () => {
    const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64');
    const upload = (body: Buffer, token: string, type = 'image/png') =>
      fetch(`${srv.base}/api/admin/images`, { method: 'POST', headers: { Authorization: `Bearer ${token}`, 'Content-Type': type }, body: new Uint8Array(body) });
    assert.equal((await upload(png, tokens.alice)).status, 403);
    assert.equal((await upload(Buffer.from('<svg onload="alert(1)"></svg>'), tokens.admin, 'image/svg+xml')).status, 400);
    assert.equal((await upload(Buffer.alloc(800 * 1024), tokens.admin)).status, 413);
    const ok = await upload(png, tokens.admin);
    assert.equal(ok.status, 201);
    const { imageUrl } = (await ok.json()) as { imageUrl: string };
    const served = await fetch(srv.base + imageUrl);
    assert.equal(served.headers.get('content-type'), 'image/png');
    assert.match(served.headers.get('cache-control')!, /immutable/);
    assert.deepEqual(Buffer.from(await served.arrayBuffer()), png);
  });

  test('reviews: only after delivery, one per customer, totals stay correct, no private data', async () => {
    const url = '/api/products/papaya-test/reviews';
    await setTestStock(10);
    const put = (token: string, body: object) => srv.request('PUT', `${url}/mine`, { token, json: body });
    assert.equal((await put(tokens.bob, { rating: 5 })).status, 403);
    // Alice received ORD-PART earlier; it was refunded after delivery, so deliver another order.
    await seedPendingOrder('ORD-REV', uids.alice, [['papaya-test', 50, 1]]);
    await db.collection('orders').doc('ORD-REV').update({ orderStatus: 'Delivered' });
    assert.equal((await put(tokens.alice, { rating: 6 })).status, 400);
    assert.equal((await put(tokens.alice, { rating: 5, comment: 'Sweet' })).status, 200);
    assert.equal((await put(tokens.alice, { rating: 3, comment: 'Okay' })).status, 200);
    const list = (await srv.request('GET', url)).data.reviews;
    assert.equal(list.length, 1);
    assert.equal(list[0].rating, 3);
    assert.ok(!JSON.stringify(list).includes(uids.alice));
    let product = (await srv.request('GET', '/api/products/papaya-test')).data.product;
    assert.deepEqual([product.ratingCount, product.ratingSum], [1, 3]);

    assert.equal((await srv.request('DELETE', `/api/admin/reviews/${list[0].reviewId}`, { token: tokens.alice })).status, 403);
    assert.equal((await srv.request('DELETE', `/api/admin/reviews/${list[0].reviewId}`, { token: tokens.admin })).status, 200);
    product = (await srv.request('GET', '/api/products/papaya-test')).data.product;
    assert.deepEqual([product.ratingCount, product.ratingSum], [0, 0]);
  });

  test('wishlist: private per customer', async () => {
    const mine = async (token: string) => (await srv.request('GET', '/api/wishlist', { token })).data.productIds;
    assert.equal((await srv.request('GET', '/api/wishlist')).status, 401);
    assert.equal((await srv.request('PUT', '/api/wishlist/no-such-fruit', { token: tokens.alice })).status, 404);
    await srv.request('PUT', '/api/wishlist/kiwi', { token: tokens.alice });
    await srv.request('PUT', '/api/wishlist/kiwi', { token: tokens.alice });
    assert.deepEqual(await mine(tokens.alice), ['kiwi']);
    assert.deepEqual(await mine(tokens.bob), []);
    await srv.request('DELETE', '/api/wishlist/kiwi', { token: tokens.alice });
    assert.deepEqual(await mine(tokens.alice), []);
  });

  // --- Firestore security rules (client SDK path, enforced by the emulator) ---------------------
  const fsReq = (method: string, path: string, token: string | null, body?: object) =>
    fetch(`${fsBase()}/${path}`, {
      method,
      headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
      body: body ? JSON.stringify(body) : undefined,
    });
  const str = (v: string) => ({ stringValue: v });

  test('rules: customers cannot create orders directly (must go through the server)', async () => {
    const fields = {
      orderId: str('ORD-CLIENT'), customerId: str(uids.alice), currency: str('INR'),
      paymentStatus: str('PENDING'), orderStatus: str('Pending Payment'),
    };
    const res = await fsReq('POST', `orders?documentId=ORD-CLIENT`, tokens.alice, { fields });
    assert.equal(res.status, 403);
  });

  test('rules: customer can read own order but not another customer\'s', async () => {
    assert.equal((await fsReq('GET', 'orders/ORD-PAID1', tokens.alice)).status, 200);
    assert.equal((await fsReq('GET', 'orders/ORD-PAID1', tokens.bob)).status, 403);
    assert.equal((await fsReq('GET', 'orders/ORD-PAID1', null)).status, 403);
  });

  test('rules: customer cannot escalate role or write products/payments', async () => {
    const meSnap = (await db.collection('users').doc(uids.alice).get()).data()!;
    const fields: Record<string, unknown> = {};
    for (const [k, v] of Object.entries({ ...meSnap, role: 'admin' })) fields[k] = str(String(v));
    assert.equal((await fsReq('PATCH', `users/${uids.alice}`, tokens.alice, { fields })).status, 403);
    assert.equal((await fsReq('PATCH', 'products/kiwi?updateMask.fieldPaths=price', tokens.alice, { fields: { price: { integerValue: '1' } } })).status, 403);
    assert.equal((await fsReq('PATCH', 'payments/PAY-ORD-FAIL?updateMask.fieldPaths=status', tokens.alice, { fields: { status: str('CAPTURED') } })).status, 403);
    assert.equal((await fsReq('GET', 'checkoutSessions/anything', tokens.alice)).status, 403);
  });

  test('rules: public can read the catalogue', async () => {
    assert.equal((await fsReq('GET', 'products/kiwi', null)).status, 200);
  });
});
