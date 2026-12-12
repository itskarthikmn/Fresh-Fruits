import React, { useState } from 'react';
import { Link } from 'react-router-dom';
import { auth, sendPasswordResetEmail } from '../lib/firebase';

export const ForgotPasswordPage: React.FC = () => {
  const [email, setEmail] = useState('');
  const [sentTo, setSentTo] = useState('');
  const [error, setError] = useState('');
  const [submitting, setSubmitting] = useState(false);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setSubmitting(true);
    const address = email.trim();
    try {
      await sendPasswordResetEmail(auth, address);
      setSentTo(address);
    } catch (err: any) {
      if (err?.code === 'auth/user-not-found') {
        setSentTo(address); // do not reveal which emails have accounts
      } else if (err?.code === 'auth/too-many-requests') {
        setError('Too many attempts. Please wait a few minutes and try again.');
      } else if (err?.code === 'auth/invalid-email') {
        setError('Please enter a valid email address.');
      } else {
        setError('The reset email could not be sent. Check your connection and try again.');
      }
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="max-w-md mx-auto px-4 py-16">
      <div className="bg-white rounded-3xl border border-stone-200/90 p-8 space-y-5">
        <h1 className="font-display text-2xl font-bold text-[#14281D] text-center">Reset Your Password</h1>
        {sentTo ? (
          <p className="text-sm text-stone-600 leading-relaxed" role="status">
            If an account exists for <b>{sentTo}</b>, we have sent it a link to choose a new password. Check your spam
            folder too. If you normally use Google to sign in, you do not need a password.
          </p>
        ) : (
          <form onSubmit={submit} className="space-y-4">
            <p className="text-xs text-stone-600">Enter your account email and we will send you a reset link.</p>
            {error && <p role="alert" className="p-3 rounded-xl bg-red-50 border border-red-200 text-xs text-red-800">{error}</p>}
            <input
              type="email"
              required
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              aria-label="Email address"
              placeholder="you@example.com"
              className="w-full px-3.5 py-2.5 text-sm border border-stone-300 rounded-xl focus:outline-none focus:border-[#1B4332]"
            />
            <button type="submit" disabled={submitting} className="w-full py-3 rounded-xl bg-[#1B4332] text-white font-semibold text-sm disabled:opacity-50">
              {submitting ? 'Sending...' : 'Send Reset Link'}
            </button>
          </form>
        )}
        <p className="text-center text-xs">
          <Link to="/login" className="font-semibold text-[#1B4332] hover:underline">Back to Sign In</Link>
        </p>
      </div>
    </div>
  );
};
