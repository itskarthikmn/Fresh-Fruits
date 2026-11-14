import React from 'react';
import { Link, useLocation } from 'react-router-dom';
import { ShoppingBag, User } from 'lucide-react';
import { useStore } from '../context/StoreContext';

export const Navbar: React.FC = () => {
  const { cartSummary, firebaseUser, isAdmin, toast } = useStore();
  const location = useLocation();

  const isActive = (path: string) =>
    path === '/' ? location.pathname === '/' : location.pathname.startsWith(path);

  return (
    <>
      <header className="sticky top-0 z-40 bg-[#FAF8F5]/95 backdrop-blur-sm border-b border-stone-200/80">
        <div className="max-w-7xl mx-auto flex items-center justify-between gap-8 px-6 py-4">
          <Link
            to="/"
            className="text-xl font-bold tracking-tight text-[#1B4332] font-display whitespace-nowrap shrink-0"
          >
            FreshBasket
          </Link>

          <nav className="hidden md:flex items-center gap-7 text-sm font-medium text-stone-600">
            <Link
              to="/"
              className={`hover:text-[#1B4332] transition-colors whitespace-nowrap shrink-0 ${
                isActive('/') ? 'text-[#1B4332] font-semibold underline underline-offset-8' : ''
              }`}
            >
              Home
            </Link>
            <Link
              to="/shop"
              className={`hover:text-[#1B4332] transition-colors whitespace-nowrap shrink-0 ${
                isActive('/shop') || isActive('/category')
                  ? 'text-[#1B4332] font-semibold underline underline-offset-8'
                  : ''
              }`}
            >
              Shop Fruits
            </Link>
            <Link
              to="/account/orders"
              className={`hover:text-[#1B4332] transition-colors whitespace-nowrap shrink-0 ${
                isActive('/account/orders')
                  ? 'text-[#1B4332] font-semibold underline underline-offset-8'
                  : ''
              }`}
            >
              My Orders
            </Link>
            <Link
              to={firebaseUser ? '/account' : '/login'}
              className={`hover:text-[#1B4332] transition-colors whitespace-nowrap shrink-0 ${
                isActive('/account') && !isActive('/account/orders')
                  ? 'text-[#1B4332] font-semibold underline underline-offset-8'
                  : ''
              }`}
            >
              {firebaseUser ? 'Account' : 'Sign In'}
            </Link>
            {isAdmin && (
              <Link
                to="/admin"
                className={`hover:text-[#E76F51] transition-colors whitespace-nowrap shrink-0 ${
                  isActive('/admin')
                    ? 'text-[#E76F51] font-semibold underline underline-offset-8'
                    : 'text-[#1B4332]'
                }`}
              >
                Admin Console
              </Link>
            )}
          </nav>

          <div className="flex items-center gap-4 shrink-0">
            <Link
              to={firebaseUser ? '/account' : '/login'}
              className="md:hidden p-2 text-stone-700 hover:text-[#1B4332] transition-colors"
              aria-label="Account"
            >
              <User className="w-5 h-5" />
            </Link>
            <Link
              to="/cart"
              className="inline-flex items-center gap-2.5 px-4 py-2 text-xs font-semibold text-white bg-[#1B4332] rounded-lg hover:bg-[#143325] transition-colors whitespace-nowrap shrink-0"
            >
              <ShoppingBag className="w-4 h-4" />
              <span>Basket</span>
              <span className="font-mono tabular-nums">({cartSummary.totalItemsCount})</span>
            </Link>
          </div>
        </div>
      </header>

      {toast && (
        <div className="fixed bottom-5 right-5 z-50 max-w-sm bg-[#14281D] text-white px-4 py-3 rounded-xl shadow-lg border border-stone-700 text-sm flex items-center gap-3">
          <span>{toast.title}</span>
        </div>
      )}
    </>
  );
};
