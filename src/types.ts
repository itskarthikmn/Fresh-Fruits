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
