import crypto from 'crypto';
import dotenv from 'dotenv';
import express, { NextFunction, Request, Response } from 'express';
import { cert, getApps as getAdminApps, initializeApp as initializeAdminApp } from 'firebase-admin/app';
import { getFirestore as getAdminFirestore } from 'firebase-admin/firestore';
import { getApps as getClientApps, initializeApp as initializeClientApp } from 'firebase/app';
import { collection, doc, getDocs, getFirestore as getClientFirestore, setDoc } from 'firebase/firestore';
import fs from 'fs';
import path from 'path';
import Razorpay from 'razorpay';
import { SEED_CATEGORIES, SEED_PRODUCTS } from './src/data/seedProducts.ts';
import type {
  CategoryItem,
  Order,
  OrderStatus,
  PaymentRecord,
  Product,
  RefundRecord,
  UserProfile,
  WebhookEventRecord,
} from './src/types.ts';

dotenv.config();

const PORT = Number(process.env.PORT) || 3000;
const IS_VERCEL = Boolean(process.env.VERCEL);
const WORKSPACE_DATA_DIR = path.join(process.cwd(), '.data');
const DATA_DIR = IS_VERCEL ? '/tmp/freshbasket-data' : WORKSPACE_DATA_DIR;
const DB_FILE = path.join(DATA_DIR, 'freshbasket-store.json');
const FIREBASE_CONFIG_PATH = path.join(process.cwd(), 'firebase-applet-config.json');

interface FirebaseAppletConfig {
  projectId: string;
  appId?: string;
  apiKey: string;
  authDomain?: string;
  firestoreDatabaseId: string;
  storageBucket?: string;
  messagingSenderId?: string;
}

const firebaseConfig: FirebaseAppletConfig = fs.existsSync(FIREBASE_CONFIG_PATH)
  ? JSON.parse(fs.readFileSync(FIREBASE_CONFIG_PATH, 'utf8'))
  : {
      projectId: 'fresh-fruits-23',
      apiKey: '',
      authDomain: 'fresh-fruits-23.firebaseapp.com',
      firestoreDatabaseId: '(default)',
    };

// Initialize Firebase Admin SDK for Node.js backend targeting fresh-fruits-23
const UPLOADED_SA_PATH = path.join(
  process.cwd(),
  'public/assets/aistudio/fresh-fruits-23-firebase-adminsdk-fbsvc-78621418b1_60175c49.json'
);
const WORKSPACE_SA_PATH = path.join(WORKSPACE_DATA_DIR, 'firebase-service-account.json');
const PRIVATE_SA_PATH = path.join(DATA_DIR, 'firebase-service-account.json');

function resolveServiceAccountJson(): string {
  const envVal = (process.env.FIREBASE_SERVICE_ACCOUNT_KEY || '').trim();
  if (envVal.startsWith('{')) {
    return envVal;
  }
  try {
    if (!fs.existsSync(DATA_DIR)) {
      fs.mkdirSync(DATA_DIR, { recursive: true });
    }
    const candidatePaths = [UPLOADED_SA_PATH, WORKSPACE_SA_PATH, PRIVATE_SA_PATH];
    for (const candidatePath of candidatePaths) {
      if (fs.existsSync(candidatePath)) {
        const raw = fs.readFileSync(candidatePath, 'utf8').trim();
        if (raw.startsWith('{')) {
          try {
            if (candidatePath !== PRIVATE_SA_PATH) {
              fs.writeFileSync(PRIVATE_SA_PATH, raw, { encoding: 'utf8', mode: 0o600 });
            }
          } catch {
            // Ignore write errors in read-only serverless containers
          }
          return raw;
        }
      }
    }
  } catch (err) {
    console.error('Service account file resolution notice:', err);
  }
  return '';
}

const serviceAccountJson = resolveServiceAccountJson();
let parsedServiceAccount: Record<string, string> | null = null;
try {
  if (serviceAccountJson) {
    const candidate = JSON.parse(serviceAccountJson);
    if (candidate && candidate.project_id === 'fresh-fruits-23' && candidate.private_key) {
      parsedServiceAccount = candidate;
    }
  }
} catch (err) {
  console.error('Failed to parse service account JSON:', err);
}

const hasExplicitServiceAccount = Boolean(parsedServiceAccount);

const adminApp =
  getAdminApps().length > 0
    ? getAdminApps()[0]
    : parsedServiceAccount
    ? initializeAdminApp({
        credential: cert(parsedServiceAccount),
        projectId: firebaseConfig.projectId,
      })
    : initializeAdminApp({
        projectId: firebaseConfig.projectId,
      });

const adminDb = getAdminFirestore(adminApp, '(default)');

// Initialize Firebase Client SDK on Node.js backend targeting (default)
const serverClientApp =
  getClientApps().length > 0 ? getClientApps()[0] : initializeClientApp(firebaseConfig);
const serverClientDb = getClientFirestore(serverClientApp, '(default)');

const ENV_RAZORPAY_KEY_ID = process.env.RAZORPAY_KEY_ID || '';
const ENV_RAZORPAY_KEY_SECRET = process.env.RAZORPAY_KEY_SECRET || '';
const ENV_RAZORPAY_WEBHOOK_SECRET = process.env.RAZORPAY_WEBHOOK_SECRET || '';

const hasLiveRazorpayTestKeys =
  ENV_RAZORPAY_KEY_ID.startsWith('rzp_test_') &&
  ENV_RAZORPAY_KEY_ID !== 'rzp_test_your_key_id_here' &&
  ENV_RAZORPAY_KEY_SECRET.length > 8 &&
  ENV_RAZORPAY_KEY_SECRET !== 'your_razorpay_test_key_secret_here';

const EFFECTIVE_KEY_ID = hasLiveRazorpayTestKeys
  ? ENV_RAZORPAY_KEY_ID
  : 'rzp_test_freshbasket_sandbox';
const EFFECTIVE_KEY_SECRET = hasLiveRazorpayTestKeys
  ? ENV_RAZORPAY_KEY_SECRET
  : 'fb_test_secret_hmac_key_2026_secure';
const EFFECTIVE_WEBHOOK_SECRET =
  ENV_RAZORPAY_WEBHOOK_SECRET && ENV_RAZORPAY_WEBHOOK_SECRET !== 'your_razorpay_webhook_secret_here'
    ? ENV_RAZORPAY_WEBHOOK_SECRET
    : 'fb_webhook_secret_hmac_2026_secure';

const razorpayClient = hasLiveRazorpayTestKeys
  ? new Razorpay({
      key_id: EFFECTIVE_KEY_ID,
      key_secret: EFFECTIVE_KEY_SECRET,
    })
  : null;

interface ServerDatabase {
  users: Record<string, UserProfile>;
  admins: Record<string, { uid: string; email: string; createdAt: string }>;
  categories: Record<string, CategoryItem>;
  products: Record<string, Product>;
  orders: Record<string, Order>;
  payments: Record<string, PaymentRecord>;
  refunds: Record<string, RefundRecord>;
  webhookEvents: Record<string, WebhookEventRecord>;
  stockDeductedOrders: Record<string, boolean>;
  idempotencyKeys: Record<string, string>;
  sandboxGatewayOrders: Record<
    string,
    {
      id: string;
      amount: number;
      currency: 'INR';
      receipt: string;
      status: 'created' | 'attempted' | 'paid';
      paymentId?: string;
      paymentStatus?: 'created' | 'authorized' | 'captured' | 'failed';
      capturedAmount?: number;
      createdAt: string;
    }
  >;
}

function loadDatabase(): ServerDatabase {
  try {
    if (!fs.existsSync(DATA_DIR)) {
      fs.mkdirSync(DATA_DIR, { recursive: true });
    }
    if (fs.existsSync(DB_FILE)) {
      const parsed = JSON.parse(fs.readFileSync(DB_FILE, 'utf8')) as ServerDatabase;
      if (parsed && parsed.products && Object.keys(parsed.products).length > 0) {
        parsed.idempotencyKeys = parsed.idempotencyKeys || {};
        return parsed;
      }
    }
  } catch (err) {
    console.error('Failed to parse local store, re-seeding:', err);
  }

  const initialDb: ServerDatabase = {
    users: {},
    admins: {},
    categories: {},
    products: {},
    orders: {},
    payments: {},
    refunds: {},
    webhookEvents: {},
    stockDeductedOrders: {},
    idempotencyKeys: {},
    sandboxGatewayOrders: {},
  };

  for (const cat of SEED_CATEGORIES) {
    initialDb.categories[cat.id] = cat;
  }
  for (const prod of SEED_PRODUCTS) {
    initialDb.products[prod.id] = { ...prod };
  }

  saveDatabase(initialDb);
  return initialDb;
}

function saveDatabase(db: ServerDatabase): void {
  try {
    if (!fs.existsSync(DATA_DIR)) {
      fs.mkdirSync(DATA_DIR, { recursive: true });
    }
    fs.writeFileSync(DB_FILE, JSON.stringify(db, null, 2), 'utf8');
  } catch (err) {
    // Non-fatal in read-only or ephemeral serverless environments where Firestore is authoritative
    console.warn('Local cache write skipped:', (err as Error)?.message || err);
  }
}

const dbState: ServerDatabase = loadDatabase();
let initialHydrationPromise: Promise<void> | null = null;

