import React from 'react';
import { Link } from 'react-router-dom';
import { STORE_INFO } from '../lib/storeInfo';

export const Footer: React.FC = () => {
  return (
    <footer className="bg-[#14281D] text-stone-300 border-t border-stone-800 mt-20">
      <div className="max-w-7xl mx-auto px-6 py-14 grid grid-cols-1 md:grid-cols-4 gap-10">
        <div className="md:col-span-1">
          <Link to="/" className="text-xl font-bold text-white font-display tracking-tight">
            FreshFruits
          </Link>
          <p className="mt-3 text-sm text-stone-400 leading-relaxed">
            Freshness Delivered to Your Doorstep. Handpicked orchard harvests delivered within hours
            of morning sorting.
          </p>
          <p className="mt-4 text-xs text-stone-400">
            100% Carbide-Free · Cold-Chain Protected · Secure Razorpay Payments
          </p>
        </div>

        <div>
          <h3 className="text-sm font-semibold text-white mb-4">Orchard Categories</h3>
          <ul className="space-y-2.5 text-sm text-stone-400">
            <li>
              <Link to="/category/apples" className="hover:text-white transition-colors">
                Kashmir Apples
              </Link>
            </li>
            <li>
              <Link to="/category/seasonal-fruits" className="hover:text-white transition-colors">
                Seasonal Harvest
              </Link>
            </li>
            <li>
              <Link to="/category/citrus-fruits" className="hover:text-white transition-colors">
                Citrus Fruits
              </Link>
            </li>
            <li>
              <Link to="/category/berries" className="hover:text-white transition-colors">
                Mahabaleshwar Berries
              </Link>
            </li>
            <li>
              <Link to="/category/tropical-fruits" className="hover:text-white transition-colors">
                Tropical Fruits
              </Link>
            </li>
          </ul>
        </div>

        <div>
          <h3 className="text-sm font-semibold text-white mb-4">Customer Care</h3>
          <ul className="space-y-2.5 text-sm text-stone-400">
            <li>
              <Link to="/shop" className="hover:text-white transition-colors">
                Full Fruit Catalogue
              </Link>
            </li>
            <li>
              <Link to="/cart" className="hover:text-white transition-colors">
                Shopping Basket
              </Link>
            </li>
            <li>
              <Link to="/account/orders" className="hover:text-white transition-colors">
                Order Tracking
              </Link>
            </li>
            <li>
              <Link to="/account" className="hover:text-white transition-colors">
                Delivery Profile
              </Link>
            </li>
          </ul>
        </div>

        <div>
          <h3 className="text-sm font-semibold text-white mb-4">Quality & Security</h3>
          <p className="text-sm text-stone-400 leading-relaxed">
            Payments are handled by Razorpay and verified on our server. We never see or store your
            card, UPI or bank details.
          </p>
          <p className="mt-4 text-xs text-stone-400 font-mono tabular-nums">
            Support: {STORE_INFO.supportEmail} · {STORE_INFO.supportPhone}
          </p>
        </div>
      </div>

      <div className="border-t border-white/10">
        <div className="max-w-7xl mx-auto px-6 py-5 flex flex-col sm:flex-row items-center justify-between gap-4 text-xs text-stone-400">
          <span>© 2026 FreshFruits. All rights reserved.</span>
          <div className="flex flex-wrap items-center justify-center gap-x-6 gap-y-2">
            <Link to="/privacy" className="hover:text-white transition-colors">
              Privacy
            </Link>
            <Link to="/terms" className="hover:text-white transition-colors">
              Terms
            </Link>
            <Link to="/refund-policy" className="hover:text-white transition-colors">
              Refunds & Cancellation
            </Link>
            <Link to="/shop" className="hover:text-white transition-colors">
              Catalogue
            </Link>
            <Link to="/account/orders" className="hover:text-white transition-colors">
              Track Order
            </Link>
            <Link to="/admin" className="hover:text-white transition-colors">
              Admin Portal
            </Link>
            <a href="/images/credits.txt" className="hover:text-white transition-colors">
              Photo Credits
            </a>
          </div>
        </div>
      </div>
    </footer>
  );
};
