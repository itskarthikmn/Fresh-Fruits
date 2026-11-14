import { collection, doc, getDoc, getDocs, query, where } from 'firebase/firestore';
import {
  auth,
  db,
  getAuthHeaders,
  handleFirestoreError,
  OperationType,
  safeFetchJson,
} from '../lib/firebase';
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

export const orderService = {
  async createCheckoutOrder(payload: {
    items: Array<{ productId: string; quantity: number; clientUnitPrice?: number }>;
    customerDetails: OrderCustomerDetails;
    deliveryAddress: OrderDeliveryAddress;
    couponCode?: string;
    clientExpectedSubtotal?: number;
    abortOnPriceChange?: boolean;
    existingOrderId?: string;
    idempotencyKey?: string;
  }): Promise<CreateOrderResponse> {
    const headers = await getAuthHeaders();
    const { ok, status, data } = await safeFetchJson<any>('/api/payments/create-order', {
      method: 'POST',
      headers,
      body: JSON.stringify(payload),
    });

    if (!ok) {
      const error: any = new Error(data?.error || `Failed to create checkout order (HTTP ${status})`);
      error.status = status;
      error.code = data?.code;
      error.updatedPricing = data?.updatedPricing;
      throw error;
    }

    return data as CreateOrderResponse;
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
    const { ok, status, data } = await safeFetchJson<any>('/api/payments/verify', {
      method: 'POST',
      headers,
      body: JSON.stringify(payload),
    });

    if (!ok) {
      const error: any = new Error(data?.error || `Payment verification failed (HTTP ${status})`);
      error.status = status;
      error.code = data?.code;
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
    const { ok, status, data } = await safeFetchJson<any>('/api/payments/sandbox-authorize', {
      method: 'POST',
      headers,
      body: JSON.stringify(payload),
    });

    if (!ok) {
      throw new Error(data?.error || `Sandbox test authorization failed (HTTP ${status})`);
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
    const { ok, data } = await safeFetchJson<any>('/api/orders', { headers });
    if (!ok) {
      throw new Error(data?.error || 'Failed to load orders');
    }
    return data.orders || [];
  },

  async fetchOrderDetails(orderId: string): Promise<{
    order: Order;
    payment?: PaymentRecord;
    refunds: RefundRecord[];
  }> {
    try {
      const headers = await getAuthHeaders();
      const { ok, data } = await safeFetchJson<any>(
        `/api/orders/${encodeURIComponent(orderId)}`,
        { headers }
      );
      if (ok && data?.order) {
        return data;
      }
    } catch {
      // Fallback to direct Firestore read if backend endpoint is unreachable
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
    try {
      const headers = await getAuthHeaders();
      const { ok, data } = await safeFetchJson<any>(
        `/api/payments/status/${encodeURIComponent(orderId)}`,
        { headers }
      );
      if (ok && data?.order) {
        return data;
      }
    } catch {
      // Fallback to direct Firestore read
    }

    return this.fetchOrderDetails(orderId);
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
    const { ok, data } = await safeFetchJson<any>('/api/admin/overview', { headers });
    if (!ok) {
      throw new Error(data?.error || 'Failed to load admin overview');
    }
    return data;
  },

  async updateOrderStatus(orderId: string, orderStatus: OrderStatus): Promise<Order> {
    const headers = await getAuthHeaders();
    const { ok, data } = await safeFetchJson<any>(
      `/api/admin/orders/${encodeURIComponent(orderId)}/status`,
      {
        method: 'PATCH',
        headers,
        body: JSON.stringify({ orderStatus }),
      }
    );
    if (!ok) {
      throw new Error(data?.error || 'Failed to update order status');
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
    const { ok, data } = await safeFetchJson<any>(
      `/api/payments/${encodeURIComponent(paymentId)}/refund`,
      {
        method: 'POST',
        headers,
        body: JSON.stringify(payload),
      }
    );
    if (!ok) {
      throw new Error(data?.error || 'Failed to initiate refund');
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
    const { ok, data } = await safeFetchJson<any>('/api/admin/webhooks/simulate', {
      method: 'POST',
      headers,
      body: JSON.stringify(payload),
    });
    if (!ok) {
      throw new Error(data?.error || 'Webhook simulation failed');
    }
    return data;
  },
};