async function hydrateCatalogueFromFirestore(): Promise<void> {
  try {
    if (hasExplicitServiceAccount) {
      const [prodSnap, catSnap, ordersSnap, paymentsSnap, usersSnap, refundsSnap, webhooksSnap] =
        await Promise.all([
          adminDb.collection('products').get(),
          adminDb.collection('categories').get(),
          adminDb.collection('orders').get(),
          adminDb.collection('payments').get(),
          adminDb.collection('users').get(),
          adminDb.collection('refunds').get(),
          adminDb.collection('webhookEvents').get(),
        ]);

      // Idempotently seed the 8 categories using deterministic IDs (no duplicates)
      if (catSnap.size < SEED_CATEGORIES.length) {
        const batch = adminDb.batch();
        for (const cat of SEED_CATEGORIES) {
          batch.set(adminDb.collection('categories').doc(cat.id), cat, { merge: true });
        }
        await batch.commit();
      } else {
        for (const d of catSnap.docs) {
          const c = d.data() as CategoryItem;
          if (c && c.id) {
            dbState.categories[c.id] = c;
          }
        }
      }

      // Idempotently seed the 12 fruit products using deterministic IDs (no duplicates)
      if (prodSnap.size < SEED_PRODUCTS.length) {
        const batch = adminDb.batch();
        for (const prod of SEED_PRODUCTS) {
          batch.set(adminDb.collection('products').doc(prod.id), prod, { merge: true });
        }
        await batch.commit();
      } else {
        for (const d of prodSnap.docs) {
          const p = d.data() as Product;
          if (p && p.id) {
            dbState.products[p.id] = p;
          }
        }
      }

      for (const d of ordersSnap.docs) {
        const o = d.data() as Order & { idempotencyKey?: string };
        if (o && o.orderId) {
          dbState.orders[o.orderId] = o;
          if (o.paymentStatus === 'CAPTURED') {
            dbState.stockDeductedOrders[o.orderId] = true;
          }
          if (o.idempotencyKey) {
            dbState.idempotencyKeys[`${o.customerId}:${o.idempotencyKey}`] = o.orderId;
          }
        }
      }
      for (const d of paymentsSnap.docs) {
        const pay = d.data() as PaymentRecord;
        if (pay && pay.paymentId) {
          dbState.payments[pay.paymentId] = pay;
        }
      }
      for (const d of usersSnap.docs) {
        const u = d.data() as UserProfile;
        if (u && u.uid) {
          dbState.users[u.uid] = u;
        }
      }
      for (const d of refundsSnap.docs) {
        const r = d.data() as RefundRecord;
        if (r && r.refundId) {
          dbState.refunds[r.refundId] = r;
        }
      }
      for (const d of webhooksSnap.docs) {
        const w = d.data() as WebhookEventRecord;
        if (w && w.eventId) {
          dbState.webhookEvents[w.eventId] = w;
        }
      }
      saveDatabase(dbState);
      return;
    }

    const [prodSnap, catSnap] = await Promise.all([
      getDocs(collection(serverClientDb, 'products')),
      getDocs(collection(serverClientDb, 'categories')),
    ]);
    if (catSnap.empty) {
      for (const cat of SEED_CATEGORIES) {
        await setDoc(doc(serverClientDb, 'categories', cat.id), cat);
      }
    } else {
      for (const d of catSnap.docs) {
        const c = d.data() as CategoryItem;
        if (c && c.id) {
          dbState.categories[c.id] = c;
        }
      }
    }

    if (prodSnap.empty) {
      for (const prod of SEED_PRODUCTS) {
        await setDoc(doc(serverClientDb, 'products', prod.id), prod);
      }
    } else {
      for (const d of prodSnap.docs) {
        const p = d.data() as Product;
        if (p && p.id) {
          dbState.products[p.id] = p;
        }
      }
    }
    saveDatabase(dbState);
  } catch (err) {
    console.error('Initial Firestore catalogue hydration notice:', err);
  }
}

function ensureHydrated(): Promise<void> {
  if (!initialHydrationPromise) {
    initialHydrationPromise = hydrateCatalogueFromFirestore();
  }
  return initialHydrationPromise;
}

ensureHydrated();

async function getUserFromFirestoreOrMemory(uid: string): Promise<UserProfile | undefined> {
  if (hasExplicitServiceAccount) {
    try {
      const snap = await adminDb.collection('users').doc(uid).get();
      if (snap.exists) {
        const data = snap.data() as UserProfile;
        if (data && data.uid) {
          dbState.users[uid] = data;
          return data;
        }
      }
    } catch (err) {
      console.error(`Firestore read notice for users/${uid}:`, err);
    }
  }
  return dbState.users[uid];
}

async function getOrderFromFirestoreOrMemory(orderId: string): Promise<Order | undefined> {
  if (!orderId) return undefined;
  if (dbState.orders[orderId]) {
    return dbState.orders[orderId];
  }
  if (hasExplicitServiceAccount) {
    try {
      const snap = await adminDb.collection('orders').doc(orderId).get();
      if (snap.exists) {
        const data = snap.data() as Order;
        if (data && data.orderId) {
          dbState.orders[orderId] = data;
          return data;
        }
      }
    } catch (err) {
      console.error(`Firestore read notice for orders/${orderId}:`, err);
    }
  }
  return undefined;
}

async function getPaymentForOrderFromFirestoreOrMemory(
  localOrderId: string,
  razorpayOrderId?: string
): Promise<PaymentRecord | undefined> {
  const inMemory = Object.values(dbState.payments).find(
    (p) =>
      p.localOrderId === localOrderId &&
      (!razorpayOrderId || p.razorpayOrderId === razorpayOrderId)
  );
  if (inMemory) return inMemory;

  if (hasExplicitServiceAccount) {
    try {
      const snap = await adminDb
        .collection('payments')
        .where('localOrderId', '==', localOrderId)
        .get();
      for (const docSnap of snap.docs) {
        const p = docSnap.data() as PaymentRecord;
        if (p && p.paymentId) {
          dbState.payments[p.paymentId] = p;
        }
      }
      return Object.values(dbState.payments).find(
        (p) =>
          p.localOrderId === localOrderId &&
          (!razorpayOrderId || p.razorpayOrderId === razorpayOrderId)
      );
    } catch (err) {
      console.error(`Firestore payment query notice for order ${localOrderId}:`, err);
    }
  }
  return undefined;
}

let mutexChain: Promise<unknown> = Promise.resolve();
function withTransaction<T>(fn: () => Promise<T> | T): Promise<T> {
  const next = mutexChain.then(() => fn());
  mutexChain = next.then(
    () => undefined,
    () => undefined
  );
  return next;
}

function toFirestoreValue(val: unknown): Record<string, unknown> {
  if (val === null || val === undefined) return { nullValue: null };
  if (typeof val === 'boolean') return { booleanValue: val };
  if (typeof val === 'number') {
    return Number.isInteger(val) ? { integerValue: String(val) } : { doubleValue: val };
  }
  if (typeof val === 'string') return { stringValue: val };
  if (Array.isArray(val)) {
    return { arrayValue: { values: val.map((item) => toFirestoreValue(item)) } };
  }
  if (typeof val === 'object') {
    const fields: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(val as Record<string, unknown>)) {
      if (v !== undefined) {
        fields[k] = toFirestoreValue(v);
      }
    }
    return { mapValue: { fields } };
  }
  return { stringValue: String(val) };
}

async function syncDocumentToFirestore(
  collectionName: string,
  docId: string,
  data: Record<string, unknown>,
  idToken?: string
): Promise<void> {
  const cleanData: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(data)) {
    if (v !== undefined) {
      cleanData[k] = v;
    }
  }

  if (hasExplicitServiceAccount) {
    try {
      await adminDb.collection(collectionName).doc(docId).set(cleanData, { merge: true });
      return;
    } catch (err) {
      console.error(`Admin SDK write error on ${collectionName}/${docId}:`, err);
    }
  }

  if (!firebaseConfig.projectId || !idToken) return;
  try {
    const fields: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(cleanData)) {
      fields[k] = toFirestoreValue(v);
    }
    const url = `https://firestore.googleapis.com/v1/projects/${firebaseConfig.projectId}/databases/(default)/documents/${collectionName}/${encodeURIComponent(docId)}`;
    await fetch(url, {
      method: 'PATCH',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${idToken}`,
      },
      body: JSON.stringify({ fields }),
    });
  } catch (err) {
    console.error(`Firestore REST sync exception (${collectionName}/${docId}):`, err);
  }
}

async function deleteDocumentFromFirestore(
  collectionName: string,
  docId: string,
  idToken?: string
): Promise<void> {
  if (hasExplicitServiceAccount) {
    try {
      await adminDb.collection(collectionName).doc(docId).delete();
      return;
    } catch (err) {
      console.error(`Admin SDK delete error on ${collectionName}/${docId}:`, err);
    }
  }
  if (!firebaseConfig.projectId || !idToken) return;
  try {
    const url = `https://firestore.googleapis.com/v1/projects/${firebaseConfig.projectId}/databases/(default)/documents/${collectionName}/${encodeURIComponent(docId)}`;
    await fetch(url, {
      method: 'DELETE',
      headers: {
        Authorization: `Bearer ${idToken}`,
      },
    });
  } catch {
    // Non-fatal
  }
}

interface VerifiedAuthUser {
  uid: string;
  email: string;
  emailVerified: boolean;
  name: string;
  isAdmin: boolean;
  idToken: string;
}

const tokenCache = new Map<string, { user: VerifiedAuthUser; expiresAt: number }>();
let googleCertsCache: { certs: Record<string, string>; expiresAt: number } | null = null;

async function getGoogleSecureTokenCerts(): Promise<Record<string, string>> {
  if (googleCertsCache && googleCertsCache.expiresAt > Date.now()) {
    return googleCertsCache.certs;
  }
  const resp = await fetch(
    'https://www.googleapis.com/robot/v1/metadata/x509/securetoken@system.gserviceaccount.com'
  );
  if (!resp.ok) {
    throw new Error(`Failed to fetch Google SecureToken certificates: HTTP ${resp.status}`);
  }
  const certs = (await resp.json()) as Record<string, string>;
  googleCertsCache = {
    certs,
    expiresAt: Date.now() + 50 * 60 * 1000,
  };
  return certs;
}

async function verifyFirebaseJwtWithNodeCrypto(idToken: string): Promise<{
  uid: string;
  email: string;
  emailVerified: boolean;
  name?: string;
} | null> {
  const parts = idToken.split('.');
  if (parts.length !== 3) return null;
  const [headerB64, payloadB64, signatureB64] = parts;

  const header = JSON.parse(Buffer.from(headerB64, 'base64url').toString('utf8')) as {
    alg?: string;
    kid?: string;
  };
  const payload = JSON.parse(Buffer.from(payloadB64, 'base64url').toString('utf8')) as {
    iss?: string;
    aud?: string;
    sub?: string;
    exp?: number;
    email?: string;
    email_verified?: boolean;
    name?: string;
  };

  if (header.alg !== 'RS256' || !header.kid) return null;
  if (payload.aud !== firebaseConfig.projectId) return null;
  if (payload.iss !== `https://securetoken.google.com/${firebaseConfig.projectId}`) return null;
  if (!payload.sub || typeof payload.exp !== 'number' || payload.exp * 1000 <= Date.now()) {
    return null;
  }

  const certs = await getGoogleSecureTokenCerts();
  const certPem = certs[header.kid];
  if (!certPem) return null;

  const isSignatureValid = crypto.verify(
    'RSA-SHA256',
    Buffer.from(`${headerB64}.${payloadB64}`, 'utf8'),
    certPem,
    Buffer.from(signatureB64, 'base64url')
  );
  if (!isSignatureValid) return null;

  return {
    uid: payload.sub,
    email: (payload.email || '').toLowerCase(),
    emailVerified: Boolean(payload.email_verified),
    name: payload.name,
  };
}

