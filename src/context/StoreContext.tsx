import React, { createContext, useCallback, useContext, useEffect, useState } from 'react';
import { doc, getDoc, setDoc } from 'firebase/firestore';
import { User, onAuthStateChanged } from 'firebase/auth';
import {
  OperationType,
  auth,
  createUserWithEmailAndPassword,
  db,
  getAuthHeaders,
  googleProvider,
  handleFirestoreError,
  safeFetchJson,
  signInWithEmailAndPassword,
  signInWithPopup,
  signOut,
  updateProfile,
} from '../lib/firebase';
import { cartService } from '../services/cartService';
import { productService } from '../services/productService';
import { CartItem, CategoryItem, Product, UserProfile } from '../types';

interface ToastMessage {
  id: string;
  title: string;
  type: 'success' | 'error' | 'info';
}

interface StoreContextValue {
  firebaseUser: User | null;
  userProfile: UserProfile | null;
  isAdmin: boolean;
  authReady: boolean;
  razorpayMode: 'razorpay_live_test_sdk' | 'razorpay_sandbox_engine';
  products: Product[];
  categories: CategoryItem[];
  loadingCatalogue: boolean;
  cartItems: CartItem[];
  couponCode: string;
  setCouponCode: (code: string) => void;
  cartSummary: ReturnType<typeof cartService.calculateCartSummary>;
  toast: ToastMessage | null;
  showToast: (title: string, type?: 'success' | 'error' | 'info') => void;
  refreshCatalogue: () => Promise<void>;
  addToCart: (productId: string, quantity?: number) => void;
  removeFromCart: (productId: string) => void;
  updateQuantity: (productId: string, quantity: number) => void;
  clearCart: () => void;
  loginWithGoogle: () => Promise<void>;
  loginWithEmail: (email: string, password: string) => Promise<void>;
  registerWithEmail: (name: string, email: string, password: string) => Promise<void>;
  logoutUser: () => Promise<void>;
  saveProfile: (updates: Partial<UserProfile>, silent?: boolean) => Promise<UserProfile>;
  toggleDemoAdminRole: () => Promise<boolean>;
}

const StoreContext = createContext<StoreContextValue | undefined>(undefined);

function mergeUserProfiles(
  primary: Partial<UserProfile> | null | undefined,
  secondary: Partial<UserProfile> | null | undefined,
  fallbackUser: User
): UserProfile {
  const now = new Date().toISOString();
  const isBootstrappedAdmin =
    fallbackUser.email?.toLowerCase() === 'thekarthikmn@gmail.com' && fallbackUser.emailVerified;

  const role: 'customer' | 'admin' =
    primary?.role === 'admin' || secondary?.role === 'admin' || isBootstrappedAdmin
      ? 'admin'
      : 'customer';

  return {
    uid: fallbackUser.uid,
    name:
      (primary?.name && primary.name.trim()) ||
      (secondary?.name && secondary.name.trim()) ||
      fallbackUser.displayName ||
      fallbackUser.email?.split('@')[0] ||
      'Customer',
    email:
      (primary?.email && primary.email.trim()) ||
      (secondary?.email && secondary.email.trim()) ||
      fallbackUser.email ||
      '',
    phone:
      (primary?.phone && primary.phone.trim()) ||
      (secondary?.phone && secondary.phone.trim()) ||
      '',
    address:
      (primary?.address && primary.address.trim()) ||
      (secondary?.address && secondary.address.trim()) ||
      '',
    city:
      (primary?.city && primary.city.trim()) ||
      (secondary?.city && secondary.city.trim()) ||
      '',
    state:
      (primary?.state && primary.state.trim()) ||
      (secondary?.state && secondary.state.trim()) ||
      '',
    pinCode:
      (primary?.pinCode && primary.pinCode.trim()) ||
      (secondary?.pinCode && secondary.pinCode.trim()) ||
      '',
    role,
    createdAt: primary?.createdAt || secondary?.createdAt || now,
    updatedAt: primary?.updatedAt || secondary?.updatedAt || now,
  };
}

