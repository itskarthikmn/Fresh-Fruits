// Runs the real Express app with NO Firebase or Razorpay credentials (except a webhook secret)
// to prove the API fails closed with JSON errors and never simulates payments.
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { after, before, test } from 'node:test';
import { startServer } from './helpers.ts';

for (const key of [
  'FIREBASE_SERVICE_ACCOUNT_KEY',
  'GOOGLE_APPLICATION_CREDENTIALS',
  'FIRESTORE_EMULATOR_HOST',
  'FIREBASE_AUTH_EMULATOR_HOST',
  'RAZORPAY_KEY_ID',
  'RAZORPAY_KEY_SECRET',
]) {
  delete process.env[key];
}
process.env.RAZORPAY_WEBHOOK_SECRET = 'local_test_webhook_secret';

let srv: Awaited<ReturnType<typeof startServer>>;
before(async () => {
  const { default: app } = await import('../server/app.ts');
  srv = await startServer(app);
});
after(() => srv.close());

test('unknown /api routes return JSON 404, never HTML', async () => {
  const res = await srv.request('GET', '/api/does-not-exist');
  assert.equal(res.status, 404);
  assert.match(res.contentType, /application\/json/);
  assert.equal(res.data.code, 'API_NOT_FOUND');
});

test('health reports missing configuration without leaking values', async () => {
  const res = await srv.request('GET', '/api/health');
  assert.equal(res.status, 200);
  assert.equal(res.data.ok, false);
  assert.equal(res.data.firebase.projectId, 'fresh-fruits-23');
  assert.equal(res.data.firebase.databaseId, '(default)');
  assert.equal(res.data.firebase.firestoreConfigured, false);
  assert.equal(res.data.razorpay.apiKeysConfigured, false);
  assert.equal(res.data.razorpay.webhookSecretConfigured, true);
  assert.doesNotMatch(JSON.stringify(res.data), /local_test_webhook_secret/);
});

test('create-order without a token -> 401 JSON', async () => {
  const res = await srv.request('POST', '/api/payments/create-order', { json: { items: [] } });
  assert.equal(res.status, 401);
  assert.match(res.contentType, /application\/json/);
  assert.equal(res.data.code, 'AUTH_REQUIRED');
});

test('garbage and forged tokens are rejected by firebase-admin verifyIdToken (401, not 500/503)', async () => {
  const garbage = await srv.request('GET', '/api/auth/me', { token: 'not-a-real-token-at-all' });
  assert.equal(garbage.status, 401);
  assert.equal(garbage.data.code, 'INVALID_TOKEN');

  // Well-formed RS256 JWT for this project, already expired, signed with a key Google never issued.
  const { privateKey } = crypto.generateKeyPairSync('rsa', { modulusLength: 2048 });
  const now = Math.floor(Date.now() / 1000);
  const b64 = (o: object) => Buffer.from(JSON.stringify(o)).toString('base64url');
  const header = b64({ alg: 'RS256', typ: 'JWT', kid: 'forged-kid' });
  const payload = b64({
    iss: 'https://securetoken.google.com/fresh-fruits-23',
    aud: 'fresh-fruits-23',
    sub: 'attacker',
    user_id: 'attacker',
    email: 'thekarthikmn@gmail.com',
    email_verified: true,
    iat: now - 7200,
    exp: now - 3600,
    auth_time: now - 7200,
  });
  const sig = crypto.sign('RSA-SHA256', Buffer.from(`${header}.${payload}`), privateKey).toString('base64url');
  const forged = await srv.request('GET', '/api/admin/overview', { token: `${header}.${payload}.${sig}` });
  assert.equal(forged.status, 401);
  assert.equal(forged.data.code, 'INVALID_TOKEN');
});

test('removed simulation/self-elevation endpoints no longer exist', async () => {
  for (const path of ['/api/payments/sandbox-authorize', '/api/auth/toggle-demo-admin', '/api/admin/webhooks/simulate']) {
    const res = await srv.request('POST', path, { json: {} });
    assert.equal(res.status, 404, path);
    assert.equal(res.data.code, 'API_NOT_FOUND');
  }
});

test('webhook: missing or invalid signature -> 400, never processed', async () => {
  const body = JSON.stringify({ event: 'payment.captured', payload: {} });
  const missing = await srv.request('POST', '/api/payments/webhook', {
    body, headers: { 'Content-Type': 'application/json' },
  });
  assert.equal(missing.status, 400);
  const bad = await srv.request('POST', '/api/payments/webhook', {
    body, headers: { 'Content-Type': 'application/json', 'X-Razorpay-Signature': 'ab'.repeat(32) },
  });
  assert.equal(bad.status, 400);
  assert.equal(bad.data.code, 'INVALID_SIGNATURE');
});

test('webhook: valid signature over raw body passes verification (then needs Firestore -> 503)', async () => {
  const body = '{"event":"payment.captured",  "payload": {"payment": {"entity": {"id": "pay_x", "order_id": "order_x"}}}}';
  const sig = crypto.createHmac('sha256', 'local_test_webhook_secret').update(body).digest('hex');
  const res = await srv.request('POST', '/api/payments/webhook', {
    body, headers: { 'Content-Type': 'application/json', 'X-Razorpay-Signature': sig, 'X-Razorpay-Event-Id': 'evt_test_1' },
  });
  assert.equal(res.status, 503);
  assert.equal(res.data.code, 'SERVER_NOT_CONFIGURED');
});

test('malformed JSON body -> 400 JSON', async () => {
  const res = await srv.request('POST', '/api/cart/calculate', {
    body: '{"items": [', headers: { 'Content-Type': 'application/json' },
  });
  assert.equal(res.status, 400);
  assert.match(res.contentType, /application\/json/);
});

test('catalogue without Firestore credentials -> 503 JSON (not a crash)', async () => {
  const res = await srv.request('GET', '/api/products');
  assert.equal(res.status, 503);
  assert.equal(res.data.code, 'SERVER_NOT_CONFIGURED');
});
