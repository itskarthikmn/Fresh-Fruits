import React from 'react';
import { Star } from 'lucide-react';

export const Stars: React.FC<{ rating: number; className?: string }> = ({ rating, className = 'w-3.5 h-3.5' }) => (
  <span className="inline-flex" role="img" aria-label={`${rating.toFixed(1)} out of 5 stars`}>
    {[1, 2, 3, 4, 5].map((n) => (
      <Star key={n} className={`${className} ${n <= Math.round(rating) ? 'fill-amber-400 text-amber-400' : 'text-stone-300'}`} />
    ))}
  </span>
);