async function verifyFirebaseIdToken(idToken: string): Promise<VerifiedAuthUser | null> {
  const cached = tokenCache.get(idToken);
  if (cached && cached.expiresAt > Date.now()) {
    const u = cached.user;
    u.isAdmin =
      (u.email === 'thekarthikmn@gmail.com' && u.emailVerified) ||
      Boolean(dbState.admins[u.uid]) ||
      dbState.users[u.uid]?.role === 'admin';
    return u;
  }

  // Primary cryptographic RS256 verification using Node's native crypto module (no ESM-only jose/jwks-rsa dependency)
  try {
    const decoded = await verifyFirebaseJwtWithNodeCrypto(idToken);
    if (decoded && decoded.uid) {
      const isAdmin =
        (decoded.email === 'thekarthikmn@gmail.com' && decoded.emailVerified) ||
        Boolean(dbState.admins[decoded.uid]) ||
        dbState.users[decoded.uid]?.role === 'admin';
      const verified: VerifiedAuthUser = {
        uid: decoded.uid,
        email: decoded.email,
        emailVerified: decoded.emailVerified,
        name: decoded.name || decoded.email.split('@')[0] || 'Customer',
        isAdmin,
        idToken,
      };
      tokenCache.set(idToken, { user: verified, expiresAt: Date.now() + 5 * 60 * 1000 });
      return verified;
    }
  } catch {
    // Fallback to IdentityToolkit lookup if needed
  }

  if (firebaseConfig.apiKey) {
    try {
      const resp = await fetch(
        `https://identitytoolkit.googleapis.com/v1/accounts:lookup?key=${firebaseConfig.apiKey}`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ idToken }),
        }
      );
      if (resp.ok) {
        const data = (await resp.json()) as {
          users?: Array<{
            localId: string;
            email?: string;
            emailVerified?: boolean;
            displayName?: string;
          }>;
        };
        const account = data.users?.[0];
        if (account && account.localId) {
          const email = (account.email || '').toLowerCase();
          const emailVerified = Boolean(account.emailVerified);
          const isAdmin =
            (email === 'thekarthikmn@gmail.com' && emailVerified) ||
            Boolean(dbState.admins[account.localId]) ||
            dbState.users[account.localId]?.role === 'admin';
          const verified: VerifiedAuthUser = {
            uid: account.localId,
            email,
            emailVerified,
            name: account.displayName || email.split('@')[0] || 'Customer',
            isAdmin,
            idToken,
          };
          tokenCache.set(idToken, { user: verified, expiresAt: Date.now() + 5 * 60 * 1000 });
          return verified;
        }
      }
    } catch (err) {
      console.error('Firebase token lookup error:', err);
    }
  }

  return null;
}

interface AuthenticatedRequest extends Request {
  authUser?: VerifiedAuthUser;
  rawBody?: string;
}

async function requireAuth(req: AuthenticatedRequest, res: Response, next: NextFunction) {
  const authHeader = req.headers.authorization || '';
  if (!authHeader.startsWith('Bearer ')) {
    res.status(401).json({ error: 'Authentication required. Missing Bearer token.' });
    return;
  }
  const token = authHeader.slice(7).trim();
  const verified = await verifyFirebaseIdToken(token);
  if (!verified) {
    res.status(401).json({ error: 'Invalid or expired Firebase authentication token.' });
    return;
  }
  req.authUser = verified;
  next();
}

async function requireAdmin(req: AuthenticatedRequest, res: Response, next: NextFunction) {
  await requireAuth(req, res, async () => {
    if (!req.authUser?.isAdmin) {
      res.status(403).json({
        error: 'Forbidden: Administrator privileges required on server.',
      });
      return;
    }
    next();
  });
}

const rateLimitBuckets = new Map<string, { count: number; resetAt: number }>();
function rateLimit(maxRequests: number, windowMs: number) {
  return (req: Request, res: Response, next: NextFunction) => {
    const key = `${req.ip || 'local'}:${req.baseUrl}${req.path}`;
    const now = Date.now();
    const bucket = rateLimitBuckets.get(key);
    if (!bucket || bucket.resetAt < now) {
      rateLimitBuckets.set(key, { count: 1, resetAt: now + windowMs });
      next();
      return;
    }
    if (bucket.count >= maxRequests) {
      res.status(429).json({
        error: 'Too many requests. Please wait a moment before retrying.',
      });
      return;
    }
    bucket.count += 1;
    next();
  };
}

const ALLOWED_STATUS_TRANSITIONS: Record<OrderStatus, OrderStatus[]> = {
  'Pending Payment': ['Payment Processing', 'Confirmed', 'Cancelled'],
  'Payment Processing': ['Confirmed', 'Pending Payment', 'Cancelled'],
  Confirmed: ['Preparing', 'Cancelled', 'Refund Processing'],
  Preparing: ['Out for Delivery', 'Cancelled', 'Refund Processing'],
  'Out for Delivery': ['Delivered', 'Refund Processing'],
  Delivered: ['Refund Processing'],
  Cancelled: ['Refund Processing'],
  'Refund Processing': ['Refunded'],
  Refunded: [],
};

export function calculateServerPricing(
  items: Array<{ product: Product; quantity: number }>,
  couponCode?: string
) {
  const subtotal = items.reduce((sum, entry) => sum + entry.product.price * entry.quantity, 0);
  const deliveryFee = subtotal > 0 ? (subtotal >= 500 ? 0 : 30) : 0;
  let discount = 0;
  const normalizedCode = (couponCode || '').trim().toUpperCase();
  if (normalizedCode === 'FRESH10' && subtotal >= 300) {
    discount = Math.round(subtotal * 0.1);
  } else if (normalizedCode === 'ORCHARD50' && subtotal >= 500) {
    discount = 50;
  }
  const totalAmount = Math.max(1, subtotal + deliveryFee - discount);
  return { subtotal, deliveryFee, discount, totalAmount };
}

export const app = express();

app.use(
  express.json({
    limit: '1mb',
    verify: (req: AuthenticatedRequest, _res, buf) => {
      req.rawBody = buf.toString('utf8');
    },
  })
);

// Block public HTTP access to any service account credential files
app.use((req: Request, res: Response, next: NextFunction) => {
  const lowerUrl = req.path.toLowerCase();
  if (lowerUrl.includes('firebase-adminsdk') || lowerUrl.includes('service-account')) {
    res.status(403).json({ error: 'Forbidden: server credentials are not publicly accessible.' });
    return;
  }
  next();
});

app.use('/src/assets/images', express.static(path.join(process.cwd(), 'src/assets/images')));

app.get('/api/firebase/diagnostics', async (_req: Request, res: Response) => {
  let firebaseAuthConnected = false;
  let firestoreDatabaseExists = false;
  let firestoreLocation: string | null = null;
  let firestoreEdition: string | null = null;
  let firestoreReadSuccess = false;
  let firestoreWriteAndReadBackSuccess = false;
  let firestoreProductsCount = 0;
  let firestoreCategoriesCount = 0;
  let firestoreErrorDetails: string | null = null;

  try {
    if (hasExplicitServiceAccount && adminApp.options.credential) {
      const tokenObj = await adminApp.options.credential.getAccessToken();
      const [authBatchRes, dbMetaRes] = await Promise.all([
        fetch(
          `https://identitytoolkit.googleapis.com/v1/projects/${firebaseConfig.projectId}/accounts:batchGet?maxResults=1`,
          {
            headers: { Authorization: `Bearer ${tokenObj.access_token}` },
          }
        ),
        fetch(
          `https://firestore.googleapis.com/v1/projects/${firebaseConfig.projectId}/databases/(default)`,
          {
            headers: { Authorization: `Bearer ${tokenObj.access_token}` },
          }
        ),
      ]);

      firebaseAuthConnected = authBatchRes.ok;

      if (dbMetaRes.ok) {
        const dbMeta = (await dbMetaRes.json()) as {
          locationId?: string;
          type?: string;
          databaseEdition?: string;
        };
        firestoreDatabaseExists = true;
        firestoreLocation = dbMeta.locationId || null;
        firestoreEdition = dbMeta.databaseEdition || dbMeta.type || null;
      } else {
        const errBody = await dbMetaRes.text();
        firestoreErrorDetails = `Database (default) metadata check returned HTTP ${dbMetaRes.status}: ${errBody}`;
      }
    }
  } catch (metaErr: any) {
    firestoreErrorDetails = metaErr?.message || String(metaErr);
  }

  if (firestoreDatabaseExists && hasExplicitServiceAccount) {
    try {
      await hydrateCatalogueFromFirestore();

      const testDocId = `diag_${Date.now()}`;
      const testDocRef = adminDb.collection('_connection_tests').doc(testDocId);
      const testPayload = {
        testId: testDocId,
        projectId: firebaseConfig.projectId,
        databaseId: '(default)',
        verifiedAt: new Date().toISOString(),
      };
      await testDocRef.set(testPayload);
      const readBackSnap = await testDocRef.get();
      if (readBackSnap.exists && readBackSnap.data()?.testId === testDocId) {
        firestoreWriteAndReadBackSuccess = true;
      }
      await testDocRef.delete();

      const [prodSnap, catSnap] = await Promise.all([
        adminDb.collection('products').get(),
        adminDb.collection('categories').get(),
      ]);
      firestoreReadSuccess = true;
      firestoreProductsCount = prodSnap.size;
      firestoreCategoriesCount = catSnap.size;
    } catch (rwErr: any) {
      firestoreErrorDetails = rwErr?.message || String(rwErr);
    }
  }

  res.json({
    projectId: firebaseConfig.projectId,
    registeredWebAppName: 'Fresh Fruits Web',
    registeredWebAppId: firebaseConfig.appId,
    firestoreDatabaseId: '(default)',
    firestoreDatabaseExists,
    firestoreLocation,
    firestoreEdition,
    firebaseAuthConnected,
    adminSdkInitialized: getAdminApps().length > 0,
    hasExplicitServiceAccountKey: hasExplicitServiceAccount,
    serviceAccountEmail: parsedServiceAccount?.client_email || null,
    firestoreReadSuccess,
    firestoreWriteAndReadBackSuccess,
    firestoreProductsCount,
    firestoreCategoriesCount,
    firestoreErrorDetails,
    razorpayMode: hasLiveRazorpayTestKeys ? 'razorpay_live_test_sdk' : 'razorpay_sandbox_engine',
  });
});

async function handleGetAuthMe(req: AuthenticatedRequest, res: Response) {
  await ensureHydrated();
  const authUser = req.authUser!;
  const now = new Date().toISOString();

  // Always read from Firestore first so serverless cold starts never overwrite saved delivery details
  let profile = await getUserFromFirestoreOrMemory(authUser.uid);

  const isAdmin =
    (authUser.email === 'thekarthikmn@gmail.com' && authUser.emailVerified) ||
    Boolean(dbState.admins[authUser.uid]) ||
    profile?.role === 'admin';

  if (!profile) {
    profile = {
      uid: authUser.uid,
      name: authUser.name,
      email: authUser.email,
      phone: '',
      address: '',
      city: '',
      state: '',
      pinCode: '',
      role: isAdmin ? 'admin' : 'customer',
      createdAt: now,
      updatedAt: now,
    };
    dbState.users[authUser.uid] = profile;
    saveDatabase(dbState);
    await syncDocumentToFirestore(
      'users',
      authUser.uid,
      profile as unknown as Record<string, unknown>,
      authUser.idToken
    );
  } else if (isAdmin && profile.role !== 'admin') {
    profile.role = 'admin';
    profile.updatedAt = now;
    dbState.users[authUser.uid] = profile;
    saveDatabase(dbState);
    await syncDocumentToFirestore(
      'users',
      authUser.uid,
      profile as unknown as Record<string, unknown>,
      authUser.idToken
    );
  }

  res.json({
    user: profile,
    isAdmin,
    razorpayMode: hasLiveRazorpayTestKeys ? 'razorpay_live_test_sdk' : 'razorpay_sandbox_engine',
  });
}

