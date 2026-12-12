import React, { useCallback, useEffect, useState } from 'react';
import { Star } from 'lucide-react';
import { useStore } from '../context/StoreContext';
import { shopService } from '../services/shopService';
import { Review } from '../types';
import { Stars } from './Stars';

export const ProductReviews: React.FC<{ productId: string }> = ({ productId }) => {
  const { firebaseUser, refreshCatalogue, showToast } = useStore();
  const [reviews, setReviews] = useState<Review[] | null>(null);
  const [loadFailed, setLoadFailed] = useState(false);
  const [canReview, setCanReview] = useState(false);
  const [hasReview, setHasReview] = useState(false);
  const [rating, setRating] = useState(0);
  const [comment, setComment] = useState('');
  const [saving, setSaving] = useState(false);

  const loadReviews = useCallback(async () => {
    try {
      setReviews(await shopService.fetchReviews(productId));
      setLoadFailed(false);
    } catch {
      setLoadFailed(true);
    }
  }, [productId]);

  useEffect(() => {
    setReviews(null);
    loadReviews();
  }, [loadReviews]);

  useEffect(() => {
    setCanReview(false);
    setHasReview(false);
    setRating(0);
    setComment('');
    if (!firebaseUser) return;
    let current = true;
    shopService
      .fetchMyReview(productId)
      .then((mine) => {
        if (!current) return;
        setCanReview(mine.canReview);
        setHasReview(Boolean(mine.review));
        setRating(mine.review?.rating || 0);
        setComment(mine.review?.comment || '');
      })
      .catch(() => {});
    return () => {
      current = false;
    };
  }, [productId, firebaseUser]);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!rating) {
      showToast('Please choose a star rating.', 'error');
      return;
    }
    setSaving(true);
    try {
      await shopService.saveMyReview(productId, rating, comment);
      setHasReview(true);
      showToast('Thank you for your review.', 'success');
      await Promise.all([loadReviews(), refreshCatalogue()]);
    } catch (err: any) {
      showToast(err.message, 'error');
    } finally {
      setSaving(false);
    }
  };

  const average = reviews?.length ? reviews.reduce((sum, r) => sum + r.rating, 0) / reviews.length : 0;

  return (
    <section className="space-y-6 pt-6 border-t border-stone-200">
      <div className="flex flex-wrap items-center gap-3">
        <h2 className="font-display text-2xl font-bold text-[#14281D]">Customer Reviews</h2>
        {average > 0 && (
          <span className="inline-flex items-center gap-2 text-sm text-stone-600">
            <Stars rating={average} className="w-4 h-4" /> {average.toFixed(1)} ({reviews!.length})
          </span>
        )}
      </div>

      {canReview && (
        <form onSubmit={submit} className="bg-white rounded-2xl border border-stone-200 p-5 space-y-3 max-w-xl">
          <p className="text-sm font-semibold text-[#14281D]">{hasReview ? 'Edit your review' : 'Rate this fruit'}</p>
          <div className="flex gap-1">
            {[1, 2, 3, 4, 5].map((n) => (
              <button key={n} type="button" onClick={() => setRating(n)} aria-label={`${n} star${n > 1 ? 's' : ''}`} aria-pressed={rating === n}>
                <Star className={`w-7 h-7 ${n <= rating ? 'fill-amber-400 text-amber-400' : 'text-stone-300'}`} />
              </button>
            ))}
          </div>
          <textarea
            rows={3}
            maxLength={1000}
            value={comment}
            onChange={(e) => setComment(e.target.value)}
            aria-label="Your review"
            placeholder="How was the taste and freshness? (optional)"
            className="w-full px-3.5 py-2.5 text-sm border border-stone-300 rounded-xl focus:outline-none focus:border-[#1B4332]"
          />
          <button type="submit" disabled={saving} className="px-5 py-2.5 rounded-xl bg-[#1B4332] text-white text-xs font-semibold disabled:opacity-50">
            {saving ? 'Saving...' : hasReview ? 'Update Review' : 'Post Review'}
          </button>
        </form>
      )}

      {loadFailed ? (
        <p className="text-sm text-stone-500">Reviews could not be loaded right now.</p>
      ) : reviews === null ? (
        <p className="text-sm text-stone-500">Loading reviews...</p>
      ) : reviews.length === 0 ? (
        <p className="text-sm text-stone-500">No reviews yet. You can review a fruit after it has been delivered to you.</p>
      ) : (
        <ul className="grid sm:grid-cols-2 gap-4">
          {reviews.map((r) => (
            <li key={r.reviewId} className="bg-white rounded-2xl border border-stone-200 p-5 space-y-2">
              <div className="flex items-center justify-between text-xs text-stone-500">
                <span className="font-semibold text-[#14281D]">{r.customerName}</span>
                <span>{new Date(r.createdAt).toLocaleDateString()}</span>
              </div>
              <Stars rating={r.rating} />
              {r.comment && <p className="text-sm text-stone-600 whitespace-pre-line break-words">{r.comment}</p>}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
};
