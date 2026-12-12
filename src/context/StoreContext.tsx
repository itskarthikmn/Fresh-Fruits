import React, { createContext, useCallback, useContext, useEffect, useState } from 'react';
import { User, onAuthStateChanged } from 'firebase/auth';
import {
  auth,
  createUserWithEmailAndPassword,
  getAuthHeaders,
  googleProvider,
  safeFetchJson,
  signInWithEmailAndPassword,
  signInWithPopup,
  signOut,
  updateProfile,
} from '../lib/firebase';
import { cartService } from '../services/cartService';
import { productService } from '../services/productService';
import { shopService } from '../services/shopService';
import { CartItem, CategoryItem, Coupon, Product, UserProfile } from '../types';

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
  products: Product[];
  categories: CategoryItem[];
  loadingCatalogue: boolean;
  cartItems: CartItem[];
  coupon: Coupon | null;
  /** Checks the code with the server; throws with a readable message if it cannot be used. */
  applyCoupon: (code: string) => Promise<Coupon>;
  removeCoupon: () => void;
  wishlist: string[];
  toggleWishlist: (productId: string) => Promise<void>;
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
}

const StoreContext = createContext<StoreContextValue | undefined>(undefined);

function mergeUserProfiles(
  primary: Partial<UserProfile> | null | undefined,
  secondary: Partial<UserProfile> | null | undefined,
  fallbackUser: User
): UserProfile {
  const now = new Date().toISOString();
  // The server (/api/auth/me) is the only authority on roles; never elevate on the client.
  const role: 'customer' | 'admin' =
    secondary?.role === 'admin' || (!secondary && primary?.role === 'admin') ? 'admin' : 'customer';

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

  const [products, setProducts] = useState<Product[]>([]);
  const [categories, setCategories] = useState<CategoryItem[]>([]);
  const [loadingCatalogue, setLoadingCatalogue] = useState(true);

  const [cartItems, setCartItems] = useState<CartItem[]>(() => cartService.loadLocalCart());
  const [coupon, setCoupon] = useState<Coupon | null>(null);
  const [wishlist, setWishlist] = useState<string[]>([]);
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
        setWishlist([]);
        setAuthReady(true);
        return;
      }

      // 1. Load the saved profile + delivery address from the backend (creates it on first sign-in).
      try {
        const headers = await getAuthHeaders();
        const { ok, data } = await safeFetchJson<any>('/api/auth/me', { headers });
        if (ok && data?.user) {
          setUserProfile(mergeUserProfiles(data.user, null, user));
          setIsAdmin(Boolean(data.isAdmin));
        } else {
          setUserProfile(mergeUserProfiles(null, null, user));
          setIsAdmin(false);
        }
      } catch {
        // Backend temporarily unreachable: keep the user signed in with a basic profile.
        setUserProfile(mergeUserProfiles(null, null, user));
        setIsAdmin(false);
      }

      shopService.fetchWishlist().then(setWishlist).catch(() => {});

      // 2. Synchronize the saved cart through the backend (/api/cart)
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
    setCoupon(null);
  }, [persistCart]);

  const applyCoupon = useCallback(async (code: string) => {
    const valid = await shopService.validateCoupon(code);
    setCoupon(valid);
    return valid;
  }, []);

  const removeCoupon = useCallback(() => setCoupon(null), []);

  const toggleWishlist = useCallback(
    async (productId: string) => {
      if (!firebaseUser) {
        showToast('Sign in to save fruits to your wishlist.', 'info');
        return;
      }
      const save = !wishlist.includes(productId);
      const apply = (on: boolean) =>
        setWishlist((prev) => (on ? [...new Set([...prev, productId])] : prev.filter((id) => id !== productId)));
      apply(save);
      try {
        await shopService.setWishlisted(productId, save);
      } catch (err: any) {
        apply(!save);
        showToast(err.message || 'Your wishlist could not be updated.', 'error');
      }
    },
    [firebaseUser, wishlist, showToast]
  );

  const loginWithGoogle = useCallback(async () => {
    await signInWithPopup(auth, googleProvider);
    showToast('Signed in with Google.', 'success');
  }, [showToast]);

  const loginWithEmail = useCallback(
    async (email: string, password: string) => {
      await signInWithEmailAndPassword(auth, email, password);
      showToast('Welcome back to FreshFruits.', 'success');
    },
    [showToast]
  );

  const registerWithEmail = useCallback(
    async (name: string, email: string, password: string) => {
      const cred = await createUserWithEmailAndPassword(auth, email, password);
      const displayName = name.trim().slice(0, 120);
      await updateProfile(cred.user, { displayName });
      const now = new Date().toISOString();
      let newProfile: UserProfile = {
        uid: cred.user.uid,
        name: displayName,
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
      // The backend stores the profile. Send the chosen name explicitly: the first ID token was
      // issued before updateProfile() and does not carry the display name yet.
      try {
        const headers = await getAuthHeaders();
        const { ok, data } = await safeFetchJson<any>('/api/auth/profile', {
          method: 'PUT',
          headers,
          body: JSON.stringify({ name: displayName }),
        });
        if (ok && data?.user) newProfile = data.user;
      } catch {
        // Non-blocking: /api/auth/me creates the profile on the next load.
      }
      setUserProfile(newProfile);
      showToast('Account created. Welcome to FreshFruits!', 'success');
    },
    [showToast]
  );

  const logoutUser = useCallback(async () => {
    await signOut(auth);
    setUserProfile(null);
    setIsAdmin(false);
    showToast('Signed out of FreshFruits.', 'info');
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

      // The backend validates (10-digit phone, 6-digit PIN) and stores the profile in users/{uid}.
      let failure = 'Could not reach the server. Your profile was not saved.';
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
        failure = data?.error || 'Your profile could not be saved.';
      } catch {
        // network failure: keep the default message
      }

      if (!silent) {
        showToast(failure, 'error');
      }
      return base;
    },
    [firebaseUser, userProfile, showToast]
  );


  const cartSummary = cartService.calculateCartSummary(cartItems, products, coupon);

  return (
    <StoreContext.Provider
      value={{
        firebaseUser,
        userProfile,
        isAdmin,
        authReady,
        products,
        categories,
        loadingCatalogue,
        cartItems,
        coupon,
        applyCoupon,
        removeCoupon,
        wishlist,
        toggleWishlist,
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
