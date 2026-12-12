import React, { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import {
  AlertTriangle,
  ArrowRight,
  Minus,
  Plus,
  ShoppingBag,
  Tag,
  Trash2,
} from 'lucide-react';
import { ResilientFruitImage } from '../components/ResilientFruitImage';
import { useStore } from '../context/StoreContext';
import { describeCoupon } from '../lib/coupons';

export const CartPage: React.FC = () => {
  const {
    cartSummary,
    coupon,
    applyCoupon,
    removeCoupon,
    updateQuantity,
    removeFromCart,
    clearCart,
    showToast,
  } = useStore();
  const navigate = useNavigate();
  const [couponInput, setCouponInput] = useState(coupon?.code || '');
  const [applying, setApplying] = useState(false);

  const handleApplyCoupon = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!couponInput.trim()) {
      removeCoupon();
      return;
    }
    setApplying(true);
    try {
      const applied = await applyCoupon(couponInput);
      setCouponInput(applied.code);
      showToast(`Coupon ${applied.code}: ${describeCoupon(applied)}.`, 'success');
    } catch (err: any) {
      removeCoupon();
      showToast(err.message || 'This coupon could not be checked.', 'error');
    } finally {
      setApplying(false);
    }
  };

  if (cartSummary.detailedItems.length === 0) {
    return (
      <div className="max-w-[1360px] mx-auto px-4 sm:px-6 lg:px-8 py-20">
        <div className="bg-white rounded-3xl border border-stone-200 p-12 max-w-lg mx-auto text-center space-y-5">
          <div className="w-14 h-14 rounded-2xl bg-[#D8F3DC] text-[#1B4332] flex items-center justify-center mx-auto">
            <ShoppingBag className="w-7 h-7" />
          </div>
          <h1 className="font-display text-2xl font-bold text-[#14281D]">Your Basket is Empty</h1>
          <p className="text-sm text-stone-600">
            Explore our handpicked seasonal fruits and fill your basket with farm-fresh produce.
          </p>
          <Link
            to="/shop"
            className="inline-flex items-center gap-2 px-6 py-3 rounded-xl bg-[#1B4332] hover:bg-[#143325] text-white font-semibold text-sm transition-colors"
          >
            <span>Browse Fresh Fruits</span>
            <ArrowRight className="w-4 h-4" />
          </Link>
        </div>
      </div>
    );
  }

  return (
    <div className="max-w-[1360px] mx-auto px-4 sm:px-6 lg:px-8 py-10 space-y-8">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 border-b border-stone-200 pb-6">
        <div>
          <p className="text-xs font-semibold uppercase tracking-wider text-[#2D6A4F]">
            Review Your Selection
          </p>
          <h1 className="font-display text-3xl font-bold text-[#14281D] mt-1">Shopping Basket</h1>
        </div>
        <button
          type="button"
          onClick={clearCart}
          className="text-xs font-semibold text-stone-500 hover:text-red-600 self-start sm:self-auto"
        >
          Clear Entire Basket
        </button>
      </div>

      {!cartSummary.canCheckout && (
        <div className="p-4 rounded-2xl bg-red-50 border border-red-200 flex items-start gap-3 text-red-900">
          <AlertTriangle className="w-5 h-5 text-red-600 shrink-0 mt-0.5" />
          <div className="text-xs space-y-1">
            <p className="font-semibold">Some items in your basket exceed available stock</p>
            <p>
              Please adjust quantities or remove unavailable items before proceeding to checkout.
            </p>
          </div>
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-start">
        {/* Line Items */}
        <div className="lg:col-span-8 space-y-4">
          {cartSummary.detailedItems.map(({ product, quantity, lineTotal, hasStockIssue, stockMessage }) => (
            <div
              key={product.id}
              className={`bg-white rounded-2xl border p-4 sm:p-5 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4 ${
                hasStockIssue ? 'border-red-300 bg-red-50/20' : 'border-stone-200/90'
              }`}
            >
              <div className="flex items-center gap-4">
                <Link
                  to={`/product/${product.id}`}
                  className="w-20 h-20 rounded-xl overflow-hidden bg-stone-100 border border-stone-200 shrink-0"
                >
                  <ResilientFruitImage
                    src={product.imageUrl}
                    alt={product.name}
                    productId={product.id}
                    className="w-full h-full"
                  />
                </Link>
                <div>
                  <Link
                    to={`/product/${product.id}`}
                    className="font-display font-semibold text-base text-[#14281D] hover:text-[#1B4332]"
                  >
                    {product.name}
                  </Link>
                  <p className="text-xs text-stone-500 mt-0.5">
                    {product.category} · Origin: {product.origin}
                  </p>
                  <p className="font-mono text-xs font-semibold text-stone-700 mt-1 tabular-nums">
                    ₹{product.price} / {product.unit}
                  </p>
                  {hasStockIssue && (
                    <p className="text-xs font-semibold text-red-600 mt-1">
                      {stockMessage || `Only ${product.stock} ${product.unit} currently in stock`}
                    </p>
                  )}
                </div>
              </div>

              <div className="w-full sm:w-auto flex items-center justify-between sm:justify-end gap-5 border-t sm:border-t-0 pt-3 sm:pt-0 border-stone-100">
                <div className="flex items-center border border-stone-300 rounded-xl bg-stone-50">
                  <button
                    type="button"
                    onClick={() => updateQuantity(product.id, quantity - 1)}
                    className="p-2 text-stone-600 hover:text-[#14281D]"
                    aria-label="Decrease quantity"
                  >
                    <Minus className="w-3.5 h-3.5" />
                  </button>
                  <span className="px-3 font-mono text-xs font-semibold tabular-nums">
                    {quantity}
                  </span>
                  <button
                    type="button"
                    disabled={quantity >= product.stock}
                    onClick={() => updateQuantity(product.id, quantity + 1)}
                    className="p-2 text-stone-600 hover:text-[#14281D] disabled:opacity-40"
                    aria-label="Increase quantity"
                  >
                    <Plus className="w-3.5 h-3.5" />
                  </button>
                </div>

                <div className="text-right min-w-[76px]">
                  <p className="font-mono font-bold text-base text-[#14281D] tabular-nums">
                    ₹{lineTotal}
                  </p>
                </div>

                <button
                  type="button"
                  onClick={() => removeFromCart(product.id)}
                  className="p-2 text-stone-400 hover:text-red-600 transition-colors"
                  aria-label="Remove item"
                >
                  <Trash2 className="w-4 h-4" />
                </button>
              </div>
            </div>
          ))}
        </div>

        {/* Summary Card */}
        <div className="lg:col-span-4 bg-white rounded-3xl border border-stone-200/90 p-6 space-y-6 sticky top-24">
          <h2 className="font-display text-lg font-bold text-[#14281D]">Order Summary</h2>

          {/* Coupon Form */}
          <form onSubmit={handleApplyCoupon} className="space-y-2">
            <label className="block text-xs font-semibold text-stone-600">
              Promo Code
            </label>
            <div className="flex gap-2">
              <div className="relative flex-1">
                <Tag className="w-3.5 h-3.5 text-stone-400 absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={couponInput}
                  onChange={(e) => setCouponInput(e.target.value)}
                  placeholder="Enter code"
                  className="w-full pl-8 pr-3 py-2 text-xs font-mono uppercase bg-stone-50 border border-stone-200 rounded-xl focus:outline-none focus:border-[#1B4332]"
                />
              </div>
              <button
                type="submit"
                disabled={applying}
                className="px-4 py-2 rounded-xl bg-stone-900 hover:bg-stone-800 text-white text-xs font-semibold transition-colors disabled:opacity-50"
              >
                {applying ? 'Checking...' : 'Apply'}
              </button>
            </div>
            {coupon && (
              <p className="text-xs text-stone-600">
                <b className="font-mono">{coupon.code}</b>: {describeCoupon(coupon)}.
                {cartSummary.subtotal < coupon.minSubtotal &&
                  ` Add ₹${coupon.minSubtotal - cartSummary.subtotal} more to use it.`}{' '}
                <button
                  type="button"
                  onClick={() => {
                    removeCoupon();
                    setCouponInput('');
                  }}
                  className="underline font-semibold"
                >
                  Remove
                </button>
              </p>
            )}
          </form>

          <div className="space-y-3 pt-4 border-t border-stone-200 text-sm">
            <div className="flex justify-between text-stone-600">
              <span>Subtotal ({cartSummary.totalItemsCount} items)</span>
              <span className="font-mono font-semibold text-[#14281D] tabular-nums">
                ₹{cartSummary.subtotal}
              </span>
            </div>
            <div className="flex justify-between text-stone-600">
              <span>Delivery Fee</span>
              <span className="font-mono font-semibold text-[#14281D] tabular-nums">
                {cartSummary.deliveryFee === 0 ? 'FREE' : `₹${cartSummary.deliveryFee}`}
              </span>
            </div>
            <div className="flex justify-between text-stone-600">
              <span>Discount {coupon ? `(${coupon.code})` : ''}</span>
              <span className="font-mono font-semibold text-[#2D6A4F] tabular-nums">
                -₹{cartSummary.discount}
              </span>
            </div>

            <div className="pt-3 border-t border-stone-200 flex justify-between items-baseline">
              <span className="font-display font-bold text-base text-[#14281D]">Grand Total</span>
              <span className="font-mono font-bold text-2xl text-[#14281D] tabular-nums">
                ₹{cartSummary.totalAmount}
              </span>
            </div>
          </div>

          <button
            type="button"
            disabled={!cartSummary.canCheckout}
            onClick={() => navigate('/checkout')}
            className="w-full py-3.5 px-6 rounded-xl bg-[#1B4332] hover:bg-[#143325] text-white font-semibold text-sm flex items-center justify-center gap-2 transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
          >
            <span>Proceed to Checkout</span>
            <ArrowRight className="w-4 h-4" />
          </button>
        </div>
      </div>
    </div>
  );
};