export const StoreProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [firebaseUser, setFirebaseUser] = useState<User | null>(null);
  const [userProfile, setUserProfile] = useState<UserProfile | null>(null);
  const [isAdmin, setIsAdmin] = useState(false);
  const [authReady, setAuthReady] = useState(false);
  const [razorpayMode, setRazorpayMode] = useState<
    'razorpay_live_test_sdk' | 'razorpay_sandbox_engine'
  >('razorpay_live_test_sdk');

  const [products, setProducts] = useState<Product[]>([]);
  const [categories, setCategories] = useState<CategoryItem[]>([]);
  const [loadingCatalogue, setLoadingCatalogue] = useState(true);

  const [cartItems, setCartItems] = useState<CartItem[]>(() => cartService.loadLocalCart());
  const [couponCode, setCouponCode] = useState('');
  const [toast, setToast] = useState<ToastMessage | null>(null);

  const showToast = useCallback(
    (title: string, type: 'success' | 'error' | 'info' = 'success') => {
      const id = Math.random().toString(36).slice(2);
      setToast({ id, title, type });
      setTimeout(() => {
        setToast((prev) => (prev?.id === id ? null : prev));
      }, 3600);
    },
    []
  );

  const refreshCatalogue = useCallback(async () => {
    setLoadingCatalogue(true);
    try {
      const data = await productService.fetchCatalogue();
      setProducts(data.products);
      setCategories(data.categories);
    } finally {
      setLoadingCatalogue(false);
    }
  }, []);

  useEffect(() => {
    refreshCatalogue();
  }, [refreshCatalogue]);

  useEffect(() => {
    const unsubscribe = onAuthStateChanged(auth, async (user) => {
      setFirebaseUser(user);
      if (!user) {
        setUserProfile(null);
        setIsAdmin(false);
        setAuthReady(true);
        return;
      }

      let firestoreProfile: UserProfile | null = null;

      // 1. Read saved customer profile & delivery address directly from Firestore `users/{uid}`
      try {
        const snap = await getDoc(doc(db, 'users', user.uid));
        if (snap.exists()) {
          firestoreProfile = snap.data() as UserProfile;
          const initialMerged = mergeUserProfiles(firestoreProfile, null, user);
          setUserProfile(initialMerged);
          setIsAdmin(initialMerged.role === 'admin');
        }
      } catch (err) {
        if (err instanceof Error && err.message.includes('Missing or insufficient permissions')) {
          handleFirestoreError(err, OperationType.GET, `users/${user.uid}`);
        }
      }

      // 2. Sync with backend `/api/auth/me` while preserving non-empty Firestore delivery fields
      try {
        const headers = await getAuthHeaders();
        const { ok, data } = await safeFetchJson<any>('/api/auth/me', { headers });
        if (ok && data?.user) {
          const merged = mergeUserProfiles(firestoreProfile, data.user, user);
          setUserProfile(merged);
          setIsAdmin(Boolean(data.isAdmin) || merged.role === 'admin');
          if (data.razorpayMode) {
            setRazorpayMode(data.razorpayMode);
          }

          // If Firestore was missing fields or had richer fields than backend, keep both in sync
          try {
            if (!firestoreProfile) {
              await setDoc(doc(db, 'users', user.uid), merged);
            } else if (
              firestoreProfile.phone &&
              !data.user.phone
            ) {
              await safeFetchJson('/api/auth/profile', {
                method: 'PUT',
                headers,
                body: JSON.stringify(merged),
              });
            }
          } catch {
            // Non-blocking
          }
        } else if (!firestoreProfile) {
          const fallbackProfile = mergeUserProfiles(null, null, user);
          setUserProfile(fallbackProfile);
          setIsAdmin(fallbackProfile.role === 'admin');
          try {
            await setDoc(doc(db, 'users', user.uid), fallbackProfile);
          } catch {
            // Non-blocking
          }
        }
      } catch {
        // If backend /api/auth/me is temporarily unreachable, ensure Firestore profile is active
        if (!firestoreProfile) {
          const fallbackProfile = mergeUserProfiles(null, null, user);
          setUserProfile(fallbackProfile);
          setIsAdmin(fallbackProfile.role === 'admin');
        }
      }

      // 3. Synchronize customer cart from Firestore `carts/{uid}`
      try {
        const remoteCart = await cartService.loadUserCart(user.uid);
        const localCart = cartService.loadLocalCart();
        if (remoteCart.length > 0 && localCart.length === 0) {
          setCartItems(remoteCart);
          cartService.saveLocalCart(remoteCart);
        } else if (localCart.length > 0) {
          await cartService.saveUserCart(user.uid, localCart);
        }
      } catch {
        // Non-blocking
      } finally {
        setAuthReady(true);
      }
    });

    return () => unsubscribe();
  }, []);

  const persistCart = useCallback(
    (nextItems: CartItem[]) => {
      setCartItems(nextItems);
      if (firebaseUser) {
        cartService.saveUserCart(firebaseUser.uid, nextItems);
      } else {
        cartService.saveLocalCart(nextItems);
      }
    },
    [firebaseUser]
  );

  const addToCart = useCallback(
    (productId: string, quantity = 1) => {
      const product = products.find((p) => p.id === productId);
      if (!product || !product.enabled || product.stock <= 0) {
        showToast('This fruit is currently out of stock.', 'error');
        return;
      }

      setCartItems((prev) => {
        const existing = prev.find((i) => i.productId === productId);
        const currentQty = existing ? existing.quantity : 0;
        const nextQty = currentQty + quantity;
        if (nextQty > product.stock) {
          showToast(`Maximum available stock (${product.stock} ${product.unit}) reached.`, 'error');
          return prev;
        }
        const next = existing
          ? prev.map((i) => (i.productId === productId ? { ...i, quantity: nextQty } : i))
          : [...prev, { productId, quantity: Math.max(1, quantity) }];

        if (firebaseUser) {
          cartService.saveUserCart(firebaseUser.uid, next);
        } else {
          cartService.saveLocalCart(next);
        }
        showToast(`Added ${product.name} to your basket.`, 'success');
        return next;
      });
    },
    [products, firebaseUser, showToast]
  );

  const removeFromCart = useCallback(
    (productId: string) => {
      const next = cartItems.filter((i) => i.productId !== productId);
      persistCart(next);
      showToast('Removed item from basket.', 'info');
    },
    [cartItems, persistCart, showToast]
  );

  const updateQuantity = useCallback(
    (productId: string, quantity: number) => {
      if (quantity <= 0) {
        removeFromCart(productId);
        return;
      }
      const product = products.find((p) => p.id === productId);
      if (product && quantity > product.stock) {
        showToast(`Only ${product.stock} ${product.unit} available in stock.`, 'error');
        return;
      }
      const next = cartItems.map((i) =>
        i.productId === productId ? { ...i, quantity: Math.round(quantity) } : i
      );
      persistCart(next);
    },
    [cartItems, products, persistCart, removeFromCart, showToast]
  );

  const clearCart = useCallback(() => {
    persistCart([]);
    setCouponCode('');
  }, [persistCart]);

  const loginWithGoogle = useCallback(async () => {
    await signInWithPopup(auth, googleProvider);
    showToast('Signed in with Google.', 'success');
  }, [showToast]);

  const loginWithEmail = useCallback(
    async (email: string, password: string) => {
      await signInWithEmailAndPassword(auth, email, password);
      showToast('Welcome back to FreshBasket.', 'success');
    },
    [showToast]
  );

  const registerWithEmail = useCallback(
    async (name: string, email: string, password: string) => {
      const cred = await createUserWithEmailAndPassword(auth, email, password);
      await updateProfile(cred.user, { displayName: name });
      const now = new Date().toISOString();
      const newProfile: UserProfile = {
        uid: cred.user.uid,
        name: name.trim().slice(0, 120),
        email: email.trim().toLowerCase().slice(0, 160),
        phone: '',
        address: '',
        city: '',
        state: '',
        pinCode: '',
        role: 'customer',
        createdAt: now,
        updatedAt: now,
      };
      try {
        await setDoc(doc(db, 'users', cred.user.uid), newProfile);
      } catch (err) {
        if (err instanceof Error && err.message.includes('Missing or insufficient permissions')) {
          handleFirestoreError(err, OperationType.CREATE, `users/${cred.user.uid}`);
        }
      }
      setUserProfile(newProfile);
      showToast('Account created. Welcome to FreshBasket!', 'success');
    },
    [showToast]
  );

  const logoutUser = useCallback(async () => {
    await signOut(auth);
    setUserProfile(null);
    setIsAdmin(false);
    showToast('Signed out of FreshBasket.', 'info');
  }, [showToast]);

  const saveProfile = useCallback(
    async (updates: Partial<UserProfile>, silent = false): Promise<UserProfile> => {
      if (!firebaseUser) {
        throw new Error('You must be signed in to save your profile.');
      }

      const now = new Date().toISOString();
      const base = userProfile || mergeUserProfiles(null, null, firebaseUser);
      const updatedProfile: UserProfile = {
        uid: firebaseUser.uid,
        name: String(updates.name !== undefined ? updates.name : base.name)
          .trim()
          .slice(0, 120) || 'Customer',
        email: base.email || firebaseUser.email || '',
        phone: String(updates.phone !== undefined ? updates.phone : base.phone)
          .trim()
          .slice(0, 20),
        address: String(updates.address !== undefined ? updates.address : base.address)
          .trim()
          .slice(0, 300),
        city: String(updates.city !== undefined ? updates.city : base.city)
          .trim()
          .slice(0, 80),
        state: String(updates.state !== undefined ? updates.state : base.state)
          .trim()
          .slice(0, 80),
        pinCode: String(updates.pinCode !== undefined ? updates.pinCode : base.pinCode)
          .trim()
          .slice(0, 12),
        role: base.role,
        createdAt: base.createdAt || now,
        updatedAt: now,
      };

      // 1. Persist directly to Cloud Firestore `users/{uid}`
      try {
        await setDoc(doc(db, 'users', firebaseUser.uid), updatedProfile);
      } catch (err) {
        if (err instanceof Error && err.message.includes('Missing or insufficient permissions')) {
          handleFirestoreError(err, OperationType.WRITE, `users/${firebaseUser.uid}`);
        }
      }

      // 2. Sync to backend `/api/auth/profile`
      try {
        const headers = await getAuthHeaders();
        const { ok, data } = await safeFetchJson<any>('/api/auth/profile', {
          method: 'PUT',
          headers,
          body: JSON.stringify(updatedProfile),
        });
        if (ok && data?.user) {
          setUserProfile(data.user);
          if (!silent) {
            showToast('Delivery profile saved.', 'success');
          }
          return data.user;
        }
      } catch {
        // Firestore already updated above
      }

      setUserProfile(updatedProfile);
      if (!silent) {
        showToast('Delivery profile saved.', 'success');
      }
      return updatedProfile;
    },
    [firebaseUser, userProfile, showToast]
  );

  const toggleDemoAdminRole = useCallback(async () => {
    const headers = await getAuthHeaders();
    const { ok, data } = await safeFetchJson<any>('/api/auth/toggle-demo-admin', {
      method: 'POST',
      headers,
    });
    if (!ok) {
      throw new Error(data?.error || 'Failed to switch role');
    }
    setIsAdmin(Boolean(data.isAdmin));
    if (data.user) {
      setUserProfile(data.user);
    }
    showToast(
      data.isAdmin
        ? 'Admin privileges enabled on server for portfolio demonstration.'
        : 'Switched back to standard Customer role.',
      'info'
    );
    return Boolean(data.isAdmin);
  }, [showToast]);

  const cartSummary = cartService.calculateCartSummary(cartItems, products, couponCode);

  return (
    <StoreContext.Provider
      value={{
        firebaseUser,
        userProfile,
        isAdmin,
        authReady,
        razorpayMode,
        products,
        categories,
        loadingCatalogue,
        cartItems,
        couponCode,
        setCouponCode,
        cartSummary,
        toast,
        showToast,
        refreshCatalogue,
        addToCart,
        removeFromCart,
        updateQuantity,
        clearCart,
        loginWithGoogle,
        loginWithEmail,
        registerWithEmail,
        logoutUser,
        saveProfile,
        toggleDemoAdminRole,
      }}
    >
      {children}
    </StoreContext.Provider>
  );
};

export function useStore() {
  const ctx = useContext(StoreContext);
  if (!ctx) {
    throw new Error('useStore must be used inside StoreProvider');
  }
  return ctx;
}
