import React from 'react';
import { BrowserRouter, Route, Routes } from 'react-router-dom';
import { ErrorBoundary } from './components/ErrorBoundary';
import { Footer } from './components/Footer';
import { Navbar } from './components/Navbar';
import { StoreProvider, useStore } from './context/StoreContext';
import {
  AccountOrdersPage,
  AccountPage,
  OrderDetailsPage,
} from './pages/AccountPages';
import { AdminPortalPage } from './pages/AdminPages';
import { LoginPage, RegisterPage } from './pages/AuthPages';
import { CartPage } from './pages/CartPage';
import { CheckoutPage } from './pages/CheckoutPage';
import { HomePage } from './pages/HomePage';
import { PaymentResultPage } from './pages/PaymentResultPage';
import { ProductDetailsPage } from './pages/ProductDetailsPage';
import { ShopPage } from './pages/ShopPage';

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
                <Route path="/admin" element={<AdminPortalPage />} />
                <Route path="/admin/products" element={<AdminPortalPage />} />
                <Route path="/admin/orders" element={<AdminPortalPage />} />
                <Route path="/admin/payments" element={<AdminPortalPage />} />
                <Route path="/admin/customers" element={<AdminPortalPage />} />
                <Route path="/admin/refunds" element={<AdminPortalPage />} />
              </Routes>
            </main>
            <Footer />
            <ToastBanner />
          </div>
        </BrowserRouter>
      </StoreProvider>
    </ErrorBoundary>
  );
}
