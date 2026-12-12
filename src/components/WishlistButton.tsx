import React from 'react';
import { Heart } from 'lucide-react';
import { useStore } from '../context/StoreContext';

export const WishlistButton: React.FC<{ productId: string; productName: string; className?: string }> = ({
  productId,
  productName,
  className = '',
}) => {
  const { wishlist, toggleWishlist } = useStore();
  const saved = wishlist.includes(productId);
  return (
    <button
      type="button"
      aria-pressed={saved}
      aria-label={saved ? `Remove ${productName} from wishlist` : `Add ${productName} to wishlist`}
      onClick={() => toggleWishlist(productId)}
      className={`p-2 rounded-full bg-white/95 border border-stone-200 shadow-xs hover:bg-white transition-colors ${className}`}
    >
      <Heart className={`w-4 h-4 ${saved ? 'fill-[#E76F51] text-[#E76F51]' : 'text-stone-600'}`} />
    </button>
  );
};