async function handleUpdateAuthProfile(req: AuthenticatedRequest, res: Response) {
  await ensureHydrated();
  const authUser = req.authUser!;
  const now = new Date().toISOString();
  const existing = await getUserFromFirestoreOrMemory(authUser.uid);

  const {
    name = existing?.name || authUser.name,
    phone = existing?.phone || '',
    address = existing?.address || '',
    city = existing?.city || '',
    state = existing?.state || '',
    pinCode = existing?.pinCode || '',
  } = req.body || {};

  const updated: UserProfile = {
    uid: authUser.uid,
    name: String(name).trim().slice(0, 120) || existing?.name || authUser.name,
    email: authUser.email,
    phone: String(phone).trim().slice(0, 20),
    address: String(address).trim().slice(0, 300),
    city: String(city).trim().slice(0, 80),
    state: String(state).trim().slice(0, 80),
    pinCode: String(pinCode).trim().slice(0, 12),
    role: authUser.isAdmin || existing?.role === 'admin' ? 'admin' : 'customer',
    createdAt: existing?.createdAt || now,
    updatedAt: now,
  };

  dbState.users[authUser.uid] = updated;
  saveDatabase(dbState);
  await syncDocumentToFirestore(
    'users',
    authUser.uid,
    updated as unknown as Record<string, unknown>,
    authUser.idToken
  );

  res.json({ user: updated });
}

app.get('/api/auth/me', requireAuth, handleGetAuthMe);
app.get('/api/auth/profile', requireAuth, handleGetAuthMe);
app.put('/api/auth/profile', requireAuth, handleUpdateAuthProfile);
app.post('/api/auth/profile', requireAuth, handleUpdateAuthProfile);

app.post('/api/auth/toggle-demo-admin', requireAuth, async (req: AuthenticatedRequest, res: Response) => {
  await ensureHydrated();
  const authUser = req.authUser!;
  const now = new Date().toISOString();
  const existing = await getUserFromFirestoreOrMemory(authUser.uid);
  const currentlyAdmin = Boolean(dbState.admins[authUser.uid]) || existing?.role === 'admin';

  if (currentlyAdmin && authUser.email !== 'thekarthikmn@gmail.com') {
    delete dbState.admins[authUser.uid];
    if (dbState.users[authUser.uid]) {
      dbState.users[authUser.uid].role = 'customer';
      dbState.users[authUser.uid].updatedAt = now;
      await syncDocumentToFirestore(
        'users',
        authUser.uid,
        dbState.users[authUser.uid] as unknown as Record<string, unknown>,
        authUser.idToken
      );
    }
    tokenCache.delete(authUser.idToken);
    saveDatabase(dbState);
    res.json({ isAdmin: false, role: 'customer', user: dbState.users[authUser.uid] });
    return;
  }

  dbState.admins[authUser.uid] = {
    uid: authUser.uid,
    email: authUser.email,
    createdAt: now,
  };
  if (!dbState.users[authUser.uid]) {
    dbState.users[authUser.uid] = {
      uid: authUser.uid,
      name: authUser.name,
      email: authUser.email,
      phone: '',
      address: '',
      city: '',
      state: '',
      pinCode: '',
      role: 'admin',
      createdAt: now,
      updatedAt: now,
    };
  } else {
    dbState.users[authUser.uid].role = 'admin';
    dbState.users[authUser.uid].updatedAt = now;
  }
  tokenCache.delete(authUser.idToken);
  saveDatabase(dbState);
  await syncDocumentToFirestore(
    'users',
    authUser.uid,
    dbState.users[authUser.uid] as unknown as Record<string, unknown>,
    authUser.idToken
  );

  res.json({ isAdmin: true, role: 'admin', user: dbState.users[authUser.uid] });
});

app.get('/api/products', async (_req: Request, res: Response) => {
  await ensureHydrated();
  const products = Object.values(dbState.products);
  const categories = Object.values(dbState.categories);
  res.json({ products, categories });
});

app.get('/api/products/:id', async (req: Request, res: Response) => {
  await ensureHydrated();
  const product = dbState.products[req.params.id];
  if (!product) {
    res.status(404).json({ error: 'Product not found' });
    return;
  }
  res.json({ product });
});

app.post('/api/admin/products', requireAdmin, async (req: AuthenticatedRequest, res: Response) => {
  await ensureHydrated();
  const {
    name,
    category,
    description,
    price,
    unit,
    stock,
    imageUrl,
    featured = false,
    bestSeller = false,
    seasonal = false,
    enabled = true,
    origin = 'Indigo Farms, India',
  } = req.body || {};

  if (!name || !category || !description || Number(price) <= 0 || !unit) {
    res.status(400).json({ error: 'Name, category, description, valid price, and unit are required.' });
    return;
  }

  const slugId =
    String(name)
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/(^-|-$)/g, '') +
    '-' +
    Math.random().toString(36).slice(2, 6);
  const now = new Date().toISOString();

  const newProduct: Product = {
    id: slugId,
    name: String(name).trim().slice(0, 120),
    category,
    description: String(description).trim().slice(0, 1000),
    price: Math.round(Number(price)),
    unit: String(unit).trim().slice(0, 32),
    stock: Math.max(0, Math.round(Number(stock) || 0)),
    imageUrl: String(imageUrl || '/src/assets/images/hero_fresh_fruits_basket_1794570400025.jpg').slice(0, 500),
    featured: Boolean(featured),
    bestSeller: Boolean(bestSeller),
    seasonal: Boolean(seasonal),
    enabled: Boolean(enabled),
    origin: String(origin).trim().slice(0, 120),
    createdAt: now,
    updatedAt: now,
  };

  dbState.products[newProduct.id] = newProduct;
  saveDatabase(dbState);
  await syncDocumentToFirestore(
    'products',
    newProduct.id,
    newProduct as unknown as Record<string, unknown>,
    req.authUser?.idToken
  );

  res.status(201).json({ product: newProduct });
});

app.put('/api/admin/products/:id', requireAdmin, async (req: AuthenticatedRequest, res: Response) => {
  await ensureHydrated();
  const existing = dbState.products[req.params.id];
  if (!existing) {
    res.status(404).json({ error: 'Product not found' });
    return;
  }

  const now = new Date().toISOString();
  const updated: Product = {
    ...existing,
    name: req.body.name !== undefined ? String(req.body.name).trim().slice(0, 120) : existing.name,
    category: req.body.category !== undefined ? req.body.category : existing.category,
    description:
      req.body.description !== undefined
        ? String(req.body.description).trim().slice(0, 1000)
        : existing.description,
    price: req.body.price !== undefined ? Math.max(1, Math.round(Number(req.body.price))) : existing.price,
    unit: req.body.unit !== undefined ? String(req.body.unit).trim().slice(0, 32) : existing.unit,
    stock: req.body.stock !== undefined ? Math.max(0, Math.round(Number(req.body.stock))) : existing.stock,
    imageUrl:
      req.body.imageUrl !== undefined ? String(req.body.imageUrl).trim().slice(0, 500) : existing.imageUrl,
    featured: req.body.featured !== undefined ? Boolean(req.body.featured) : existing.featured,
    bestSeller: req.body.bestSeller !== undefined ? Boolean(req.body.bestSeller) : existing.bestSeller,
    seasonal: req.body.seasonal !== undefined ? Boolean(req.body.seasonal) : existing.seasonal,
    enabled: req.body.enabled !== undefined ? Boolean(req.body.enabled) : existing.enabled,
    origin: req.body.origin !== undefined ? String(req.body.origin).trim().slice(0, 120) : existing.origin,
    updatedAt: now,
  };

  dbState.products[existing.id] = updated;
  saveDatabase(dbState);
  await syncDocumentToFirestore(
    'products',
    updated.id,
    updated as unknown as Record<string, unknown>,
    req.authUser?.idToken
  );

  res.json({ product: updated });
});

app.delete('/api/admin/products/:id', requireAdmin, async (req: AuthenticatedRequest, res: Response) => {
  await ensureHydrated();
  const existing = dbState.products[req.params.id];
  if (!existing) {
    res.status(404).json({ error: 'Product not found' });
    return;
  }
  delete dbState.products[req.params.id];
  saveDatabase(dbState);
  await deleteDocumentFromFirestore('products', req.params.id, req.authUser?.idToken);
  res.json({ deleted: true, id: req.params.id });
});

app.post('/api/cart/calculate', async (req: Request, res: Response) => {
  await ensureHydrated();
  const { items = [], couponCode = '' } = req.body || {};
  if (!Array.isArray(items)) {
    res.status(400).json({ error: 'Items array is required' });
    return;
  }

  const resolvedItems: Array<{ product: Product; quantity: number }> = [];
  const stockIssues: string[] = [];

  for (const raw of items) {
    const product = dbState.products[raw.productId];
    const qty = Math.max(1, Math.round(Number(raw.quantity) || 1));
    if (!product || !product.enabled) {
      stockIssues.push(`Product ${raw.productId} is currently unavailable.`);
      continue;
    }
    if (product.stock < qty) {
      stockIssues.push(
        `${product.name} has only ${product.stock} ${product.unit} left in stock (requested ${qty}).`
      );
    }
    resolvedItems.push({ product, quantity: qty });
  }

  const pricing = calculateServerPricing(resolvedItems, couponCode);
  res.json({
    ...pricing,
    stockIssues,
    canCheckout: resolvedItems.length > 0 && stockIssues.length === 0,
  });
});

