import { applicationDefault, cert, getApps, initializeApp, type App } from 'firebase-admin/app';
import { getAuth, type Auth, type DecodedIdToken } from 'firebase-admin/auth';
import { getFirestore, type Firestore } from 'firebase-admin/firestore';
import { BOOTSTRAP_ADMIN_EMAILS, FIREBASE_PROJECT_ID, FIRESTORE_DATABASE_ID } from './config.ts';
import { ConfigError, HttpError } from './http.ts';

interface ServiceAccountJson {
  project_id?: string;
  client_email?: string;
  private_key?: string;
}

interface FirebaseState {
  app: App;
  auth: Auth;
  db: Firestore | null;
  credentialSource: 'service_account_env' | 'application_default' | 'emulator' | 'none';
  configError: string | null;
}

let state: FirebaseState | null = null;

/**
 * Parses FIREBASE_SERVICE_ACCOUNT_KEY. Accepts the raw JSON key file contents, or the same JSON
 * base64-encoded (useful when a dashboard mangles newlines). Never logs the value.
 */
function readServiceAccount(): { account: ServiceAccountJson | null; error: string | null } {
  const raw = (process.env.FIREBASE_SERVICE_ACCOUNT_KEY || '').trim();
  if (!raw) return { account: null, error: null };

  let text = raw;
  if (!text.startsWith('{')) {
    try {
      text = Buffer.from(text, 'base64').toString('utf8').trim();
    } catch {
      // fall through to the JSON parse error below
    }
  }

  let parsed: ServiceAccountJson;
  try {
    parsed = JSON.parse(text);
  } catch {
    return {
      account: null,
      error: 'FIREBASE_SERVICE_ACCOUNT_KEY is set but is not valid JSON (or base64-encoded JSON).',
    };
  }

  if (parsed.project_id !== FIREBASE_PROJECT_ID) {
    return {
      account: null,
      error: `FIREBASE_SERVICE_ACCOUNT_KEY belongs to a different Firebase project. Expected "${FIREBASE_PROJECT_ID}".`,
    };
  }
  if (!parsed.client_email || !parsed.private_key) {
    return {
      account: null,
      error: 'FIREBASE_SERVICE_ACCOUNT_KEY is missing client_email or private_key.',
    };
  }
  // Keys pasted with literal "\n" sequences need real newlines for PEM parsing.
  parsed.private_key = parsed.private_key.replace(/\\n/g, '\n');
  return { account: parsed, error: null };
}

function init(): FirebaseState {
  if (state) return state;

  const { account, error } = readServiceAccount();
  const existing = getApps()[0];
  let credentialSource: FirebaseState['credentialSource'] = 'none';
  let app: App;

  if (existing) {
    app = existing;
    credentialSource = account ? 'service_account_env' : 'none';
  } else if (account) {
    app = initializeApp({
      credential: cert({
        projectId: account.project_id,
        clientEmail: account.client_email,
        privateKey: account.private_key,
      }),
      projectId: FIREBASE_PROJECT_ID,
    });
    credentialSource = 'service_account_env';
  } else if (!error && process.env.FIRESTORE_EMULATOR_HOST) {
    // Local Firebase Emulator Suite (tests / local dev only; never set on Vercel).
    app = initializeApp({ projectId: FIREBASE_PROJECT_ID });
    credentialSource = 'emulator';
  } else if (!error && process.env.GOOGLE_APPLICATION_CREDENTIALS) {
    // Local development with a key file referenced by path (never committed).
    app = initializeApp({ credential: applicationDefault(), projectId: FIREBASE_PROJECT_ID });
    credentialSource = 'application_default';
  } else {
    // ID-token verification only needs the project ID and Google's public certificates,
    // so authentication keeps working even before Firestore credentials are configured.
    app = initializeApp({ projectId: FIREBASE_PROJECT_ID });
  }

  const configError =
    error ||
    (credentialSource === 'none'
      ? 'FIREBASE_SERVICE_ACCOUNT_KEY is not configured on the server, so Firestore is unavailable.'
      : null);

  state = {
    app,
    auth: getAuth(app),
    db: credentialSource === 'none' ? null : getFirestore(app, FIRESTORE_DATABASE_ID),
    credentialSource,
    configError,
  };
  return state;
}

export function getAdminAuth(): Auth {
  return init().auth;
}

/** Returns the Admin Firestore instance or throws a 503 ConfigError. */
export function getDb(): Firestore {
  const s = init();
  if (!s.db) {
    throw new ConfigError(s.configError || 'Firestore is not configured on the server.');
  }
  return s.db;
}

export function getFirebaseStatus() {
  const s = init();
  return {
    projectId: FIREBASE_PROJECT_ID,
    databaseId: FIRESTORE_DATABASE_ID,
    firestoreConfigured: Boolean(s.db),
    credentialSource: s.credentialSource,
    configError: s.configError,
  };
}

export interface VerifiedUser {
  uid: string;
  email: string;
  emailVerified: boolean;
  name: string;
  token: DecodedIdToken;
}

/**
 * Verifies a Firebase ID token with the official Admin SDK (signature, audience = project,
 * issuer, expiry). Throws a 401 HttpError on any failure.
 */
export async function verifyIdToken(idToken: string): Promise<VerifiedUser> {
  let decoded: DecodedIdToken;
  try {
    decoded = await getAdminAuth().verifyIdToken(idToken);
  } catch (err: any) {
    const code = String(err?.code || '');
    if (code === 'auth/id-token-expired') {
      throw new HttpError(401, 'TOKEN_EXPIRED', 'Your session has expired. Please sign in again.');
    }
    if (code.startsWith('auth/') && code !== 'auth/internal-error') {
      throw new HttpError(401, 'INVALID_TOKEN', 'Invalid Firebase authentication token.');
    }
    // Not a token problem (e.g. module load failure, network error fetching Google certs):
    // surface it in logs instead of masking it as a 401.
    console.error('[auth] ID token verification unavailable:', code || err?.name, err?.message);
    throw new HttpError(503, 'AUTH_UNAVAILABLE', 'Authentication service is temporarily unavailable.');
  }
  const email = String(decoded.email || '').toLowerCase();
  return {
    uid: decoded.uid,
    email,
    emailVerified: Boolean(decoded.email_verified),
    name: String(decoded.name || email.split('@')[0] || 'Customer'),
    token: decoded,
  };
}

/** Admin = verified bootstrap email, or an admins/{uid} document (same logic as firestore.rules). */
export async function isAdminUser(user: Pick<VerifiedUser, 'uid' | 'email' | 'emailVerified'>) {
  if (!user.emailVerified) return false;
  if (BOOTSTRAP_ADMIN_EMAILS.includes(user.email)) return true;
  const s = init();
  if (!s.db) return false;
  const snap = await s.db.collection('admins').doc(user.uid).get();
  return snap.exists;
}
