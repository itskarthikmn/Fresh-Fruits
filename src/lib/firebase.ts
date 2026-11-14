import { initializeApp } from 'firebase/app';
import {
  GoogleAuthProvider,
  createUserWithEmailAndPassword,
  getAuth,
  signInWithEmailAndPassword,
  signInWithPopup,
  signOut,
  updateProfile,
} from 'firebase/auth';
import { doc, getDocFromServer, getFirestore } from 'firebase/firestore';
import firebaseConfig from '../../firebase-applet-config.json';

const app = initializeApp(firebaseConfig);
export const db = getFirestore(app, '(default)');
export const auth = getAuth(app);
export const googleProvider = new GoogleAuthProvider();

export enum OperationType {
  CREATE = 'create',
  UPDATE = 'update',
  DELETE = 'delete',
  LIST = 'list',
  GET = 'get',
  WRITE = 'write',
}

export interface FirestoreErrorInfo {
  error: string;
  operationType: OperationType;
  path: string | null;
  authInfo: {
    userId?: string | null;
    email?: string | null;
    emailVerified?: boolean | null;
    isAnonymous?: boolean | null;
    tenantId?: string | null;
    providerInfo?: {
      providerId?: string | null;
      email?: string | null;
    }[];
  };
}

export function handleFirestoreError(
  error: unknown,
  operationType: OperationType,
  path: string | null
): never {
  const errInfo: FirestoreErrorInfo = {
    error: error instanceof Error ? error.message : String(error),
    authInfo: {
      userId: auth.currentUser?.uid,
      email: auth.currentUser?.email,
      emailVerified: auth.currentUser?.emailVerified,
      isAnonymous: auth.currentUser?.isAnonymous,
      tenantId: auth.currentUser?.tenantId,
      providerInfo:
        auth.currentUser?.providerData?.map((provider) => ({
          providerId: provider.providerId,
          email: provider.email,
        })) || [],
    },
    operationType,
    path,
  };
  console.error('Firestore Error: ', JSON.stringify(errInfo));
  throw new Error(JSON.stringify(errInfo));
}

async function testConnection() {
  try {
    await getDocFromServer(doc(db, 'test', 'connection'));
  } catch (error) {
    if (error instanceof Error && error.message.includes('the client is offline')) {
      console.error('Please check your Firebase configuration.');
    }
  }
}
testConnection();

export async function getAuthHeaders(): Promise<Record<string, string>> {
  const user = auth.currentUser;
  if (!user) return { 'Content-Type': 'application/json' };
  const token = await user.getIdToken();
  return {
    'Content-Type': 'application/json',
    Authorization: `Bearer ${token}`,
  };
}

const RAW_API_BASE = (import.meta.env.VITE_API_BASE_URL || '').trim().replace(/\/+$/, '');

export function resolveApiUrl(endpoint: string): string {
  if (endpoint.startsWith('http://') || endpoint.startsWith('https://')) {
    return endpoint;
  }
  const normalizedPath = endpoint.startsWith('/') ? endpoint : `/${endpoint}`;
  return RAW_API_BASE ? `${RAW_API_BASE}${normalizedPath}` : normalizedPath;
}

export interface ApiFetchResult<T = any> {
  ok: boolean;
  status: number;
  data: T;
}

export async function safeFetchJson<T = any>(
  endpoint: string,
  init?: RequestInit
): Promise<ApiFetchResult<T>> {
  const url = resolveApiUrl(endpoint);
  let res: Response;
  try {
    res = await fetch(url, init);
  } catch (networkErr: any) {
    const err: any = new Error(
      'Unable to reach the FreshBasket backend server. Please verify your internet connection or try again in a moment.'
    );
    err.status = 503;
    err.code = 'BACKEND_UNAVAILABLE';
    err.cause = networkErr;
    throw err;
  }

  const contentType = (res.headers.get('content-type') || '').toLowerCase();
  const rawText = await res.text();

  let parsed: any = null;
  if (rawText.trim().length > 0) {
    try {
      parsed = JSON.parse(rawText);
    } catch {
      // Response was not valid JSON (e.g. HTML error page or Vercel plain-text 404 "The page could not be found")
      const snippet = rawText.replace(/\s+/g, ' ').trim().slice(0, 120);
      const isNotFoundText =
        res.status === 404 ||
        snippet.toLowerCase().includes('the page could not be found') ||
        snippet.toLowerCase().includes('not_found');

      const message = isNotFoundText
        ? `Backend API route "${endpoint}" returned HTTP 404 Not Found instead of JSON. Ensure Vercel serverless routing (/api/*) is deployed.`
        : `Server returned a non-JSON response (HTTP ${res.status}, Content-Type: ${
            contentType || 'text/plain'
          }) from "${endpoint}".`;

      const err: any = new Error(message);
      err.status = res.status || 502;
      err.code = isNotFoundText ? 'API_ROUTE_NOT_FOUND' : 'INVALID_JSON_RESPONSE';
      err.rawSnippet = snippet;
      throw err;
    }
  } else {
    parsed = {};
  }

  return {
    ok: res.ok,
    status: res.status,
    data: parsed as T,
  };
}

export {
  createUserWithEmailAndPassword,
  signInWithEmailAndPassword,
  signInWithPopup,
  signOut,
  updateProfile,
};