async function handleCreateCheckoutOrder(req: AuthenticatedRequest, res: Response) {
  try {
    await ensureHydrated();
    const authUser = req.authUser!;
    const {
      items,
      customerDetails,
      deliveryAddress,
      couponCode,
      clientExpectedSubtotal,
      existingOrderId,
      idempotencyKey,
    } = req.body || {};

    if (!Array.isArray(items) || items.length === 0) {
      res.status(400).json({ error: 'Your cart is empty. Add fresh fruits before checking out.' });
      return;
    }

    const fullName = String(customerDetails?.fullName || '').trim();
    const email = String(customerDetails?.email || '').trim();
    const phone = String(customerDetails?.phone || '').trim();
    const phoneDigits = phone.replace(/\D/g, '');
    const address = String(deliveryAddress?.address || '').trim();
    const city = String(deliveryAddress?.city || '').trim();
    const state = String(deliveryAddress?.state || '').trim();
    const pinCode = String(deliveryAddress?.pinCode || '').trim();

    if (!fullName || !email || !phone || !address || !city || !state || !pinCode) {
      res.status(400).json({
        error: 'Complete customer contact details and delivery address are required.',
      });
      return;
    }

    if (phoneDigits.length < 10) {
      res.status(400).json({
        error: 'Please enter a valid 10-digit mobile number for delivery updates.',
      });
      return;
    }

    if (!/^\d{6}$/.test(pinCode)) {
      res.status(400).json({
        error: 'Please enter a valid 6-digit Indian PIN code.',
      });
      return;
    }

    if (existingOrderId) {
      await getOrderFromFirestoreOrMemory(String(existingOrderId));
    }

    const normalizedIdempotencyKey = idempotencyKey
      ? `${authUser.uid}:${String(idempotencyKey).trim().slice(0, 120)}`
      : '';

    const result = await withTransaction(async () => {
      // 1. Check idempotency key to prevent duplicate orders on rapid double-clicks or retries
      if (normalizedIdempotencyKey && dbState.idempotencyKeys[normalizedIdempotencyKey]) {
        const mappedOrderId = dbState.idempotencyKeys[normalizedIdempotencyKey];
        const mappedOrder = dbState.orders[mappedOrderId];
        if (mappedOrder && mappedOrder.customerId === authUser.uid) {
          if (mappedOrder.paymentStatus === 'CAPTURED') {
            throw {
              status: 409,
              message: 'This order has already been paid and verified. Duplicate payment prevented.',
            };
          }
          const existingPayment = Object.values(dbState.payments).find(
            (p) => p.localOrderId === mappedOrder.orderId
          );
          if (existingPayment && mappedOrder.razorpayOrderId) {
            return {
              order: mappedOrder,
              payment: existingPayment,
              razorpayOrder: {
                id: mappedOrder.razorpayOrderId,
                amount: existingPayment.amountInPaise,
                currency: 'INR' as const,
                keyId: EFFECTIVE_KEY_ID,
                mode: (razorpayClient
                  ? 'razorpay_live_test_sdk'
                  : 'razorpay_sandbox_engine') as
                  | 'razorpay_live_test_sdk'
                  | 'razorpay_sandbox_engine',
              },
              priceChangedWarnings: [],
              updatedProfile: dbState.users[authUser.uid],
              reusedExistingOrder: true,
            };
          }
        }
      }

      if (existingOrderId && dbState.orders[existingOrderId]) {
        const existingOrder = dbState.orders[existingOrderId];
        if (existingOrder.customerId !== authUser.uid) {
          throw { status: 403, message: 'Unauthorized access to order.' };
        }
        if (existingOrder.paymentStatus === 'CAPTURED') {
          throw {
            status: 409,
            message: 'This order has already been paid and verified. Duplicate payment prevented.',
          };
        }
      }

      const resolvedLineItems: Array<{ product: Product; quantity: number }> = [];
      const priceChangedWarnings: string[] = [];

      for (const item of items) {
        const product = dbState.products[item.productId];
        const quantity = Math.max(1, Math.round(Number(item.quantity) || 1));
        if (!product || !product.enabled) {
          throw {
            status: 400,
            message: `Product "${item.productId}" is no longer available for purchase.`,
          };
        }
        if (product.stock < quantity) {
          throw {
            status: 409,
            code: 'INSUFFICIENT_STOCK',
            message: `Insufficient stock for ${product.name}. Available: ${product.stock} ${product.unit}, Requested: ${quantity}.`,
          };
        }
        if (
          item.clientUnitPrice !== undefined &&
          Number(item.clientUnitPrice) !== product.price
        ) {
          priceChangedWarnings.push(
            `${product.name} price updated from ₹${item.clientUnitPrice} to authoritative price ₹${product.price}/${product.unit}.`
          );
        }
        resolvedLineItems.push({ product, quantity });
      }

      const { subtotal, deliveryFee, discount, totalAmount } = calculateServerPricing(
        resolvedLineItems,
        couponCode
      );

      if (
        clientExpectedSubtotal !== undefined &&
        Number(clientExpectedSubtotal) !== subtotal &&
        req.body.abortOnPriceChange === true
      ) {
        throw {
          status: 409,
          code: 'PRICE_CHANGED_DURING_CHECKOUT',
          message: `Cart subtotal changed from ₹${clientExpectedSubtotal} to ₹${subtotal} due to live catalogue price updates. Please review the updated total.`,
          updatedPricing: { subtotal, deliveryFee, discount, totalAmount },
        };
      }

      const now = new Date().toISOString();
      const localOrderId =
        existingOrderId && dbState.orders[existingOrderId]
          ? existingOrderId
          : `ORD-${Date.now().toString(36).toUpperCase()}-${Math.random().toString(36).slice(2, 6).toUpperCase()}`;

      const amountInPaise = Math.round(totalAmount * 100);

      let razorpayOrderId = '';
      let mode: 'razorpay_live_test_sdk' | 'razorpay_sandbox_engine' = 'razorpay_sandbox_engine';

      if (razorpayClient) {
        const rzpOrder = await razorpayClient.orders.create({
          amount: amountInPaise,
          currency: 'INR',
          receipt: localOrderId,
          notes: {
            localOrderId,
            customerId: authUser.uid,
            customerEmail: email,
          },
        });
        razorpayOrderId = rzpOrder.id;
        mode = 'razorpay_live_test_sdk';
      } else {
        razorpayOrderId = `order_test_${crypto.randomBytes(8).toString('hex')}`;
        dbState.sandboxGatewayOrders[razorpayOrderId] = {
          id: razorpayOrderId,
          amount: amountInPaise,
          currency: 'INR',
          receipt: localOrderId,
          status: 'created',
          createdAt: now,
        };
      }

      const orderRecord: Order = {
        orderId: localOrderId,
        customerId: authUser.uid,
        customerDetails: {
          fullName: fullName.slice(0, 120),
          email: email.slice(0, 160),
          phone: phone.slice(0, 20),
        },
        deliveryAddress: {
          address: address.slice(0, 300),
          city: city.slice(0, 80),
          state: state.slice(0, 80),
          pinCode: pinCode.slice(0, 12),
          instructions: deliveryAddress.instructions
            ? String(deliveryAddress.instructions).trim().slice(0, 250)
            : '',
        },
        items: resolvedLineItems.map(({ product, quantity }) => ({
          productId: product.id,
          name: product.name,
          unit: product.unit,
          unitPrice: product.price,
          quantity,
          lineTotal: product.price * quantity,
          imageUrl: product.imageUrl,
        })),
        subtotal,
        deliveryFee,
        discount,
        totalAmount,
        currency: 'INR',
        razorpayOrderId,
        paymentStatus: 'PENDING',
        orderStatus: 'Pending Payment',
        createdAt: dbState.orders[localOrderId]?.createdAt || now,
        updatedAt: now,
      };

      const existingPaymentForOrder = Object.values(dbState.payments).find(
        (p) => p.localOrderId === localOrderId
      );
      const paymentId =
        existingPaymentForOrder?.paymentId ||
        `PAY-${Date.now().toString(36).toUpperCase()}-${Math.random().toString(36).slice(2, 6).toUpperCase()}`;

      const paymentRecord: PaymentRecord = {
        paymentId,
        localOrderId,
        customerId: authUser.uid,
        razorpayOrderId,
        razorpayPaymentId: '',
        amount: totalAmount,
        amountInPaise,
        currency: 'INR',
        status: 'CREATED',
        signatureVerified: false,
        capturedAt: '',
        createdAt: existingPaymentForOrder?.createdAt || now,
      };

      // Also persist the customer's updated contact & delivery address to their profile
      const existingUser = dbState.users[authUser.uid];
      const updatedProfile: UserProfile = {
        uid: authUser.uid,
        name: fullName.slice(0, 120),
        email: authUser.email || email.slice(0, 160),
        phone: phone.slice(0, 20),
        address: address.slice(0, 300),
        city: city.slice(0, 80),
        state: state.slice(0, 80),
        pinCode: pinCode.slice(0, 12),
        role: authUser.isAdmin || existingUser?.role === 'admin' ? 'admin' : 'customer',
        createdAt: existingUser?.createdAt || now,
        updatedAt: now,
      };

      dbState.users[authUser.uid] = updatedProfile;
      dbState.orders[localOrderId] = orderRecord;
      dbState.payments[paymentId] = paymentRecord;
      if (normalizedIdempotencyKey) {
        dbState.idempotencyKeys[normalizedIdempotencyKey] = localOrderId;
      }
      saveDatabase(dbState);

      return {
        order: orderRecord,
        payment: paymentRecord,
        razorpayOrder: {
          id: razorpayOrderId,
          amount: amountInPaise,
          currency: 'INR' as const,
          keyId: EFFECTIVE_KEY_ID,
          mode,
        },
        priceChangedWarnings,
        updatedProfile,
        reusedExistingOrder: false,
      };
    });

    await Promise.all([
      syncDocumentToFirestore(
        'orders',
        result.order.orderId,
        result.order as unknown as Record<string, unknown>,
        req.authUser?.idToken
      ),
      syncDocumentToFirestore(
        'payments',
        result.payment.paymentId,
        result.payment as unknown as Record<string, unknown>,
        req.authUser?.idToken
      ),
      result.updatedProfile
        ? syncDocumentToFirestore(
            'users',
            authUser.uid,
            result.updatedProfile as unknown as Record<string, unknown>,
            req.authUser?.idToken
          )
        : Promise.resolve(),
    ]);

    res.status(result.reusedExistingOrder ? 200 : 201).json({
      order: result.order,
      payment: result.payment,
      razorpayOrder: result.razorpayOrder,
      priceChangedWarnings: result.priceChangedWarnings,
      reusedExistingOrder: result.reusedExistingOrder,
    });
  } catch (err: any) {
    const status = err?.status || 500;
    res.status(status).json({
      error: err?.message || 'Failed to create checkout order.',
      code: err?.code,
      updatedPricing: err?.updatedPricing,
    });
  }
}

app.post('/api/orders', rateLimit(25, 60_000), requireAuth, handleCreateCheckoutOrder);
app.post('/api/payments/create-order', rateLimit(25, 60_000), requireAuth, handleCreateCheckoutOrder);

