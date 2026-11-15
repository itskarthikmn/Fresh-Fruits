import crypto from 'crypto';
import Razorpay from 'razorpay';
import { ConfigError } from './http.ts';

export interface RazorpayConfig {
  keyId: string;
  keySecret: string;
  webhookSecret: string;
}

const PLACEHOLDER_VALUES = new Set([
  'rzp_test_your_key_id_here',
  'your_razorpay_test_key_secret_here',
  'your_razorpay_webhook_secret_here',
]);

function readEnv(name: string): string {
  const value = (process.env[name] || '').trim();
  return PLACEHOLDER_VALUES.has(value) ? '' : value;
}

export function getRazorpayConfig(): RazorpayConfig {
  return {
    keyId: readEnv('RAZORPAY_KEY_ID'),
    keySecret: readEnv('RAZORPAY_KEY_SECRET'),
    webhookSecret: readEnv('RAZORPAY_WEBHOOK_SECRET'),
  };
}

export function getRazorpayStatus() {
  const { keyId, keySecret, webhookSecret } = getRazorpayConfig();
  const validKeyId = /^rzp_(test|live)_[A-Za-z0-9]+$/.test(keyId);
  return {
    apiKeysConfigured: validKeyId && keySecret.length > 0,
    mode: keyId.startsWith('rzp_live_') ? 'live' : keyId.startsWith('rzp_test_') ? 'test' : 'unset',
    webhookSecretConfigured: webhookSecret.length > 0,
  };
}

let cachedClient: { keyId: string; client: Razorpay } | null = null;

/** Returns an authenticated Razorpay client or throws a 503 ConfigError. No simulated fallback. */
export function getRazorpayClient(): { client: Razorpay; keyId: string; keySecret: string } {
  const { keyId, keySecret } = getRazorpayConfig();
  if (!getRazorpayStatus().apiKeysConfigured) {
    throw new ConfigError(
      'Online payments are not configured: RAZORPAY_KEY_ID / RAZORPAY_KEY_SECRET are missing on the server.'
    );
  }
  if (!cachedClient || cachedClient.keyId !== keyId) {
    cachedClient = { keyId, client: new Razorpay({ key_id: keyId, key_secret: keySecret }) };
  }
  return { client: cachedClient.client, keyId, keySecret };
}

function safeHexEqual(expectedHex: string, receivedHex: string): boolean {
  if (!/^[a-f0-9]+$/i.test(receivedHex)) return false;
  const a = Buffer.from(expectedHex, 'hex');
  const b = Buffer.from(receivedHex, 'hex');
  return a.length === b.length && a.length > 0 && crypto.timingSafeEqual(a, b);
}

/** Checkout callback signature: HMAC_SHA256(order_id + "|" + payment_id, key_secret). */
export function verifyPaymentSignature(
  razorpayOrderId: string,
  razorpayPaymentId: string,
  signature: string,
  keySecret: string
): boolean {
  if (!keySecret) return false;
  const expected = crypto
    .createHmac('sha256', keySecret)
    .update(`${razorpayOrderId}|${razorpayPaymentId}`)
    .digest('hex');
  return safeHexEqual(expected, signature);
}

/** Webhook signature: HMAC_SHA256(raw request body, webhook_secret). */
export function verifyWebhookSignature(
  rawBody: Buffer,
  signature: string,
  webhookSecret: string
): boolean {
  if (!webhookSecret) return false;
  const expected = crypto.createHmac('sha256', webhookSecret).update(rawBody).digest('hex');
  return safeHexEqual(expected, signature);
}
