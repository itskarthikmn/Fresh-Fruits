import React, { lazy, Suspense } from 'react';
import { BrowserRouter, Route, Routes } from 'react-router-dom';
import { ErrorBoundary } from './components/ErrorBoundary';
import { Footer } from './components/Footer';
import { Navbar } from './components/Navbar';
import { StoreProvider, useStore } from './context/StoreContext';
import { HomePage } from './pages/HomePage';

// Every page except the landing page is downloaded only when first visited, so shoppers never
// download the admin portal, checkout or account code up front.
const ShopPage = lazy(() => import('./pages/ShopPage').then((m) => ({ default: m.ShopPage })));
const ProductDetailsPage = lazy(() =>
  import('./pages/ProductDetailsPage').then((m) => ({ default: m.ProductDetailsPage }))
);
const CartPage = lazy(() => import('./pages/CartPage').then((m) => ({ default: m.CartPage })));
const CheckoutPage = lazy(() => import('./pages/CheckoutPage').then((m) => ({ default: m.CheckoutPage })));
const PaymentResultPage = lazy(() =>
  import('./pages/PaymentResultPage').then((m) => ({ default: m.PaymentResultPage }))
);
const AccountPage = lazy(() => import('./pages/AccountPages').then((m) => ({ default: m.AccountPage })));
const AccountOrdersPage = lazy(() =>
  import('./pages/AccountPages').then((m) => ({ default: m.AccountOrdersPage }))
);
const OrderDetailsPage = lazy(() =>
  import('./pages/AccountPages').then((m) => ({ default: m.OrderDetailsPage }))
);
const LoginPage = lazy(() => import('./pages/AuthPages').then((m) => ({ default: m.LoginPage })));
const RegisterPage = lazy(() => import('./pages/AuthPages').then((m) => ({ default: m.RegisterPage })));
const AdminPortalPage = lazy(() => import('./pages/AdminPages').then((m) => ({ default: m.AdminPortalPage })));

const WishlistPage = lazy(() => import('./pages/WishlistPage').then((m) => ({ default: m.WishlistPage })));
const ForgotPasswordPage = lazy(() =>
  import('./pages/ForgotPasswordPage').then((m) => ({ default: m.ForgotPasswordPage }))
);
const PrivacyPage = lazy(() => import('./pages/PolicyPages').then((m) => ({ default: m.PrivacyPage })));
const TermsPage = lazy(() => import('./pages/PolicyPages').then((m) => ({ default: m.TermsPage })));
const RefundPolicyPage = lazy(() => import('./pages/PolicyPages').then((m) => ({ default: m.RefundPolicyPage })));

const PageLoading: React.FC = () => (
  <div className="flex items-center justify-center py-24" role="status" aria-live="polite">
    <div className="w-8 h-8 rounded-full border-2 border-[#1B4332] border-t-transparent animate-spin" />
    <span className="sr-only">Loading…</span>
  </div>
);

const ToastBanner: React.FC = () => {
  const { toast } = useStore();
  if (!toast) return null;

  return (
    <div className="fixed bottom-5 right-5 z-50 max-w-sm">
      <div
        className={`px-4 py-3 rounded-2xl shadow-lg border text-xs font-semibold flex items-center gap-2.5 ${
          toast.type === 'error'
            ? 'bg-red-950 text-white border-red-800'
            : toast.type === 'info'
            ? 'bg-stone-900 text-white border-stone-700'
            : 'bg-[#1B4332] text-white border-[#2D6A4F]'
        }`}
      >
        <span>{toast.title}</span>
      </div>
    </div>
  );
};

export default function App() {
  return (
    <ErrorBoundary>
      <StoreProvider>
        <BrowserRouter>
          <div className="min-h-screen flex flex-col bg-[#FAF8F5] text-[#14281D]">
            <Navbar />
            <main className="flex-1">
              <Suspense fallback={<PageLoading />}>
              <Routes>
                <Route path="/" element={<HomePage />} />
                <Route path="/shop" element={<ShopPage />} />
                <Route path="/category/:category" element={<ShopPage />} />
                <Route path="/product/:id" element={<ProductDetailsPage />} />
                <Route path="/cart" element={<CartPage />} />
                <Route path="/checkout" element={<CheckoutPage />} />
                <Route path="/payment/result" element={<PaymentResultPage />} />
                <Route path="/account" element={<AccountPage />} />
                <Route path="/account/orders" element={<AccountOrdersPage />} />
                <Route path="/account/orders/:id" element={<OrderDetailsPage />} />
                <Route path="/login" element={<LoginPage />} />
                <Route path="/register" element={<RegisterPage />} />
                <Route path="/forgot-password" element={<ForgotPasswordPage />} />
                <Route path="/account/wishlist" element={<WishlistPage />} />
                <Route path="/privacy" element={<PrivacyPage />} />
                <Route path="/terms" element={<TermsPage />} />
                <Route path="/refund-policy" element={<RefundPolicyPage />} />
                <Route path="/admin" element={<AdminPortalPage />} />
                <Route path="/admin/products" element={<AdminPortalPage />} />
                <Route path="/admin/orders" element={<AdminPortalPage />} />
                <Route path="/admin/payments" element={<AdminPortalPage />} />
                <Route path="/admin/customers" element={<AdminPortalPage />} />
                <Route path="/admin/refunds" element={<AdminPortalPage />} />
                <Route path="/admin/coupons" element={<AdminPortalPage />} />
                <Route path="/admin/delivery" element={<AdminPortalPage />} />
                <Route path="/admin/reviews" element={<AdminPortalPage />} />
              </Routes>
              </Suspense>
            </main>
            <Footer />
            <ToastBanner />
          </div>
        </BrowserRouter>
      </StoreProvider>
    </ErrorBoundary>
  );
}
