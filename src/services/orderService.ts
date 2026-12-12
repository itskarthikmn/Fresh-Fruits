import { getAuthHeaders, safeFetchJson } from '../lib/firebase';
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
    saveToProfile?: boolean;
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


  async fetchMyOrders(): Promise<Order[]> {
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
    const headers = await getAuthHeaders();
    const { ok, data } = await safeFetchJson<any>(
      `/api/orders/${encodeURIComponent(orderId)}`,
      { headers }
    );
    if (!ok || !data?.order) {
      throw new Error(data?.error || 'Failed to load order details');
    }
    return data;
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
      // Fall back to the plain order lookup below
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

  async updateDeliveryDetails(
    orderId: string,
    payload: { customerDetails: OrderCustomerDetails; deliveryAddress: OrderDeliveryAddress }
  ): Promise<Order> {
    const headers = await getAuthHeaders();
    const { ok, data } = await safeFetchJson<any>(
      `/api/admin/orders/${encodeURIComponent(orderId)}/delivery`,
      {
        method: 'PATCH',
        headers,
        body: JSON.stringify(payload),
      }
    );
    if (!ok) {
      throw new Error(data?.error || 'Failed to update delivery details');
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

};
