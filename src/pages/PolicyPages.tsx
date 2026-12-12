import React from 'react';
import { STORE_INFO } from '../lib/storeInfo';

const Policy: React.FC<{ title: string; children: React.ReactNode }> = ({ title, children }) => (
  <article className="max-w-3xl mx-auto px-4 sm:px-6 py-12 space-y-4 text-sm text-stone-700 leading-relaxed [&_h2]:font-display [&_h2]:text-lg [&_h2]:font-bold [&_h2]:text-[#14281D] [&_h2]:pt-4 [&_ul]:list-disc [&_ul]:pl-5 [&_ul]:space-y-1.5">
    <h1 className="font-display text-3xl font-bold text-[#14281D]">{title}</h1>
    <p className="text-xs text-stone-500">Last updated: {STORE_INFO.policiesUpdated}</p>
    {children}
    <h2>Contact</h2>
    <p>
      {STORE_INFO.name} · {STORE_INFO.supportEmail} · {STORE_INFO.supportPhone}
    </p>
  </article>
);

export const PrivacyPage: React.FC = () => (
  <Policy title="Privacy Policy">
    <h2>What we collect</h2>
    <ul>
      <li>Account details: your name, email address and sign-in method.</li>
      <li>Delivery details: your phone number, address and delivery instructions.</li>
      <li>Shopping details: your basket, wishlist, orders, refunds and reviews.</li>
    </ul>
    <p>We never see or store your card, UPI or bank details. You enter those directly with Razorpay.</p>
    <h2>How we use it</h2>
    <p>We use this information to run your account, take payment, deliver your orders, send order emails and handle refunds. We do not sell it or use it for advertising.</p>
    <h2>Who processes it for us</h2>
    <ul>
      <li>Google Firebase: sign-in and database.</li>
      <li>Razorpay: payments and refunds.</li>
      <li>Vercel: website hosting.</li>
      <li>Gmail: order emails, where enabled.</li>
    </ul>
    <h2>What other people can see</h2>
    <p>If you post a review, your first name, rating and comment are shown publicly. Nothing else on your account is public.</p>
    <h2>Storage on your device</h2>
    <p>We use your browser&apos;s storage to keep you signed in and to remember your basket and checkout form. We do not use advertising or tracking cookies.</p>
    <h2>Your choices</h2>
    <p>You can change your details on your account page. To ask for a copy of your data or to have it deleted, contact us below. We may need to keep order and payment records where the law requires it.</p>
  </Policy>
);

export const TermsPage: React.FC = () => (
  <Policy title="Terms of Service">
    <h2>Orders and prices</h2>
    <p>Prices are in Indian rupees. Your order is confirmed once payment is verified. If a price changes while you shop, the amount shown in the Razorpay window is the amount you pay.</p>
    <h2>Stock</h2>
    <p>Fruit is seasonal and stock is limited. If we cannot supply something you have paid for, we will refund it.</p>
    <h2>Delivery</h2>
    <p>We deliver to the PIN codes accepted at checkout. Please make sure someone can receive the order and that your phone number is correct.</p>
    <h2>Coupons</h2>
    <p>One coupon can be used per order. Coupons may have a minimum order value and an expiry date, and may be withdrawn at any time.</p>
    <h2>Accounts and reviews</h2>
    <p>Keep your password private. Reviews must be honest and respectful; we may remove reviews that are abusive or unrelated to the product.</p>
  </Policy>
);

export const RefundPolicyPage: React.FC = () => (
  <Policy title="Refund & Cancellation Policy">
    <h2>Cancelling an order</h2>
    <ul>
      <li>You can cancel from the order page until we start preparing the order.</li>
      <li>If you have already paid, cancelling starts a full refund automatically.</li>
      <li>Once the order is being prepared, contact us and we will help where we can.</li>
    </ul>
    <h2>Damaged, missing or poor-quality fruit</h2>
    <p>Contact us within 24 hours of delivery with your order number and a photo. We will offer a full or partial refund depending on the problem.</p>
    <h2>When you receive the money</h2>
    <p>Refunds go back to the payment method you used, through Razorpay. Banks usually take 5 to 7 working days to show it. You can follow the refund on your order page.</p>
  </Policy>
);