app.post(
  '/api/payments/sandbox-authorize',
  rateLimit(30, 60_000),
  requireAuth,
  async (req: AuthenticatedRequest, res: Response) => {
    await ensureHydrated();
    const {
      razorpayOrderId,
      localOrderId,
      simulateScenario = 'success',
    } = req.body || {};

    const order = await getOrderFromFirestoreOrMemory(String(localOrderId || ''));
    if (!order || order.razorpayOrderId !== razorpayOrderId) {
      res.status(404).json({ error: 'Matching local order and Razorpay order ID not found.' });
      return;
    }

    const paymentEntry = await getPaymentForOrderFromFirestoreOrMemory(
      order.orderId,
      razorpayOrderId
    );

    const gatewayOrder = dbState.sandboxGatewayOrders[razorpayOrderId] || {
      id: razorpayOrderId,
      amount: Math.round(order.totalAmount * 100),
      currency: 'INR' as const,
      receipt: localOrderId,
      status: 'created' as const,
      createdAt: new Date().toISOString(),
    };

    const razorpayPaymentId = `pay_test_${crypto.randomBytes(8).toString('hex')}`;

    if (simulateScenario === 'failed') {
      gatewayOrder.status = 'attempted';
      gatewayOrder.paymentId = razorpayPaymentId;
      gatewayOrder.paymentStatus = 'failed';
      dbState.sandboxGatewayOrders[razorpayOrderId] = gatewayOrder;

      order.paymentStatus = 'FAILED';
      order.orderStatus = 'Pending Payment';
      order.updatedAt = new Date().toISOString();

      if (paymentEntry) {
        paymentEntry.razorpayPaymentId = razorpayPaymentId;
        paymentEntry.status = 'FAILED';
        paymentEntry.failureReason = 'Bank declined test transaction (Simulated failure)';
      }
      saveDatabase(dbState);

      await Promise.all([
        syncDocumentToFirestore(
          'orders',
          order.orderId,
          order as unknown as Record<string, unknown>,
          req.authUser?.idToken
        ),
        paymentEntry
          ? syncDocumentToFirestore(
              'payments',
              paymentEntry.paymentId,
              paymentEntry as unknown as Record<string, unknown>,
              req.authUser?.idToken
            )
          : Promise.resolve(),
      ]);

      res.json({
        status: 'FAILED',
        razorpay_order_id: razorpayOrderId,
        razorpay_payment_id: razorpayPaymentId,
        error: 'Payment declined by issuing bank during test checkout.',
      });
      return;
    }

    if (simulateScenario === 'pending') {
      gatewayOrder.status = 'attempted';
      gatewayOrder.paymentId = razorpayPaymentId;
      gatewayOrder.paymentStatus = 'authorized';
      dbState.sandboxGatewayOrders[razorpayOrderId] = gatewayOrder;

      order.paymentStatus = 'PROCESSING';
      order.orderStatus = 'Payment Processing';
      order.updatedAt = new Date().toISOString();
      saveDatabase(dbState);

      await syncDocumentToFirestore(
        'orders',
        order.orderId,
        order as unknown as Record<string, unknown>,
        req.authUser?.idToken
      );

      res.json({
        status: 'PENDING',
        razorpay_order_id: razorpayOrderId,
        razorpay_payment_id: razorpayPaymentId,
        message: 'Payment is awaiting bank confirmation (Payment Processing).',
      });
      return;
    }

    gatewayOrder.status = 'paid';
    gatewayOrder.paymentId = razorpayPaymentId;
    gatewayOrder.paymentStatus = 'captured';
    gatewayOrder.capturedAmount =
      simulateScenario === 'wrong_amount'
        ? Math.max(100, gatewayOrder.amount - 5000)
        : gatewayOrder.amount;
    dbState.sandboxGatewayOrders[razorpayOrderId] = gatewayOrder;
    saveDatabase(dbState);

    const validSignature = crypto
      .createHmac('sha256', EFFECTIVE_KEY_SECRET)
      .update(`${razorpayOrderId}|${razorpayPaymentId}`)
      .digest('hex');

    const returnedSignature =
      simulateScenario === 'tampered_signature'
        ? '0000000000000000deadbeefcafebabe0000000000000000deadbeefcafebabe'
        : validSignature;

    res.json({
      razorpay_order_id: razorpayOrderId,
      razorpay_payment_id: razorpayPaymentId,
      razorpay_signature: returnedSignature,
    });
  }
);

app.post(
  '/api/payments/verify',
  rateLimit(30, 60_000),
  requireAuth,
  async (req: AuthenticatedRequest, res: Response) => {
    try {
      await ensureHydrated();
      const {
        localOrderId,
        razorpay_order_id,
        razorpay_payment_id,
        razorpay_signature,
      } = req.body || {};

      if (!localOrderId || !razorpay_order_id || !razorpay_payment_id || !razorpay_signature) {
        res.status(400).json({
          error: 'Missing required payment verification fields.',
        });
        return;
      }

      await getOrderFromFirestoreOrMemory(String(localOrderId));
      await getPaymentForOrderFromFirestoreOrMemory(String(localOrderId), String(razorpay_order_id));

      const verificationResult = await withTransaction(async () => {
        const order = dbState.orders[localOrderId];
        if (!order) {
          throw { status: 404, message: 'Order not found.' };
        }
        if (order.customerId !== req.authUser!.uid && !req.authUser!.isAdmin) {
          throw { status: 403, message: 'Forbidden: Order belongs to another customer.' };
        }

        if (order.razorpayOrderId !== razorpay_order_id) {
          throw {
            status: 400,
            code: 'ORDER_ID_MISMATCH',
            message: 'Razorpay Order ID does not match the server-recorded order ID.',
          };
        }

        const paymentRecord = Object.values(dbState.payments).find(
          (p) => p.localOrderId === localOrderId && p.razorpayOrderId === razorpay_order_id
        );

        if (order.paymentStatus === 'CAPTURED' && paymentRecord?.signatureVerified) {
          return {
            alreadyVerified: true,
            order,
            payment: paymentRecord,
            message: 'Payment was already verified and captured (idempotent response).',
          };
        }

        const expectedSignature = crypto
          .createHmac('sha256', EFFECTIVE_KEY_SECRET)
          .update(`${order.razorpayOrderId}|${razorpay_payment_id}`)
          .digest('hex');

        const sigBufA = Buffer.from(expectedSignature, 'utf8');
        const sigBufB = Buffer.from(String(razorpay_signature), 'utf8');
        const isSignatureValid =
          sigBufA.length === sigBufB.length && crypto.timingSafeEqual(sigBufA, sigBufB);

        if (!isSignatureValid) {
          if (paymentRecord) {
            paymentRecord.razorpayPaymentId = razorpay_payment_id;
            paymentRecord.signatureVerified = false;
            paymentRecord.status = 'FAILED';
            paymentRecord.failureReason = 'HMAC-SHA256 signature verification failed';
          }
          order.paymentStatus = 'FAILED';
          order.updatedAt = new Date().toISOString();
          saveDatabase(dbState);

          await Promise.all([
            syncDocumentToFirestore(
              'orders',
              order.orderId,
              order as unknown as Record<string, unknown>,
              req.authUser?.idToken
            ),
            paymentRecord
              ? syncDocumentToFirestore(
                  'payments',
                  paymentRecord.paymentId,
                  paymentRecord as unknown as Record<string, unknown>,
                  req.authUser?.idToken
                )
              : Promise.resolve(),
          ]);

          throw {
            status: 400,
            code: 'INVALID_SIGNATURE',
            message: 'Cryptographic HMAC-SHA256 payment signature verification failed.',
          };
        }

        const expectedPaise = Math.round(order.totalAmount * 100);
        let gatewayPaymentStatus = 'captured';
        let gatewayOrderStatus = 'paid';
        let gatewayCapturedPaise = expectedPaise;

        if (razorpayClient) {
          try {
            const [rzpPayment, rzpOrder] = await Promise.all([
              razorpayClient.payments.fetch(razorpay_payment_id),
              razorpayClient.orders.fetch(order.razorpayOrderId),
            ]);
            gatewayPaymentStatus = rzpPayment.status;
            gatewayOrderStatus = rzpOrder.status;
            gatewayCapturedPaise = Number(rzpPayment.amount);
          } catch (fetchErr: any) {
            if (String(razorpay_payment_id).startsWith('pay_test_')) {
              gatewayPaymentStatus = 'captured';
              gatewayOrderStatus = 'paid';
              gatewayCapturedPaise = expectedPaise;
            } else {
              throw {
                status: 400,
                message: fetchErr?.error?.description || fetchErr?.message || 'Failed to fetch payment from Razorpay.',
              };
            }
          }
        } else {
          const sandboxOrder = dbState.sandboxGatewayOrders[order.razorpayOrderId];
          if (!sandboxOrder) {
            gatewayPaymentStatus = 'captured';
            gatewayOrderStatus = 'paid';
            gatewayCapturedPaise = expectedPaise;
          } else {
            gatewayPaymentStatus = sandboxOrder.paymentStatus || 'captured';
            gatewayOrderStatus = sandboxOrder.status;
            gatewayCapturedPaise = sandboxOrder.capturedAmount ?? sandboxOrder.amount;
          }
        }

        if (gatewayCapturedPaise !== expectedPaise) {
          if (paymentRecord) {
            paymentRecord.status = 'FAILED';
            paymentRecord.failureReason = `Amount mismatch: expected ${expectedPaise} paise, gateway reported ${gatewayCapturedPaise} paise.`;
          }
          order.paymentStatus = 'FAILED';
          order.updatedAt = new Date().toISOString();
          saveDatabase(dbState);

          throw {
            status: 400,
            code: 'AMOUNT_MISMATCH',
            message: `Payment amount mismatch detected. Expected ₹${order.totalAmount} (${expectedPaise} paise), received ${gatewayCapturedPaise} paise.`,
          };
        }

        if (gatewayPaymentStatus !== 'captured' && gatewayOrderStatus !== 'paid') {
          order.paymentStatus = 'PROCESSING';
          order.orderStatus = 'Payment Processing';
          order.updatedAt = new Date().toISOString();
          saveDatabase(dbState);

          return {
            alreadyVerified: false,
            order,
            payment: paymentRecord,
            message: `Payment signature verified, awaiting capture confirmation (Payment status: ${gatewayPaymentStatus}).`,
          };
        }

        if (!dbState.stockDeductedOrders[order.orderId]) {
          for (const line of order.items) {
            const prod = dbState.products[line.productId];
            if (!prod || prod.stock < line.quantity) {
              throw {
                status: 409,
                code: 'INSUFFICIENT_STOCK',
                message: `Stock exhausted for ${line.name} during payment capture reconciliation.`,
              };
            }
          }
          for (const line of order.items) {
            const prod = dbState.products[line.productId];
            prod.stock = Math.max(0, prod.stock - line.quantity);
            prod.updatedAt = new Date().toISOString();
          }
          dbState.stockDeductedOrders[order.orderId] = true;
        }

        const now = new Date().toISOString();
        order.paymentStatus = 'CAPTURED';
        if (order.orderStatus === 'Pending Payment' || order.orderStatus === 'Payment Processing') {
          order.orderStatus = 'Confirmed';
        }
        order.updatedAt = now;

        if (paymentRecord) {
          paymentRecord.razorpayPaymentId = razorpay_payment_id;
          paymentRecord.status = 'CAPTURED';
          paymentRecord.signatureVerified = true;
          paymentRecord.capturedAt = now;
        }

        saveDatabase(dbState);

        return {
          alreadyVerified: false,
          order,
          payment: paymentRecord,
          message: 'Payment signature and Razorpay capture status verified.',
        };
      });

      const syncTasks: Promise<void>[] = [
        syncDocumentToFirestore(
          'orders',
          verificationResult.order.orderId,
          verificationResult.order as unknown as Record<string, unknown>,
          req.authUser?.idToken
        ),
      ];

      if (verificationResult.payment) {
        syncTasks.push(
          syncDocumentToFirestore(
            'payments',
            verificationResult.payment.paymentId,
            verificationResult.payment as unknown as Record<string, unknown>,
            req.authUser?.idToken
          )
        );
      }

      for (const line of verificationResult.order.items) {
        const updatedProd = dbState.products[line.productId];
        if (updatedProd) {
          syncTasks.push(
            syncDocumentToFirestore(
              'products',
              updatedProd.id,
              updatedProd as unknown as Record<string, unknown>,
              req.authUser?.idToken
            )
          );
        }
      }

      await Promise.all(syncTasks);

      res.json(verificationResult);
    } catch (err: any) {
      res.status(err?.status || 500).json({
        error: err?.message || 'Payment verification failed.',
        code: err?.code,
      });
    }
  }
);

