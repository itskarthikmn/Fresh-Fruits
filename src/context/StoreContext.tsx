import React, { createContext, useCallback, useContext, useEffect, useState } from 'react';
import { doc, setDoc } from 'firebase/firestore';
import { User, onAuthStateChanged } from 'firebase/auth';
import {
  OperationType,
  auth,
  createUserWithEmailAndPassword,
  db,
  getAuthHeaders,
  googleProvider,
  handleFirestoreError,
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
  saveProfile: (updates: Partial<UserProfile>) => Promise<void>;
  toggleDemoAdminRole: () => Promise<boolean>;
}

const StoreContext = createContext<StoreContextValue | undefined>(undefined);

export const StoreProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [firebaseUser, setFirebaseUser] = useState<User | null>(null);
  const [userProfile, setUserProfile] = useState<UserProfile | null>(null);
  const [isAdmin, setIsAdmin] = useState(false);
  const [authReady, setAuthReady] = useState(false);
  const [razorpayMode, setRazorpayMode] = useState<
    'razorpay_live_test_sdk' | 'razorpay_sandbox_engine'
  >('razorpay_sandbox_engine');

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

      try {
        const headers = await getAuthHeaders();
        const res = await fetch('/api/auth/me', { headers });
        if (res.ok) {
          const data = await res.json();
          setUserProfile(data.user);
          setIsAdmin(Boolean(data.isAdmin));
          if (data.razorpayMode) {
            setRazorpayMode(data.razorpayMode);
          }

          try {
            await setDoc(doc(db, 'users', user.uid), data.user, { merge: true });
          } catch {
            // Non-blocking
          }

          const remoteCart = await cartService.loadUserCart(user.uid);
          const localCart = cartService.loadLocalCart();
          if (remoteCart.length > 0 && localCart.length === 0) {
            setCartItems(remoteCart);
            cartService.saveLocalCart(remoteCart);
          } else if (localCart.length > 0) {
            await cartService.saveUserCart(user.uid, localCart);
          }

          await productService.seedFirestoreCatalogueIfAdmin(Boolean(data.isAdmin));
          await refreshCatalogue();
        }
      } catch (err) {
        console.error('Error syncing authenticated user:', err);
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
    async (updates: Partial<UserProfile>) => {
      const headers = await getAuthHeaders();
      const res = await fetch('/api/auth/profile', {
        method: 'PUT',
        headers,
        body: JSON.stringify(updates),
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || 'Failed to update profile');
      }
      setUserProfile(data.user);
      showToast('Delivery profile saved.', 'success');
    },
    [showToast]
  );

  const toggleDemoAdminRole = useCallback(async () => {
    const headers = await getAuthHeaders();
    const res = await fetch('/api/auth/toggle-demo-admin', {
      method: 'POST',
      headers,
    });
    const data = await res.json();
    if (!res.ok) {
      throw new Error(data.error || 'Failed to switch role');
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
