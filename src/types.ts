export type UserRole = 'customer' | 'admin';

export interface UserProfile {
  uid: string;
  name: string;
  email: string;
  phone: string;
  address: string;
  city: string;
  state: string;
  pinCode: string;
  role: UserRole;
  createdAt: string;
  updatedAt: string;
}

export type FruitCategoryName =
  | 'All Fruits'
  | 'Apples'
  | 'Bananas'
  | 'Citrus Fruits'
  | 'Grapes'
  | 'Berries'
  | 'Tropical Fruits'
  | 'Seasonal Fruits';

export interface CategoryItem {
  id: string;
  name: FruitCategoryName;
  slug: string;
  description: string;
}

export interface Product {
  id: string;
  name: string;
  category: Exclude<FruitCategoryName, 'All Fruits'>;
  description: string;
  price: number;
  unit: string;
  stock: number;
  imageUrl: string;
  featured: boolean;
  bestSeller: boolean;
  seasonal: boolean;
  enabled: boolean;
  origin: string;
  createdAt: string;
  updatedAt: string;
  /** Review totals, maintained by the server. Average = ratingSum / ratingCount. */
  ratingCount?: number;
  ratingSum?: number;
}

export interface Coupon {
  code: string;
  type: 'percent' | 'flat';
  /** Percent (1-100) or rupees. */
  value: number;
  minSubtotal: number;
  /** Cap in rupees for percent coupons; 0 = no cap. */
  maxDiscount: number;
  active: boolean;
  /** ISO timestamp, or '' for no expiry. */
  expiresAt: string;
}

export interface Review {
  reviewId: string;
  productId: string;
  customerName: string;
  rating: number;
  comment: string;
  createdAt: string;
  updatedAt: string;
}

export interface StoreSettings {
  /** PIN code prefixes the shop delivers to (e.g. "560"). Empty = everywhere in India. */
  deliveryPinPrefixes: string[];
}

export interface CartItem {
  productId: string;
  quantity: number;
}

export interface Cart {
  userId: string;
  items: CartItem[];
  updatedAt: string;
}

export type OrderStatus =
  | 'Pending Payment'
  | 'Payment Processing'
  | 'Confirmed'
  | 'Preparing'
  | 'Out for Delivery'
  | 'Delivered'
  | 'Cancelled'
  | 'Refund Processing'
  | 'Refunded';

export type PaymentStatus =
  | 'PENDING'
  | 'PROCESSING'
  | 'CAPTURED'
  | 'FAILED'
  | 'REFUND_PROCESSING'
  | 'PARTIALLY_REFUNDED'
  | 'REFUNDED';

export interface OrderCustomerDetails {
  fullName: string;
  email: string;
  phone: string;
}

export interface OrderDeliveryAddress {
  address: string;
  city: string;
  state: string;
  pinCode: string;
  instructions?: string;
}

export interface OrderLineItem {
  productId: string;
  name: string;
  unit: string;
  unitPrice: number;
  quantity: number;
  lineTotal: number;
  imageUrl: string;
}

export interface Order {
  orderId: string;
  customerId: string;
  customerDetails: OrderCustomerDetails;
  deliveryAddress: OrderDeliveryAddress;
  items: OrderLineItem[];
  subtotal: number;
  deliveryFee: number;
  discount: number;
  totalAmount: number;
  currency: 'INR';
  razorpayOrderId: string;
  paymentStatus: PaymentStatus;
  orderStatus: OrderStatus;
  createdAt: string;
  updatedAt: string;
  /** Server-managed fields (written only by the backend via the Admin SDK). */
  paymentRecordId?: string;
  /** Public Razorpay key id the razorpayOrderId was created with (identifies account + mode). */
  razorpayKeyId?: string;
  razorpayPaymentId?: string;
  paidAt?: string;
  stockDeducted?: boolean;
  /** Units actually taken from stock per product (less than ordered if stock ran out). */
  stockDeductions?: Record<string, number>;
  /** True once a cancellation/refund put the stock back. */
  stockRestored?: boolean;
  couponCode?: string;
  cancelledAt?: string;
  cancelledBy?: 'customer' | 'admin';
  /** Set when an admin edits the customer/delivery details after checkout. */
  deliveryUpdatedAt?: string;
  deliveryUpdatedBy?: string;
}

export interface PaymentRecord {
  paymentId: string;
  localOrderId: string;
  customerId: string;
  razorpayOrderId: string;
  razorpayPaymentId: string;
  amount: number;
  amountInPaise?: number;
  currency: 'INR';
  status: 'CREATED' | 'AUTHORIZED' | 'CAPTURED' | 'FAILED' | 'REFUND_PROCESSING' | 'PARTIALLY_REFUNDED' | 'REFUNDED';
  signatureVerified: boolean;
  capturedAt: string;
  createdAt: string;
  refundedAmount?: number;
  failureReason?: string;
}

export interface RefundRecord {
  refundId: string;
  paymentId: string;
  localOrderId: string;
  razorpayRefundId: string;
  amount: number;
  reason: string;
  status: 'PENDING' | 'PROCESSED' | 'FAILED';
  createdAt: string;
  updatedAt?: string;
  /** Order status to go back to if the refund fails. */
  previousOrderStatus?: OrderStatus;
  /** Set when the refund comes from a customer cancelling the order. */
  cancelledBy?: 'customer';
}

export interface WebhookEventRecord {
  eventId: string;
  eventType: string;
  razorpayOrderId: string;
  razorpayPaymentId: string;
  processedAt: string;
  status:
    | 'PROCESSED'
    | 'IGNORED_DUPLICATE'
    | 'IGNORED_STALE'
    | 'IGNORED_UNKNOWN_ORDER'
    | 'IGNORED_UNHANDLED_EVENT'
    | 'REJECTED_AMOUNT_MISMATCH';
  summary?: string;
}

export interface CreateOrderResponse {
  order: Order;
  payment: PaymentRecord;
  razorpayOrder: {
    id: string;
    amount: number;
    currency: 'INR';
    /** Public Razorpay key id (never the secret). */
    keyId: string;
  };
  priceChangedWarnings?: string[];
  reusedExistingOrder?: boolean;
}