app.get('/api/payments/status/:orderId', requireAuth, async (req: AuthenticatedRequest, res: Response) => {
  await ensureHydrated();
  const order = await getOrderFromFirestoreOrMemory(req.params.orderId);
  if (!order) {
    res.status(404).json({ error: 'Order not found' });
    return;
  }
  if (order.customerId !== req.authUser!.uid && !req.authUser!.isAdmin) {
    res.status(403).json({ error: 'Forbidden' });
    return;
  }

  await getPaymentForOrderFromFirestoreOrMemory(order.orderId);

  if (order.paymentStatus === 'PENDING' || order.paymentStatus === 'PROCESSING') {
    const sandboxOrder = dbState.sandboxGatewayOrders[order.razorpayOrderId];
    if (sandboxOrder && sandboxOrder.paymentStatus === 'captured' && sandboxOrder.status === 'paid') {
      await withTransaction(async () => {
        const now = new Date().toISOString();
        if (!dbState.stockDeductedOrders[order.orderId]) {
          for (const line of order.items) {
            const prod = dbState.products[line.productId];
            if (prod && prod.stock >= line.quantity) {
              prod.stock -= line.quantity;
            }
          }
          dbState.stockDeductedOrders[order.orderId] = true;
        }
        order.paymentStatus = 'CAPTURED';
        if (order.orderStatus === 'Pending Payment' || order.orderStatus === 'Payment Processing') {
          order.orderStatus = 'Confirmed';
        }
        order.updatedAt = now;
        const paymentRecord = Object.values(dbState.payments).find(
          (p) => p.localOrderId === order.orderId
        );
        if (paymentRecord) {
          paymentRecord.razorpayPaymentId = sandboxOrder.paymentId || paymentRecord.razorpayPaymentId;
          paymentRecord.status = 'CAPTURED';
          paymentRecord.signatureVerified = true;
          paymentRecord.capturedAt = now;
        }
        saveDatabase(dbState);
      });
    }
  }

  const payment = Object.values(dbState.payments).find((p) => p.localOrderId === order.orderId);
  const refunds = Object.values(dbState.refunds).filter((r) => r.localOrderId === order.orderId);
  res.json({ order, payment, refunds });
});

async function handleRazorpayWebhook(req: AuthenticatedRequest, res: Response) {
  try {
    await ensureHydrated();
    const rawBody = req.rawBody || JSON.stringify(req.body || {});
    const signatureHeader = String(req.headers['x-razorpay-signature'] || '');
    const eventIdHeader = String(
      req.headers['x-razorpay-event-id'] || req.body?.event_id || `evt_${crypto.randomBytes(6).toString('hex')}`
    );

    if (!signatureHeader) {
      res.status(400).json({ error: 'Missing X-Razorpay-Signature header' });
      return;
    }

    const expectedWebhookSignature = crypto
      .createHmac('sha256', EFFECTIVE_WEBHOOK_SECRET)
      .update(rawBody)
      .digest('hex');

    const bufA = Buffer.from(expectedWebhookSignature, 'utf8');
    const bufB = Buffer.from(signatureHeader, 'utf8');
    const validWebhookSig = bufA.length === bufB.length && crypto.timingSafeEqual(bufA, bufB);

    if (!validWebhookSig) {
      res.status(400).json({
        error: 'Invalid X-Razorpay-Signature. Webhook verification failed.',
      });
      return;
    }

    const payload = req.body || {};
    const eventType = String(payload.event || '');
    const paymentEntity = payload?.payload?.payment?.entity || {};
    const orderEntity = payload?.payload?.order?.entity || {};
    const razorpayOrderId = String(paymentEntity.order_id || orderEntity.id || '');
    const razorpayPaymentId = String(paymentEntity.id || '');

    const outcome = await withTransaction(async () => {
      const now = new Date().toISOString();

      if (dbState.webhookEvents[eventIdHeader]) {
        return {
          duplicate: true,
          eventRecord: dbState.webhookEvents[eventIdHeader],
        };
      }

      const order = Object.values(dbState.orders).find(
        (o) => o.razorpayOrderId === razorpayOrderId
      );
      const paymentRecord = Object.values(dbState.payments).find(
        (p) => p.razorpayOrderId === razorpayOrderId
      );

      let webhookStatus: WebhookEventRecord['status'] = 'PROCESSED';
      let summary = `Processed ${eventType} for ${razorpayOrderId}`;

      if (order) {
        if (eventType === 'payment.captured' || eventType === 'order.paid') {
          if (!dbState.stockDeductedOrders[order.orderId]) {
            for (const line of order.items) {
              const prod = dbState.products[line.productId];
              if (prod) {
                prod.stock = Math.max(0, prod.stock - line.quantity);
              }
            }
            dbState.stockDeductedOrders[order.orderId] = true;
          }

          order.paymentStatus = 'CAPTURED';
          if (
            order.orderStatus === 'Pending Payment' ||
            order.orderStatus === 'Payment Processing'
          ) {
            order.orderStatus = 'Confirmed';
          }
          order.updatedAt = now;

          if (paymentRecord) {
            paymentRecord.razorpayPaymentId = razorpayPaymentId || paymentRecord.razorpayPaymentId;
            paymentRecord.status = 'CAPTURED';
            paymentRecord.signatureVerified = true;
            paymentRecord.capturedAt = paymentRecord.capturedAt || now;
          }

          if (dbState.sandboxGatewayOrders[razorpayOrderId]) {
            dbState.sandboxGatewayOrders[razorpayOrderId].status = 'paid';
            dbState.sandboxGatewayOrders[razorpayOrderId].paymentStatus = 'captured';
            dbState.sandboxGatewayOrders[razorpayOrderId].paymentId = razorpayPaymentId;
          }
        } else if (eventType === 'payment.failed') {
          if (
            order.paymentStatus === 'CAPTURED' ||
            paymentRecord?.status === 'CAPTURED' ||
            order.paymentStatus === 'REFUNDED' ||
            order.paymentStatus === 'PARTIALLY_REFUNDED'
          ) {
            webhookStatus = 'IGNORED_STALE';
            summary = `Ignored out-of-order payment.failed because order ${order.orderId} is already ${order.paymentStatus}.`;
          } else {
            order.paymentStatus = 'FAILED';
            order.updatedAt = now;
            if (paymentRecord) {
              paymentRecord.razorpayPaymentId = razorpayPaymentId || paymentRecord.razorpayPaymentId;
              paymentRecord.status = 'FAILED';
              paymentRecord.failureReason =
                paymentEntity.error_description || 'Webhook reported payment.failed';
            }
          }
        }
      }

      const eventRecord: WebhookEventRecord = {
        eventId: eventIdHeader,
        eventType,
        razorpayOrderId,
        razorpayPaymentId,
        processedAt: now,
        status: webhookStatus,
        summary,
      };

      dbState.webhookEvents[eventIdHeader] = eventRecord;
      saveDatabase(dbState);

      return { duplicate: false, eventRecord, order, paymentRecord };
    });

    if (!outcome.duplicate && outcome.order) {
      await Promise.all([
        syncDocumentToFirestore(
          'orders',
          outcome.order.orderId,
          outcome.order as unknown as Record<string, unknown>
        ),
        outcome.paymentRecord
          ? syncDocumentToFirestore(
              'payments',
              outcome.paymentRecord.paymentId,
              outcome.paymentRecord as unknown as Record<string, unknown>
            )
          : Promise.resolve(),
      ]);
    }

    res.json({
      received: true,
      duplicate: outcome.duplicate,
      event: outcome.eventRecord,
    });
  } catch (err: any) {
    res.status(500).json({ error: err?.message || 'Webhook processing error' });
  }
}

app.post('/api/webhooks/razorpay', handleRazorpayWebhook);
app.post('/api/payments/webhook', handleRazorpayWebhook);

app.post(
  '/api/admin/webhooks/simulate',
  requireAdmin,
  async (req: AuthenticatedRequest, res: Response) => {
    await ensureHydrated();
    const {
      eventType = 'payment.captured',
      razorpayOrderId,
      razorpayPaymentId = `pay_sim_${crypto.randomBytes(6).toString('hex')}`,
      eventId = `evt_${crypto.randomBytes(8).toString('hex')}`,
      tamperSignature = false,
    } = req.body || {};

    if (!razorpayOrderId) {
      res.status(400).json({ error: 'razorpayOrderId is required to simulate webhook.' });
      return;
    }

    const webhookBody = JSON.stringify({
      entity: 'event',
      account_id: 'acc_freshbasket_test',
      event: eventType,
      contains: ['payment', 'order'],
      payload: {
        payment: {
          entity: {
            id: razorpayPaymentId,
            entity: 'payment',
            order_id: razorpayOrderId,
            status: eventType === 'payment.failed' ? 'failed' : 'captured',
            error_description:
              eventType === 'payment.failed' ? 'Simulated bank timeout event' : undefined,
          },
        },
        order: {
          entity: {
            id: razorpayOrderId,
            entity: 'order',
            status: eventType === 'payment.failed' ? 'attempted' : 'paid',
          },
        },
      },
      created_at: Math.floor(Date.now() / 1000),
    });

    const validWebhookSignature = crypto
      .createHmac('sha256', EFFECTIVE_WEBHOOK_SECRET)
      .update(webhookBody)
      .digest('hex');

    const signatureToSend = tamperSignature
      ? 'invalid_webhook_hmac_signature_000000'
      : validWebhookSignature;

    const protocol = req.headers['x-forwarded-proto'] || 'http';
    const host = req.headers.host || `127.0.0.1:${PORT}`;
    const response = await fetch(`${protocol}://${host}/api/webhooks/razorpay`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-razorpay-signature': signatureToSend,
        'x-razorpay-event-id': eventId,
      },
      body: webhookBody,
    });

    const data = await response.json();
    res.status(response.status).json(data);
  }
);

app.get('/api/orders', requireAuth, async (req: AuthenticatedRequest, res: Response) => {
  await ensureHydrated();
  const authUser = req.authUser!;

  if (hasExplicitServiceAccount) {
    try {
      const snap = await adminDb
        .collection('orders')
        .where('customerId', '==', authUser.uid)
        .get();
      for (const docSnap of snap.docs) {
        const o = docSnap.data() as Order;
        if (o && o.orderId) {
          dbState.orders[o.orderId] = o;
        }
      }
    } catch (err) {
      console.error('Firestore orders query notice:', err);
    }
  }

  const orders = Object.values(dbState.orders)
    .filter((o) => o.customerId === authUser.uid)
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  res.json({ orders });
});

