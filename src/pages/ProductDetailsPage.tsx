import React, { useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import {
  ArrowLeft,
  CheckCircle2,
  MapPin,
  Minus,
  Plus,
  ShieldCheck,
  ShoppingBag,
  Truck,
} from 'lucide-react';
import { ProductCard } from '../components/ProductCard';
import { ProductReviews } from '../components/ProductReviews';
import { ResilientFruitImage } from '../components/ResilientFruitImage';
import { WishlistButton } from '../components/WishlistButton';
import { useStore } from '../context/StoreContext';
import { inventoryService } from '../services/productService';

export const ProductDetailsPage: React.FC = () => {
  const { id } = useParams<{ id: string }>();
  const { products, addToCart } = useStore();
  const [quantity, setQuantity] = useState(1);

  const product = products.find((p) => p.id === id);

  if (!product) {
    return (
      <div className="max-w-[1360px] mx-auto px-4 sm:px-6 lg:px-8 py-16 text-center space-y-4">
        <h1 className="font-display text-2xl font-bold text-[#14281D]">Fruit Variety Not Found</h1>
        <p className="text-sm text-stone-600">
          The fruit you are looking for may have been removed or is temporarily unavailable.
        </p>
        <Link
          to="/shop"
          className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-[#1B4332] text-white text-xs font-semibold"
        >
          <ArrowLeft className="w-4 h-4" />
          <span>Back to Shop</span>
        </Link>
      </div>
    );
  }

  const stockInfo = inventoryService.getStockStatusLabel(product);
  const outOfStock = !inventoryService.isInStock(product, 1);

  const relatedProducts = products
    .filter((p) => p.enabled && p.id !== product.id && p.category === product.category)
    .slice(0, 4);

  const fallbackRelated =
    relatedProducts.length > 0
      ? relatedProducts
      : products.filter((p) => p.enabled && p.id !== product.id).slice(0, 4);

  return (
    <div className="max-w-[1360px] mx-auto px-4 sm:px-6 lg:px-8 py-10 space-y-16">
      {/* Breadcrumb */}
      <div className="flex items-center gap-2 text-xs text-stone-500">
        <Link to="/" className="hover:text-[#1B4332]">
          Home
        </Link>
        <span>/</span>
        <Link to="/shop" className="hover:text-[#1B4332]">
          Shop
        </Link>
        <span>/</span>
        <Link
          to={`/category/${product.category.toLowerCase().replace(/\s+/g, '-')}`}
          className="hover:text-[#1B4332]"
        >
          {product.category}
        </Link>
        <span>/</span>
        <span className="text-[#14281D] font-medium">{product.name}</span>
      </div>

      {/* Product Main Layout */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-10 lg:gap-12 items-start">
        <div className="lg:col-span-6">
          <div className="rounded-3xl overflow-hidden bg-stone-100 border border-stone-200 aspect-[4/3]">
            <ResilientFruitImage
              src={product.imageUrl}
              alt={product.name}
              productId={product.id}
              priority
              className="w-full h-full"
            />
          </div>
        </div>

        <div className="lg:col-span-6 space-y-6 bg-white p-6 sm:p-8 rounded-3xl border border-stone-200/90">
          <div className="space-y-2">
            <div className="flex items-center justify-between text-xs text-stone-500">
              <span className="uppercase tracking-wider font-semibold text-[#2D6A4F]">
                {product.category}
              </span>
              <span className="inline-flex items-center gap-1 text-stone-600">
                <MapPin className="w-3.5 h-3.5 text-[#E76F51]" />
                <span>Origin: {product.origin}</span>
              </span>
            </div>

            <div className="flex items-start justify-between gap-4">
              <h1 className="font-display text-3xl sm:text-4xl font-bold text-[#14281D]">
                {product.name}
              </h1>
              <WishlistButton productId={product.id} productName={product.name} />
            </div>

            <div className="flex items-baseline gap-3 pt-2">
              <span className="font-mono text-3xl font-bold text-[#14281D] tabular-nums">
                ₹{product.price}
              </span>
              <span className="text-sm text-stone-500">per {product.unit}</span>
              <span className="text-xs text-stone-400">· Inclusive of all taxes</span>
            </div>
          </div>

          <p className="text-sm sm:text-base text-stone-600 leading-relaxed">
            {product.description}
          </p>

          {/* Stock Availability */}
          <div className="py-3 px-4 rounded-xl bg-stone-50 border border-stone-200 flex items-center justify-between">
            <span className="text-xs font-medium text-stone-600">Availability Status</span>
            <span
              className={`text-xs font-semibold font-mono tabular-nums ${
                stockInfo.tone === 'in-stock'
                  ? 'text-[#2D6A4F]'
                  : stockInfo.tone === 'low-stock'
                  ? 'text-[#D97706]'
                  : 'text-[#DC2626]'
              }`}
            >
              {stockInfo.label}
            </span>
          </div>

          {/* Quantity & Add to Cart */}
          <div className="pt-2 flex flex-col sm:flex-row items-stretch sm:items-center gap-4">
            <div className="flex items-center justify-between border border-stone-300 rounded-xl px-3 py-2.5 bg-stone-50 sm:w-40">
              <button
                type="button"
                disabled={outOfStock || quantity <= 1}
                onClick={() => setQuantity((q) => Math.max(1, q - 1))}
                className="p-1.5 text-stone-600 hover:text-[#14281D] disabled:opacity-40"
                aria-label="Decrease quantity"
              >
                <Minus className="w-4 h-4" />
              </button>
              <span className="font-mono text-sm font-bold tabular-nums">
                {quantity} {product.unit}
              </span>
              <button
                type="button"
                disabled={outOfStock || quantity >= product.stock}
                onClick={() => setQuantity((q) => Math.min(product.stock, q + 1))}
                className="p-1.5 text-stone-600 hover:text-[#14281D] disabled:opacity-40"
                aria-label="Increase quantity"
              >
                <Plus className="w-4 h-4" />
              </button>
            </div>

            <button
              type="button"
              disabled={outOfStock}
              onClick={() => addToCart(product.id, quantity)}
              className={`flex-1 py-3.5 px-6 rounded-xl font-semibold text-sm flex items-center justify-center gap-2 transition-colors ${
                outOfStock
                  ? 'bg-stone-200 text-stone-500 cursor-not-allowed'
                  : 'bg-[#1B4332] hover:bg-[#143325] text-white shadow-xs'
              }`}
            >
              <ShoppingBag className="w-4 h-4" />
              <span>
                {outOfStock
                  ? 'Out of Stock'
                  : `Add to Basket · ₹${(product.price * quantity).toFixed(0)}`}
              </span>
            </button>
          </div>

          {/* Quality Guarantees */}
          <div className="pt-6 border-t border-stone-200 grid grid-cols-1 sm:grid-cols-3 gap-4 text-xs text-stone-600">
            <div className="flex items-center gap-2">
              <CheckCircle2 className="w-4 h-4 text-[#2D6A4F] shrink-0" />
              <span>100% Carbide-Free</span>
            </div>
            <div className="flex items-center gap-2">
              <Truck className="w-4 h-4 text-[#2D6A4F] shrink-0" />
              <span>Free Delivery</span>
            </div>
            <div className="flex items-center gap-2">
              <ShieldCheck className="w-4 h-4 text-[#2D6A4F] shrink-0" />
              <span>Freshness Guarantee</span>
            </div>
          </div>
        </div>
      </div>

      <ProductReviews productId={product.id} />

      {/* Related Products */}
      <div className="space-y-6 pt-6 border-t border-stone-200">
        <h2 className="font-display text-2xl font-bold text-[#14281D]">
          More Handpicked Fruits You May Like
        </h2>
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-6">
          {fallbackRelated.map((item) => (
            <ProductCard key={item.id} product={item} />
          ))}
        </div>
      </div>
    </div>
  );
};
