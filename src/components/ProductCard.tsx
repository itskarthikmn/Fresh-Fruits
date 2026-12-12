import React, { useState } from 'react';
import { Link } from 'react-router-dom';
import { Minus, Plus, ShoppingBag } from 'lucide-react';
import { useStore } from '../context/StoreContext';
import { inventoryService } from '../services/productService';
import { Product } from '../types';
import { ResilientFruitImage } from './ResilientFruitImage';
import { Stars } from './Stars';
import { WishlistButton } from './WishlistButton';

interface ProductCardProps {
  product: Product;
}

export const ProductCard: React.FC<ProductCardProps> = ({ product }) => {
  const { addToCart } = useStore();
  const [qty, setQty] = useState(1);

  const stockInfo = inventoryService.getStockStatusLabel(product);
  const inStock = inventoryService.isInStock(product, 1);

  const handleDecrement = (e: React.MouseEvent) => {
    e.preventDefault();
    setQty((prev) => Math.max(1, prev - 1));
  };

  const handleIncrement = (e: React.MouseEvent) => {
    e.preventDefault();
    setQty((prev) => Math.min(product.stock || 1, prev + 1));
  };

  const handleAdd = (e: React.MouseEvent) => {
    e.preventDefault();
    if (!inStock) return;
    addToCart(product.id, qty);
    setQty(1);
  };

  return (
    <article className="group relative bg-white border border-stone-200/80 rounded-2xl overflow-hidden flex flex-col transition-transform duration-150 hover:-translate-y-0.5 hover:shadow-md">
      <Link to={`/product/${product.id}`} className="block relative aspect-[4/3] overflow-hidden bg-[#F4F1EA]">
        <ResilientFruitImage
          src={product.imageUrl}
          alt={product.name}
          productId={product.id}
          className="w-full h-full transition-transform duration-200 group-hover:scale-[1.03]"
        />
      </Link>
      <WishlistButton productId={product.id} productName={product.name} className="absolute top-3 right-3" />

      <div className="p-5 flex-1 flex flex-col justify-between gap-4">
        <div>
          <div className="flex items-center gap-1.5 text-xs text-stone-500 mb-1.5">
            <span>{product.category}</span>
            <span aria-hidden="true">·</span>
            <span>{product.origin}</span>
            <span aria-hidden="true">·</span>
            <span
              className={
                stockInfo.tone === 'out-of-stock'
                  ? 'text-red-700 font-medium'
                  : stockInfo.tone === 'low-stock'
                    ? 'text-amber-700 font-medium'
                    : 'text-[#2D6A4F]'
              }
            >
              {stockInfo.label}
            </span>
          </div>

          <Link
            to={`/product/${product.id}`}
            className="text-base font-semibold text-[#14281D] hover:text-[#1B4332] transition-colors line-clamp-1"
          >
            {product.name}
          </Link>
          {product.ratingCount ? (
            <span className="mt-1 flex items-center gap-1.5 text-[11px] text-stone-500">
              <Stars rating={(product.ratingSum || 0) / product.ratingCount} /> ({product.ratingCount})
            </span>
          ) : null}

          <p className="mt-1 text-xs text-stone-600 line-clamp-2 leading-relaxed">
            {product.description}
          </p>
        </div>

        <div className="pt-3 border-t border-stone-100 flex items-center justify-between gap-3">
          <div>
            <span className="text-[15px] font-bold text-[#14281D] font-mono tabular-nums">
              ₹{product.price}
            </span>
            <span className="text-xs text-stone-500"> / {product.unit}</span>
          </div>

          <div className="flex items-center gap-2">
            {inStock && (
              <div className="flex items-center border border-stone-200 rounded-lg bg-[#FAF8F5]">
                <button
                  type="button"
                  onClick={handleDecrement}
                  aria-label="Decrease quantity"
                  className="p-1.5 text-stone-600 hover:text-[#14281D] transition-colors"
                >
                  <Minus className="w-3.5 h-3.5" />
                </button>
                <span className="px-2 text-xs font-semibold font-mono tabular-nums text-[#14281D]">
                  {qty}
                </span>
                <button
                  type="button"
                  onClick={handleIncrement}
                  aria-label="Increase quantity"
                  className="p-1.5 text-stone-600 hover:text-[#14281D] transition-colors"
                >
                  <Plus className="w-3.5 h-3.5" />
                </button>
              </div>
            )}

            <button
              type="button"
              onClick={handleAdd}
              disabled={!inStock}
              className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap shrink-0 ${
                inStock
                  ? 'bg-[#1B4332] text-white hover:bg-[#143325]'
                  : 'bg-stone-200 text-stone-500 cursor-not-allowed'
              }`}
            >
              <ShoppingBag className="w-3.5 h-3.5" />
              <span>{inStock ? 'Add to Cart' : 'Unavailable'}</span>
            </button>
          </div>
        </div>
      </div>
    </article>
  );
};