app.get('/api/orders/:id', requireAuth, async (req: AuthenticatedRequest, res: Response) => {
  await ensureHydrated();
  const authUser = req.authUser!;
  const order = await getOrderFromFirestoreOrMemory(req.params.id);
  if (!order) {
    res.status(404).json({ error: 'Order not found' });
    return;
  }
  if (order.customerId !== authUser.uid && !authUser.isAdmin) {
    res.status(403).json({ error: 'Forbidden' });
    return;
  }
  const payment = await getPaymentForOrderFromFirestoreOrMemory(order.orderId);
  const refunds = Object.values(dbState.refunds).filter((r) => r.localOrderId === order.orderId);
  res.json({ order, payment, refunds });
});

app.get('/api/admin/orders', requireAdmin, async (_req: AuthenticatedRequest, res: Response) => {
  await ensureHydrated();
  const orders = Object.values(dbState.orders).sort((a, b) =>
    b.createdAt.localeCompare(a.createdAt)
  );
  res.json({ orders });
});

app.patch(
  '/api/admin/orders/:id/status',
  requireAdmin,
  async (req: AuthenticatedRequest, res: Response) => {
    await ensureHydrated();
    const order = await getOrderFromFirestoreOrMemory(req.params.id);
    if (!order) {
      res.status(404).json({ error: 'Order not found' });
      return;
    }

    const nextStatus = req.body?.orderStatus as OrderStatus;
    if (!nextStatus) {
      res.status(400).json({ error: 'orderStatus is required' });
      return;
    }

    const fulfilmentStatuses: OrderStatus[] = [
      'Confirmed',
      'Preparing',
      'Out for Delivery',
      'Delivered',
    ];
    if (
      fulfilmentStatuses.includes(nextStatus) &&
      order.paymentStatus !== 'CAPTURED' &&
      order.paymentStatus !== 'PARTIALLY_REFUNDED'
    ) {
      res.status(400).json({
        error: `Cannot transition order to "${nextStatus}" because payment is not verified/captured (current payment status: ${order.paymentStatus}).`,
      });
      return;
    }

    const allowedNext = ALLOWED_STATUS_TRANSITIONS[order.orderStatus] || [];
    if (order.orderStatus !== nextStatus && !allowedNext.includes(nextStatus)) {
      res.status(400).json({
        error: `Invalid status transition from "${order.orderStatus}" to "${nextStatus}". Allowed transitions: ${allowedNext.join(', ') || 'none (terminal state)'}.`,
      });
      return;
    }

    order.orderStatus = nextStatus;
    order.updatedAt = new Date().toISOString();
    saveDatabase(dbState);
    await syncDocumentToFirestore(
      'orders',
      order.orderId,
      order as unknown as Record<string, unknown>,
      req.authUser?.idToken
    );

    res.json({ order });
  }
);

app.get('/api/admin/overview', requireAdmin, async (_req: AuthenticatedRequest, res: Response) => {
  await ensureHydrated();
  const orders = Object.values(dbState.orders);
  const payments = Object.values(dbState.payments);
  const products = Object.values(dbState.products);
  const users = Object.values(dbState.users);
  const refunds = Object.values(dbState.refunds);
  const webhookEvents = Object.values(dbState.webhookEvents).sort((a, b) =>
    b.processedAt.localeCompare(a.processedAt)
  );

  const verifiedCapturedPayments = payments.filter(
    (p) =>
      p.signatureVerified &&
      (p.status === 'CAPTURED' || p.status === 'PARTIALLY_REFUNDED' || p.status === 'REFUNDED')
  );

  const totalRefundedAmount = refunds
    .filter((r) => r.status === 'PROCESSED')
    .reduce((sum, r) => sum + r.amount, 0);

  const grossVerifiedRevenue = verifiedCapturedPayments.reduce((sum, p) => sum + p.amount, 0);
  const totalRevenue = Math.max(0, grossVerifiedRevenue - totalRefundedAmount);

  const pendingOrders = orders.filter(
    (o) =>
      o.orderStatus === 'Pending Payment' ||
      o.orderStatus === 'Payment Processing' ||
      o.orderStatus === 'Confirmed' ||
      o.orderStatus === 'Preparing' ||
      o.orderStatus === 'Out for Delivery'
  ).length;

  const lowStockProducts = products.filter((p) => p.stock <= 20);

  res.json({
    stats: {
      totalOrders: orders.length,
      totalRevenue,
      grossVerifiedRevenue,
      totalRefundedAmount,
      pendingOrders,
      totalCustomers: Math.max(1, users.length),
      lowStockCount: lowStockProducts.length,
    },
    lowStockProducts,
    orders: orders.sort((a, b) => b.createdAt.localeCompare(a.createdAt)),
    payments: payments.sort((a, b) => b.createdAt.localeCompare(a.createdAt)),
    refunds: refunds.sort((a, b) => b.createdAt.localeCompare(a.createdAt)),
    webhookEvents,
    customers: users.sort((a, b) => b.createdAt.localeCompare(a.createdAt)),
  });
});

app.post(
  '/api/payments/:paymentId/refund',
  rateLimit(15, 60_000),
  requireAdmin,
  async (req: AuthenticatedRequest, res: Response) => {
    try {
      await ensureHydrated();
      const { paymentId } = req.params;
      const { amount, reason = 'Customer requested refund' } = req.body || {};

      const refundOutcome = await withTransaction(async () => {
        const payment = dbState.payments[paymentId];
        if (!payment) {
          throw { status: 404, message: 'Payment record not found.' };
        }

        if (!payment.signatureVerified || !payment.razorpayPaymentId) {
          throw {
            status: 400,
            message: 'Cannot refund an unverified payment or a payment missing a Razorpay Payment ID.',
          };
        }

        if (payment.status !== 'CAPTURED' && payment.status !== 'PARTIALLY_REFUNDED') {
          throw {
            status: 400,
            message: `Payment is in "${payment.status}" state and is not eligible for refund.`,
          };
        }

        const order = dbState.orders[payment.localOrderId];
        if (!order) {
          throw { status: 404, message: 'Associated local order not found.' };
        }

        const existingRefunds = Object.values(dbState.refunds).filter(
          (r) => r.paymentId === paymentId && (r.status === 'PROCESSED' || r.status === 'PENDING')
        );

        if (existingRefunds.some((r) => r.status === 'PENDING')) {
          throw {
            status: 409,
            message: 'A refund request is already in PENDING state for this payment. Duplicate refund prevented.',
          };
        }

        const alreadyRefunded = existingRefunds.reduce((sum, r) => sum + r.amount, 0);
        const remainingRefundable = payment.amount - alreadyRefunded;

        const requestedRefundINR =
          amount !== undefined ? Math.round(Number(amount)) : remainingRefundable;

        if (requestedRefundINR <= 0 || requestedRefundINR > remainingRefundable) {
          throw {
            status: 400,
            message: `Invalid refund amount ₹${requestedRefundINR}. Maximum refundable balance is ₹${remainingRefundable}.`,
          };
        }

        const now = new Date().toISOString();
        order.orderStatus = 'Refund Processing';
        order.paymentStatus = 'REFUND_PROCESSING';
        order.updatedAt = now;

        let razorpayRefundId = '';
        let refundGatewayStatus: 'PENDING' | 'PROCESSED' | 'FAILED' = 'PROCESSED';

        if (razorpayClient) {
          const rzpRefund = await razorpayClient.payments.refund(payment.razorpayPaymentId, {
            amount: Math.round(requestedRefundINR * 100),
            notes: {
              reason: String(reason).slice(0, 250),
              localOrderId: order.orderId,
            },
          });
          razorpayRefundId = rzpRefund.id;
          refundGatewayStatus = rzpRefund.status === 'processed' ? 'PROCESSED' : 'PENDING';
        } else {
          razorpayRefundId = `rfnd_test_${crypto.randomBytes(8).toString('hex')}`;
          refundGatewayStatus = 'PROCESSED';
        }

        const refundId = `RFND-${Date.now().toString(36).toUpperCase()}-${Math.random().toString(36).slice(2, 5).toUpperCase()}`;
        const refundRecord: RefundRecord = {
          refundId,
          paymentId: payment.paymentId,
          localOrderId: order.orderId,
          razorpayRefundId,
          amount: requestedRefundINR,
          reason: String(reason).trim().slice(0, 300),
          status: refundGatewayStatus,
          createdAt: now,
        };

        dbState.refunds[refundId] = refundRecord;

        const newTotalRefunded = alreadyRefunded + requestedRefundINR;
        payment.refundedAmount = newTotalRefunded;

        if (refundGatewayStatus === 'PROCESSED') {
          if (newTotalRefunded >= payment.amount) {
            payment.status = 'REFUNDED';
            order.paymentStatus = 'REFUNDED';
            order.orderStatus = 'Refunded';
          } else {
            payment.status = 'PARTIALLY_REFUNDED';
            order.paymentStatus = 'PARTIALLY_REFUNDED';
            order.orderStatus = 'Confirmed';
          }
        }

        order.updatedAt = new Date().toISOString();
        saveDatabase(dbState);

        return { refund: refundRecord, payment, order };
      });

      await syncDocumentToFirestore(
        'refunds',
        refundOutcome.refund.refundId,
        refundOutcome.refund as unknown as Record<string, unknown>,
        req.authUser?.idToken
      );
      await syncDocumentToFirestore(
        'orders',
        refundOutcome.order.orderId,
        refundOutcome.order as unknown as Record<string, unknown>,
        req.authUser?.idToken
      );

      res.status(201).json(refundOutcome);
    } catch (err: any) {
      res.status(err?.status || 500).json({
        error: err?.message || 'Failed to initiate refund.',
      });
    }
  }
);

// Catch-all for any unmatched /api/* routes so API requests ALWAYS return valid JSON (never HTML/plain-text)
app.all('/api/*', (req: Request, res: Response) => {
  res.status(404).json({
    error: `API endpoint not found: ${req.method} ${req.originalUrl}`,
    code: 'API_NOT_FOUND',
  });
});

// Global Express JSON error handler for /api/* routes (including malformed JSON bodies)
app.use((err: any, req: Request, res: Response, next: NextFunction) => {
  if (req.path.startsWith('/api')) {
    const status = err?.status || err?.statusCode || 500;
    res.status(status).json({
      error: err?.message || 'Internal server error while processing API request.',
      code: err?.type || err?.code || 'INTERNAL_API_ERROR',
    });
    return;
  }
  next(err);
});

async function startServer() {
  if (process.env.NODE_ENV !== 'production') {
    const vitePkg = 'vite';
    const { createServer: createViteServer } = await import(vitePkg);
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.join(process.cwd(), 'dist');
    app.use(express.static(distPath));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`FreshBasket Full-Stack Server listening on http://0.0.0.0:${PORT}`);
  });
}

if (!IS_VERCEL) {
  startServer();
}

export default app;
