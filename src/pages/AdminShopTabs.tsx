import React, { useCallback, useEffect, useState } from 'react';
import { Trash2 } from 'lucide-react';
import { Stars } from '../components/Stars';
import { useStore } from '../context/StoreContext';
import { describeCoupon } from '../lib/coupons';
import { shopService } from '../services/shopService';
import { Coupon, Review } from '../types';

const card = 'bg-white rounded-3xl border border-stone-200/90 p-6 space-y-4';
const field = 'w-full px-3 py-2 border border-stone-300 rounded-xl text-xs';
const primary = 'px-5 py-2 rounded-xl bg-[#1B4332] text-white text-xs font-semibold disabled:opacity-50';
const heading = 'font-display font-bold text-lg text-[#14281D]';
const labelClass = 'text-xs font-semibold text-stone-700 space-y-1 block';

const BLANK = {
  code: '',
  type: 'percent' as Coupon['type'],
  value: '10',
  minSubtotal: '0',
  maxDiscount: '0',
  expires: '',
  active: true,
};

/** "2026-12-31" means valid until the end of that day, local time. */
const endOfDayIso = (date: string) => (date ? new Date(`${date}T23:59:59`).toISOString() : '');
const toDateInput = (iso: string) => {
  if (!iso) return '';
  const d = new Date(iso);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};

