import { waitUntil } from '@vercel/functions';
import nodemailer, { type Transporter } from 'nodemailer';
import type { Order } from '../src/types.ts';

// Order emails through a free Gmail account (app password). Optional: without GMAIL_USER and
// GMAIL_APP_PASSWORD the shop works normally and no email is sent.

export type OrderEmailKind = 'confirmed' | 'out_for_delivery' | 'delivered' | 'cancelled' | 'refunded';

interface Mail {
  to: string;
  subject: string;
  html: string;
  text: string;
}

const env = (name: string) => (process.env[name] || '').trim();

export function isEmailConfigured(): boolean {
  return Boolean(env('GMAIL_USER') && env('GMAIL_APP_PASSWORD'));
}

let transporter: Transporter | null = null;
let testSink: ((mail: Mail) => void) | null = null;

/** Tests only: capture emails instead of sending them. */
export function captureEmailsForTests(sink: ((mail: Mail) => void) | null): void {
  testSink = sink;
}

async function deliver(mail: Mail): Promise<void> {
  if (testSink) {
    testSink(mail);
    return;
  }
  if (!isEmailConfigured()) return;
  transporter ??= nodemailer.createTransport({
    service: 'gmail',
    auth: { user: env('GMAIL_USER'), pass: env('GMAIL_APP_PASSWORD').replace(/\s+/g, '') },
    connectionTimeout: 10_000,
    greetingTimeout: 10_000,
    socketTimeout: 15_000,
  });
  await transporter.sendMail({ from: { name: 'FreshFruits', address: env('GMAIL_USER') }, ...mail });
}

const esc = (value: unknown) =>
  String(value ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);

function siteUrl(): string {
  const host = env('SITE_URL') || env('VERCEL_PROJECT_PRODUCTION_URL');
  if (!host) return '';
  return (/^https?:\/\//.test(host) ? host : `https://${host}`).replace(/\/+$/, '');
}

export function buildOrderEmail(kind: OrderEmailKind, order: Order, extra: { refundAmount?: number } = {}): Mail {
  const paid = order.paymentStatus === 'CAPTURED' || order.paymentStatus === 'PARTIALLY_REFUNDED';
  const copy: Record<OrderEmailKind, [subject: string, message: string]> = {
    confirmed: ['Order confirmed', 'Thank you! We have received your payment and will start packing your fruit.'],
    out_for_delivery: ['Out for delivery', 'Your order has left our store and is on its way to you.'],
    delivered: ['Delivered', 'Your order has been delivered. Enjoy! You can rate the fruit on its product page.'],
    cancelled: [
      'Order cancelled',
      paid
        ? 'Your order has been cancelled. We will email you again when your refund is issued.'
        : 'Your order has been cancelled. You have not been charged.',
    ],
    refunded: [
      `Refund of ₹${extra.refundAmount ?? order.totalAmount} issued`,
      `We have issued a refund of ₹${extra.refundAmount ?? order.totalAmount}. Banks usually take 5 to 7 working days to credit it.`,
    ],
  };
  const [subject, message] = copy[kind];
  const a = order.deliveryAddress;
  const address = `${a.address}, ${a.city}, ${a.state} ${a.pinCode}`;
  const site = siteUrl();
  const link = site ? `${site}/account/orders/${encodeURIComponent(order.orderId)}` : '';
  const rows = order.items
    .map((i) => `<tr><td style="padding:6px 0">${esc(i.name)} × ${i.quantity} ${esc(i.unit)}</td><td align="right">₹${i.lineTotal}</td></tr>`)
    .join('');
  return {
    to: order.customerDetails.email,
    subject: `${subject} – FreshFruits order ${order.orderId}`,
    text: [
      `Hello ${order.customerDetails.fullName},`, '', message, '',
      ...order.items.map((i) => `${i.name} x ${i.quantity} ${i.unit}: ₹${i.lineTotal}`),
      ...(order.discount > 0 ? [`Discount: -₹${order.discount}`] : []),
      `Total: ₹${order.totalAmount}`, '', `Delivery address: ${address}`,
      ...(link ? ['', `View your order: ${link}`] : []),
    ].join('\n'),
    html: `<div style="font-family:Arial,sans-serif;max-width:520px;margin:auto;color:#14281D">
<h2 style="color:#1B4332">${esc(subject)}</h2>
<p>Hello ${esc(order.customerDetails.fullName)},</p><p>${esc(message)}</p>
<p style="color:#666">Order ${esc(order.orderId)}</p>
<table width="100%" style="border-collapse:collapse;border-top:1px solid #ddd">${rows}
${order.discount > 0 ? `<tr><td>Discount</td><td align="right">-₹${order.discount}</td></tr>` : ''}
<tr><td style="padding:8px 0"><b>Total</b></td><td align="right"><b>₹${order.totalAmount}</b></td></tr></table>
<p><b>Delivery address</b><br>${esc(address)}</p>
${link ? `<p><a href="${esc(link)}" style="color:#1B4332">View your order</a></p>` : ''}</div>`,
  };
}

/**
 * Sends in the background: an email problem must never fail or slow down a payment. waitUntil
 * keeps the Vercel function alive until the message has gone out.
 */
export function sendOrderEmail(kind: OrderEmailKind, order: Order, extra: { refundAmount?: number } = {}): void {
  waitUntil(
    (async () => deliver(buildOrderEmail(kind, order, extra)))().catch((err: any) => {
      console.error('[email] not sent', { kind, orderId: order.orderId, code: err?.code, message: err?.message });
    })
  );
}
