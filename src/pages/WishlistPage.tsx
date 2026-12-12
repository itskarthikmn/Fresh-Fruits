import React from 'react';
import { Link } from 'react-router-dom';
import { Heart } from 'lucide-react';
import { ProductCard } from '../components/ProductCard';
import { useStore } from '../context/StoreContext';

export const WishlistPage: React.FC = () => {
  const { firebaseUser, products, wishlist } = useStore();
  const saved = products.filter((p) => p.enabled && wishlist.includes(p.id));

  if (!firebaseUser || saved.length === 0) {
    return (
      <div className="max-w-md mx-auto px-4 py-16 text-center space-y-4">
        <Heart className="w-10 h-10 text-[#1B4332] mx-auto" />
        <h1 className="font-display text-2xl font-bold text-[#14281D]">Your Wishlist</h1>
        <p className="text-sm text-stone-600">
          {firebaseUser ? 'Tap the heart on any fruit to save it here.' : 'Sign in to save your favourite fruits.'}
        </p>
        <Link
          to={firebaseUser ? '/shop' : '/login?redirect=/account/wishlist'}
          className="inline-block px-6 py-3 rounded-xl bg-[#1B4332] text-white text-xs font-semibold"
        >
          {firebaseUser ? 'Browse Fruits' : 'Sign In'}
        </Link>
      </div>
    );
  }
  return (
    <div className="max-w-[1360px] mx-auto px-4 sm:px-6 lg:px-8 py-10 space-y-8">
      <h1 className="font-display text-3xl font-bold text-[#14281D]">Your Wishlist</h1>
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-6">
        {saved.map((p) => (
          <ProductCard key={p.id} product={p} />
        ))}
      </div>
    </div>
  );
};