export const CouponsTab: React.FC = () => {
  const { showToast } = useStore();
  const [coupons, setCoupons] = useState<Coupon[] | null>(null);
  const [form, setForm] = useState(BLANK);
  const [editing, setEditing] = useState(false);
  const [busy, setBusy] = useState(false);

  const load = useCallback(
    () => shopService.fetchCoupons().then(setCoupons).catch((err) => showToast(err.message, 'error')),
    [showToast]
  );
  useEffect(() => {
    load();
  }, [load]);

  const run = async (action: () => Promise<unknown>, done: string) => {
    setBusy(true);
    try {
      await action();
      showToast(done, 'success');
      await load();
      return true;
    } catch (err: any) {
      showToast(err.message, 'error');
      return false;
    } finally {
      setBusy(false);
    }
  };

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    const code = form.code.trim().toUpperCase();
    if (!editing && coupons?.some((c) => c.code === code)) {
      showToast(`${code} already exists. Use Edit to change it.`, 'error');
      return;
    }
    const coupon: Coupon = {
      code,
      type: form.type,
      value: Number(form.value),
      minSubtotal: Number(form.minSubtotal || 0),
      maxDiscount: form.type === 'percent' ? Number(form.maxDiscount || 0) : 0,
      active: form.active,
      expiresAt: endOfDayIso(form.expires),
    };
    if (await run(() => shopService.saveCoupon(coupon), `Coupon ${code} saved.`)) {
      setForm(BLANK);
      setEditing(false);
    }
  };

  const numberInput = (key: 'value' | 'minSubtotal' | 'maxDiscount', label: string, min: number) => (
    <label className={labelClass}>
      <span>{label}</span>
      <input
        type="number"
        required
        min={min}
        step={1}
        value={form[key]}
        onChange={(e) => setForm({ ...form, [key]: e.target.value })}
        className={field}
      />
    </label>
  );

  return (
    <div className="space-y-6">
      <form onSubmit={submit} className={card}>
        <h2 className={heading}>{editing ? `Edit ${form.code}` : 'New Coupon'}</h2>
        <div className="grid sm:grid-cols-3 gap-4">
          <label className={labelClass}>
            <span>Code</span>
            <input
              required
              disabled={editing}
              pattern="[A-Za-z0-9]{3,20}"
              title="3 to 20 letters or digits"
              value={form.code}
              onChange={(e) => setForm({ ...form, code: e.target.value.toUpperCase() })}
              className={`${field} font-mono`}
            />
          </label>
          <label className={labelClass}>
            <span>Type</span>
            <select
              value={form.type}
              onChange={(e) => setForm({ ...form, type: e.target.value as Coupon['type'] })}
              className={field}
            >
              <option value="percent">Percent off</option>
              <option value="flat">Rupees off</option>
            </select>
          </label>
          {numberInput('value', form.type === 'percent' ? 'Discount (%)' : 'Discount (₹)', 1)}
          {numberInput('minSubtotal', 'Minimum order (₹)', 0)}
          {form.type === 'percent' && numberInput('maxDiscount', 'Maximum discount (₹, 0 = no limit)', 0)}
          <label className={labelClass}>
            <span>Last valid day (optional)</span>
            <input
              type="date"
              value={form.expires}
              onChange={(e) => setForm({ ...form, expires: e.target.value })}
              className={field}
            />
          </label>
        </div>
        <label className="inline-flex items-center gap-2 text-xs">
          <input type="checkbox" checked={form.active} onChange={(e) => setForm({ ...form, active: e.target.checked })} />
          Active
        </label>
        <div className="flex gap-3">
          <button type="submit" disabled={busy} className={primary}>
            Save Coupon
          </button>
          {editing && (
            <button
              type="button"
              onClick={() => {
                setForm(BLANK);
                setEditing(false);
              }}
              className="px-4 py-2 rounded-xl border border-stone-300 text-xs font-semibold"
            >
              Cancel
            </button>
          )}
        </div>
      </form>

      <div className={card}>
        <h2 className={heading}>Coupons</h2>
        {coupons === null ? (
          <p className="text-xs text-stone-500">Loading...</p>
        ) : coupons.length === 0 ? (
          <p className="text-xs text-stone-500">No coupons yet.</p>
        ) : (
          <div className="divide-y divide-stone-100 text-xs">
            {coupons.map((c) => {
              const expired = Boolean(c.expiresAt) && Date.parse(c.expiresAt) <= Date.now();
              return (
                <div key={c.code} className="py-3 flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <p className="font-mono font-bold text-[#14281D]">{c.code}</p>
                    <p className="text-stone-500">
                      {describeCoupon(c)}
                      {c.expiresAt && ` · until ${new Date(c.expiresAt).toLocaleDateString()}`}
                    </p>
                  </div>
                  <div className="flex items-center gap-3">
                    <span className={`font-semibold ${c.active && !expired ? 'text-[#2D6A4F]' : 'text-stone-400'}`}>
                      {expired ? 'Expired' : c.active ? 'Active' : 'Off'}
                    </span>
                    <button
                      type="button"
                      onClick={() => {
                        setEditing(true);
                        setForm({
                          code: c.code,
                          type: c.type,
                          value: String(c.value),
                          minSubtotal: String(c.minSubtotal),
                          maxDiscount: String(c.maxDiscount),
                          expires: toDateInput(c.expiresAt),
                          active: c.active,
                        });
                      }}
                      className="underline font-semibold"
                    >
                      Edit
                    </button>
                    <button
                      type="button"
                      disabled={busy}
                      aria-label={`Delete ${c.code}`}
                      onClick={() => {
                        if (window.confirm(`Delete coupon ${c.code}?`)) {
                          run(() => shopService.deleteCoupon(c.code), `Deleted ${c.code}.`);
                        }
                      }}
                      className="p-1 text-stone-400 hover:text-red-600"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
};

export const DeliveryAreaTab: React.FC = () => {
  const { showToast } = useStore();
  const [text, setText] = useState('');
  const [state, setState] = useState<'loading' | 'ready' | 'saving' | 'failed'>('loading');

  useEffect(() => {
    shopService
      .fetchSettings()
      .then((s) => {
        setText(s.deliveryPinPrefixes.join(', '));
        setState('ready');
      })
      .catch((err) => {
        setState('failed'); // saving an empty box now would wipe the real list
        showToast(err.message, 'error');
      });
  }, [showToast]);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setState('saving');
    try {
      const saved = await shopService.saveSettings({ deliveryPinPrefixes: text.split(/[\s,]+/).filter(Boolean) });
      setText(saved.deliveryPinPrefixes.join(', '));
      showToast(
        saved.deliveryPinPrefixes.length ? 'Delivery area saved.' : 'Saved. You now deliver everywhere in India.',
        'success'
      );
    } catch (err: any) {
      showToast(err.message, 'error');
    } finally {
      setState('ready');
    }
  };

  return (
    <form onSubmit={submit} className={`${card} max-w-2xl`}>
      <h2 className={heading}>Delivery Area</h2>
      <p className="text-xs text-stone-600 leading-relaxed">
        Enter the PIN codes you deliver to, separated by commas. You can also enter just the first digits:{' '}
        <b>560</b> covers every PIN code starting with 560 (Bengaluru). Leave it empty to deliver everywhere in India.
      </p>
      <textarea
        rows={4}
        value={text}
        disabled={state === 'loading' || state === 'failed'}
        onChange={(e) => setText(e.target.value)}
        aria-label="PIN codes"
        placeholder="560, 562114"
        className={`${field} font-mono`}
      />
      <button type="submit" disabled={state !== 'ready'} className={primary}>
        {state === 'saving' ? 'Saving...' : 'Save Delivery Area'}
      </button>
    </form>
  );
};

export const ReviewsTab: React.FC = () => {
  const { products, refreshCatalogue, showToast } = useStore();
  const [reviews, setReviews] = useState<Review[] | null>(null);

  useEffect(() => {
    shopService.fetchAllReviews().then(setReviews).catch((err) => showToast(err.message, 'error'));
  }, [showToast]);

  const remove = async (review: Review) => {
    if (!window.confirm(`Delete the review by ${review.customerName}?`)) return;
    try {
      await shopService.deleteReview(review.reviewId);
      setReviews((prev) => (prev || []).filter((r) => r.reviewId !== review.reviewId));
      showToast('Review deleted.', 'success');
      await refreshCatalogue();
    } catch (err: any) {
      showToast(err.message, 'error');
    }
  };

  return (
    <div className={card}>
      <h2 className={heading}>Latest Reviews</h2>
      {reviews === null ? (
        <p className="text-xs text-stone-500">Loading...</p>
      ) : reviews.length === 0 ? (
        <p className="text-xs text-stone-500">No reviews yet.</p>
      ) : (
        <div className="divide-y divide-stone-100 text-xs">
          {reviews.map((r) => (
            <div key={r.reviewId} className="py-3 flex items-start justify-between gap-4">
              <div className="space-y-1 min-w-0">
                <p className="font-semibold text-[#14281D]">
                  {products.find((p) => p.id === r.productId)?.name || r.productId} · {r.customerName}
                </p>
                <Stars rating={r.rating} />
                {r.comment && <p className="text-stone-600 whitespace-pre-line break-words">{r.comment}</p>}
              </div>
              <button
                type="button"
                aria-label="Delete review"
                onClick={() => remove(r)}
                className="p-1 text-stone-400 hover:text-red-600"
              >
                <Trash2 className="w-4 h-4" />
              </button>
            </div>
          ))}
        </div>
      )}
    </div>
  );
};
