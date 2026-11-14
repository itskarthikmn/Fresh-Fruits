import { collection, doc, getDoc, getDocs, query, setDoc, where } from 'firebase/firestore';
import { auth, db, getAuthHeaders, handleFirestoreError, OperationType } from '../lib/firebase';
import {
  CreateOrderResponse,
  Order,
  OrderCustomerDetails,
  OrderDeliveryAddress,
  OrderStatus,
  PaymentRecord,
  Product,
  RefundRecord,
  UserProfile,
  WebhookEventRecord,
} from '../types';

function stripUndefined<T extends Record<string, any>>(obj: T): T {
  const clean: Record<string, any> = {};
  for (const [k, v] of Object.entries(obj)) {
    if (v !== undefined) {
      clean[k] = v;
    }
  }
  return clean as T;
}

export const orderService = {
  async createCheckoutOrder(payload: {
    items: Array<{ productId: string; quantity: number; clientUnitPrice?: number }>;
    customerDetails: OrderCustomerDetails;
    deliveryAddress: OrderDeliveryAddress;
    couponCode?: string;
    clientExpectedSubtotal?: number;
    abortOnPriceChange?: boolean;
    existingOrderId?: string;
  }): Promise<CreateOrderResponse> {
    const headers = await getAuthHeaders();
    const res = await fetch('/api/payments/create-order', {
      method: 'POST',
      headers,
      body: JSON.stringify(payload),
    });
    const data = await res.json();
    if (!res.ok) {
      const error: any = new Error(data.error || 'Failed to create order');
      error.code = data.code;
      error.updatedPricing = data.updatedPricing;
      throw error;
    }

    const response = data as CreateOrderResponse;
    return response;
  },

  async verifyRazorpayPayment(payload: {
    localOrderId: string;
    razorpay_order_id: string;
    razorpay_payment_id: string;
    razorpay_signature: string;
  }): Promise<{
    alreadyVerified: boolean;
    order: Order;
    payment: PaymentRecord;
    message: string;
  }> {
    const headers = await getAuthHeaders();
    const res = await fetch('/api/payments/verify', {
      method: 'POST',
      headers,
      body: JSON.stringify(payload),
    });
    const data = await res.json();
    if (!res.ok) {
      const error: any = new Error(data.error || 'Payment verification failed');
      error.code = data.code;
      throw error;
    }

    return data;
  },

  async sandboxAuthorizeTestPayment(payload: {
    razorpayOrderId: string;
    localOrderId: string;
    simulateScenario?: 'success' | 'failed' | 'pending' | 'tampered_signature' | 'wrong_amount';
  }): Promise<{
    status?: string;
    razorpay_order_id: string;
    razorpay_payment_id: string;
    razorpay_signature?: string;
    error?: string;
    message?: string;
  }> {
    const headers = await getAuthHeaders();
    const res = await fetch('/api/payments/sandbox-authorize', {
      method: 'POST',
      headers,
      body: JSON.stringify(payload),
    });
    const data = await res.json();
    if (!res.ok) {
      throw new Error(data.error || 'Sandbox test authorization failed');
    }
    return data;
  },

  async fetchMyOrders(): Promise<Order[]> {
    if (auth.currentUser) {
      try {
        const q = query(
          collection(db, 'orders'),
          where('customerId', '==', auth.currentUser.uid)
        );
        const snap = await getDocs(q);
        if (!snap.empty) {
          const fsOrders = snap.docs.map((d) => d.data() as Order);
          return fsOrders.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
        }
      } catch (err) {
        if (err instanceof Error && err.message.includes('Missing or insufficient permissions')) {
          handleFirestoreError(err, OperationType.LIST, 'orders');
        }
      }
    }

    const headers = await getAuthHeaders();
    const res = await fetch('/api/orders', { headers });
    const data = await res.json();
    if (!res.ok) {
      throw new Error(data.error || 'Failed to load orders');
    }
    return data.orders || [];
  },

  async fetchOrderDetails(orderId: string): Promise<{
    order: Order;
    payment?: PaymentRecord;
    refunds: RefundRecord[];
  }> {
    const headers = await getAuthHeaders();
    const res = await fetch(`/api/orders/${encodeURIComponent(orderId)}`, { headers });
    if (res.ok) {
      return await res.json();
    }

    if (auth.currentUser) {
      try {
        const orderSnap = await getDoc(doc(db, 'orders', orderId));
        if (orderSnap.exists()) {
          const order = orderSnap.data() as Order;
          const payQuery = query(
            collection(db, 'payments'),
            where('customerId', '==', auth.currentUser.uid)
          );
          const paySnap = await getDocs(payQuery);
          const payment = paySnap.docs
            .map((d) => d.data() as PaymentRecord)
            .find((p) => p.localOrderId === orderId);
          return { order, payment, refunds: [] };
        }
      } catch (err) {
        if (err instanceof Error && err.message.includes('Missing or insufficient permissions')) {
          handleFirestoreError(err, OperationType.GET, `orders/${orderId}`);
        }
      }
    }

    throw new Error('Failed to load order details');
  },

  async refreshPaymentStatus(orderId: string): Promise<{
    order: Order;
    payment?: PaymentRecord;
    refunds: RefundRecord[];
  }> {
    const headers = await getAuthHeaders();
    const res = await fetch(`/api/payments/status/${encodeURIComponent(orderId)}`, { headers });
    const data = await res.json();
    if (!res.ok) {
      throw new Error(data.error || 'Failed to refresh payment status');
    }
    return data;
  },

  async fetchAdminOverview(): Promise<{
    stats: {
      totalOrders: number;
      totalRevenue: number;
      grossVerifiedRevenue: number;
      totalRefundedAmount: number;
      pendingOrders: number;
      totalCustomers: number;
      lowStockCount: number;
    };
    lowStockProducts: Product[];
    orders: Order[];
    payments: PaymentRecord[];
    refunds: RefundRecord[];
    webhookEvents: WebhookEventRecord[];
    customers: UserProfile[];
  }> {
    const headers = await getAuthHeaders();
    const res = await fetch('/api/admin/overview', { headers });
    const data = await res.json();
    if (!res.ok) {
      throw new Error(data.error || 'Failed to load admin overview');
    }
    return data;
  },

  async updateOrderStatus(orderId: string, orderStatus: OrderStatus): Promise<Order> {
    const headers = await getAuthHeaders();
    const res = await fetch(`/api/admin/orders/${encodeURIComponent(orderId)}/status`, {
      method: 'PATCH',
      headers,
      body: JSON.stringify({ orderStatus }),
    });
    const data = await res.json();
    if (!res.ok) {
      throw new Error(data.error || 'Failed to update order status');
    }
    return data.order;
  },

  async initiateRefund(
    paymentId: string,
    payload: { amount?: number; reason: string }
  ): Promise<{
    refund: RefundRecord;
    payment: PaymentRecord;
    order: Order;
  }> {
    const headers = await getAuthHeaders();
    const res = await fetch(`/api/payments/${encodeURIComponent(paymentId)}/refund`, {
      method: 'POST',
      headers,
      body: JSON.stringify(payload),
    });
    const data = await res.json();
    if (!res.ok) {
      throw new Error(data.error || 'Failed to initiate refund');
    }
    return data;
  },

  async simulateWebhook(payload: {
    eventType: 'payment.captured' | 'payment.failed' | 'order.paid';
    razorpayOrderId: string;
    razorpayPaymentId?: string;
    eventId?: string;
    tamperSignature?: boolean;
  }): Promise<{
    received: boolean;
    duplicate: boolean;
    event: WebhookEventRecord;
  }> {
    const headers = await getAuthHeaders();
    const res = await fetch('/api/admin/webhooks/simulate', {
      method: 'POST',
      headers,
      body: JSON.stringify(payload),
    });
    const data = await res.json();
    if (!res.ok) {
      throw new Error(data.error || 'Webhook simulation failed');
    }
    return data;
  },
};
