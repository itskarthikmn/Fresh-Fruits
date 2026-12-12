import React, { useCallback, useEffect, useState } from 'react';
import { Link, useLocation } from 'react-router-dom';
import {
  AlertTriangle,
  Boxes,
  CheckCircle2,
  CreditCard,
  Edit3,
  LayoutDashboard,
  Lock,
  MapPin,
  Package,
  Plus,
  RefreshCw,
  RotateCcw,
  Shield,
  Star,
  Tag,
  Trash2,
  Users,
  Webhook,
} from 'lucide-react';
import { ResilientFruitImage } from '../components/ResilientFruitImage';
import { useStore } from '../context/StoreContext';
import { orderService } from '../services/orderService';
import { productService } from '../services/productService';
import { shopService } from '../services/shopService';
import { CouponsTab, DeliveryAreaTab, ReviewsTab } from './AdminShopTabs';
import {
  FruitCategoryName,
  Order,
  OrderStatus,
  PaymentRecord,
  Product,
  RefundRecord,
  UserProfile,
  WebhookEventRecord,
} from '../types';

const ADMIN_TABS = [
  { path: '/admin', label: 'Overview', icon: LayoutDashboard },
  { path: '/admin/products', label: 'Products & Stock', icon: Boxes },
  { path: '/admin/orders', label: 'Orders', icon: Package },
  { path: '/admin/payments', label: 'Payments & Webhooks', icon: CreditCard },
  { path: '/admin/customers', label: 'Customers', icon: Users },
  { path: '/admin/refunds', label: 'Refunds', icon: RotateCcw },
  { path: '/admin/coupons', label: 'Coupons', icon: Tag },
  { path: '/admin/delivery', label: 'Delivery Area', icon: MapPin },
  { path: '/admin/reviews', label: 'Reviews', icon: Star },
];

// Mirrors ALLOWED_STATUS_TRANSITIONS in server/app.ts (the server is the authority; this only
// keeps the dropdown from offering moves the server would reject).
const NEXT_ORDER_STATUSES: Record<OrderStatus, OrderStatus[]> = {
  'Pending Payment': ['Cancelled'],
  'Payment Processing': ['Cancelled'],
  Confirmed: ['Preparing', 'Cancelled'],
  Preparing: ['Out for Delivery', 'Cancelled'],
  'Out for Delivery': ['Delivered'],
  Delivered: [],
  Cancelled: [],
  'Refund Processing': [],
  Refunded: [],
};

const DELIVERY_LOCKED_STATUSES: OrderStatus[] = ['Delivered', 'Cancelled', 'Refund Processing', 'Refunded'];

interface DeliveryForm {
  orderId: string;
  fullName: string;
  email: string;
  phone: string;
  address: string;
  city: string;
  state: string;
  pinCode: string;
  instructions: string;
}

const FRUIT_CATEGORIES: Array<Exclude<FruitCategoryName, 'All Fruits'>> = [
  'Apples',
  'Bananas',
  'Citrus Fruits',
  'Grapes',
  'Berries',
  'Tropical Fruits',
  'Seasonal Fruits',
];

export const AdminPortalPage: React.FC = () => {
  const {
    firebaseUser,
    isAdmin,
    products,
    refreshCatalogue,
    showToast,
  } = useStore();
  const location = useLocation();

  const [loading, setLoading] = useState(true);
  const [stats, setStats] = useState({
    totalOrders: 0,
    totalRevenue: 0,
    grossVerifiedRevenue: 0,
    totalRefundedAmount: 0,
    pendingOrders: 0,
    totalCustomers: 0,
    lowStockCount: 0,
  });
  const [lowStockProducts, setLowStockProducts] = useState<Product[]>([]);
  const [orders, setOrders] = useState<Order[]>([]);
  const [payments, setPayments] = useState<PaymentRecord[]>([]);
  const [refunds, setRefunds] = useState<RefundRecord[]>([]);
  const [webhookEvents, setWebhookEvents] = useState<WebhookEventRecord[]>([]);
  const [customers, setCustomers] = useState<UserProfile[]>([]);

  // Product Form Modal State
  const [editingProduct, setEditingProduct] = useState<Partial<Product> | null>(null);
  const [isNewProduct, setIsNewProduct] = useState(false);

  // Refund Form Modal State
  const [refundTargetPayment, setRefundTargetPayment] = useState<PaymentRecord | null>(null);
  const [refundAmountInput, setRefundAmountInput] = useState('');
  const [refundReasonInput, setRefundReasonInput] = useState('Customer requested cancellation');
  const [submittingAction, setSubmittingAction] = useState(false);
  const [uploadingImage, setUploadingImage] = useState(false);

  // Delivery details modal state
  const [deliveryForm, setDeliveryForm] = useState<DeliveryForm | null>(null);
  const [expandedOrderId, setExpandedOrderId] = useState<string | null>(null);

  const loadAdminData = useCallback(async () => {
    if (!isAdmin) {
      setLoading(false);
      return;
    }
    setLoading(true);
    try {
      const data = await orderService.fetchAdminOverview();
      setStats(data.stats);
      setLowStockProducts(data.lowStockProducts);
      setOrders(data.orders);
      setPayments(data.payments);
      setRefunds(data.refunds);
      setWebhookEvents(data.webhookEvents);
      setCustomers(data.customers);
    } catch (err: any) {
      showToast(err.message || 'Failed to load admin overview', 'error');
    } finally {
      setLoading(false);
    }
  }, [isAdmin, showToast]);

  useEffect(() => {
    loadAdminData();
  }, [loadAdminData]);

  if (!firebaseUser) {
    return (
      <div className="max-w-md mx-auto px-4 py-16 text-center space-y-4">
        <Lock className="w-10 h-10 text-[#1B4332] mx-auto" />
        <h1 className="font-display text-2xl font-bold text-[#14281D]">Admin Authentication Required</h1>
        <p className="text-xs text-stone-600">
          Please sign in with an authorized administrator account to access FreshFruits Operations.
        </p>
        <Link
          to="/login?redirect=/admin"
          className="inline-block px-6 py-3 rounded-xl bg-[#1B4332] text-white text-xs font-semibold"
        >
          Sign In
        </Link>
      </div>
    );
  }

  if (!isAdmin) {
    return (
      <div className="max-w-lg mx-auto px-4 py-16">
        <div className="bg-white rounded-3xl border border-stone-200 p-8 text-center space-y-5">
          <Shield className="w-10 h-10 text-amber-600 mx-auto" />
          <h1 className="font-display text-2xl font-bold text-[#14281D]">
            Admin Role Required (RBAC Guard)
          </h1>
          <p className="text-xs text-stone-600 leading-relaxed">
            Your account (<span className="font-mono">{firebaseUser.email}</span>) does not have
            administrator access. If you are the store owner, sign in with the administrator
            account or ask an existing administrator to grant access.
          </p>
        </div>
      </div>
    );
  }

  const handleSaveProduct = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingProduct) return;
    setSubmittingAction(true);
    try {
      if (isNewProduct) {
        await productService.createProduct(editingProduct);
        showToast('Created new fruit product in catalogue.', 'success');
      } else if (editingProduct.id) {
        await productService.updateProduct(editingProduct.id, editingProduct);
        showToast(`Updated ${editingProduct.name}.`, 'success');
      }
      setEditingProduct(null);
      await refreshCatalogue();
      await loadAdminData();
    } catch (err: any) {
      showToast(err.message || 'Product save failed', 'error');
    } finally {
      setSubmittingAction(false);
    }
  };

  const handleDeleteProduct = async (product: Product) => {
    if (!window.confirm(`Delete ${product.name}? To hide it for now, switch it to Disabled instead.`)) return;
    setSubmittingAction(true);
    try {
      await productService.deleteProduct(product.id);
      showToast(`Deleted ${product.name} from catalogue.`, 'info');
      await refreshCatalogue();
      await loadAdminData();
    } catch (err: any) {
      showToast(err.message || 'Failed to delete product', 'error');
    } finally {
      setSubmittingAction(false);
    }
  };

  const handleSyncRefund = async (refundId: string) => {
    setSubmittingAction(true);
    try {
      const refund = await shopService.syncRefund(refundId);
      const text = { PENDING: 'still in progress', PROCESSED: 'completed', FAILED: 'failed' }[refund.status];
      showToast(`Refund is ${text}.`, refund.status === 'FAILED' ? 'error' : 'info');
      await loadAdminData();
    } catch (err: any) {
      showToast(err.message, 'error');
    } finally {
      setSubmittingAction(false);
    }
  };

  const handleImageFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = ''; // allow choosing the same file again
    if (!file) return;
    setUploadingImage(true);
    try {
      const imageUrl = await shopService.uploadProductImage(file);
      setEditingProduct((prev) => (prev ? { ...prev, imageUrl } : prev));
      showToast('Photo uploaded. Save the product to use it.', 'success');
    } catch (err: any) {
      showToast(err.message, 'error');
    } finally {
      setUploadingImage(false);
    }
  };

  const handleOrderStatusUpdate = async (orderId: string, nextStatus: OrderStatus) => {
    if (nextStatus === 'Cancelled') {
      const target = orders.find((o) => o.orderId === orderId);
      const paid = target && ['CAPTURED', 'PARTIALLY_REFUNDED'].includes(target.paymentStatus);
      const note = paid ? ' The customer has paid, so also issue the refund from the Refunds tab.' : '';
      if (!window.confirm(`Cancel order ${orderId}?${note}`)) return;
    }
    try {
      await orderService.updateOrderStatus(orderId, nextStatus);
      showToast(`Order ${orderId} updated to ${nextStatus}.`, 'success');
      await loadAdminData();
      await refreshCatalogue();
    } catch (err: any) {
      showToast(err.message || 'Failed to update order status', 'error');
    }
  };

  const openDeliveryEditor = (order: Order) => {
    setDeliveryForm({
      orderId: order.orderId,
      fullName: order.customerDetails.fullName,
      email: order.customerDetails.email,
      phone: order.customerDetails.phone,
      address: order.deliveryAddress.address,
      city: order.deliveryAddress.city,
      state: order.deliveryAddress.state,
      pinCode: order.deliveryAddress.pinCode,
      instructions: order.deliveryAddress.instructions || '',
    });
  };

  const handleSaveDelivery = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!deliveryForm) return;
    setSubmittingAction(true);
    try {
      const { orderId, fullName, email, phone, ...address } = deliveryForm;
      await orderService.updateDeliveryDetails(orderId, {
        customerDetails: { fullName, email, phone },
        deliveryAddress: address,
      });
      showToast(`Delivery details updated for ${orderId}.`, 'success');
      setDeliveryForm(null);
      await loadAdminData();
    } catch (err: any) {
      showToast(err.message || 'Failed to update delivery details', 'error');
    } finally {
      setSubmittingAction(false);
    }
  };

  const handleInitiateRefund = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!refundTargetPayment) return;
    setSubmittingAction(true);
    try {
      const parsedAmount = refundAmountInput.trim()
        ? Number(refundAmountInput)
        : undefined;
      const result = await orderService.initiateRefund(refundTargetPayment.paymentId, {
        amount: parsedAmount,
        reason: refundReasonInput.trim() || 'Admin initiated refund',
      });
      showToast(
        result.refund.status === 'PROCESSED'
          ? 'Refund completed.'
          : 'Refund accepted by Razorpay. Its status updates when the money is sent.',
        'success'
      );
      setRefundTargetPayment(null);
      setRefundAmountInput('');
      await loadAdminData();
      await refreshCatalogue();
    } catch (err: any) {
      showToast(err.message || 'Refund failed', 'error');
    } finally {
      setSubmittingAction(false);
    }
  };


  const currentPath = location.pathname.replace(/\/+$/, '') || '/admin';

  return (
    <div className="max-w-[1360px] mx-auto px-4 sm:px-6 lg:px-8 py-8 space-y-8">
      {/* Admin Top Header */}
      <div className="bg-[#14281D] text-white rounded-3xl p-6 sm:p-8 flex flex-col lg:flex-row lg:items-center justify-between gap-6">
        <div className="space-y-1">
          <div className="flex items-center gap-2 text-xs font-mono uppercase tracking-wider text-[#D8F3DC]">
            <Shield className="w-4 h-4" />
            <span>FreshFruits Operations & Payment Control Center</span>
          </div>
          <h1 className="font-display text-2xl sm:text-3xl font-bold">
            Admin Management Dashboard
          </h1>
          <p className="text-xs text-stone-300">
            Real-time inventory control, order fulfillment, Razorpay payment verification, and
            refund management.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <button
            type="button"
            onClick={() => {
              loadAdminData();
              refreshCatalogue();
            }}
            className="px-4 py-2.5 rounded-xl bg-white/10 hover:bg-white/15 text-white text-xs font-semibold inline-flex items-center gap-2 transition-colors"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
            <span>Sync Data</span>
          </button>
          <button
            type="button"
            onClick={() => {
              setIsNewProduct(true);
              setEditingProduct({
                name: '',
                category: 'Seasonal Fruits',
                description: '',
                price: 120,
                unit: 'kg',
                stock: 25,
                imageUrl: '',
                origin: 'Ratnagiri, Maharashtra',
                featured: false,
                bestSeller: false,
                seasonal: true,
                enabled: true,
              });
            }}
            className="px-4 py-2.5 rounded-xl bg-[#E76F51] hover:bg-[#d65f41] text-white text-xs font-semibold inline-flex items-center gap-1.5 transition-colors"
          >
            <Plus className="w-4 h-4" />
            <span>Add New Fruit</span>
          </button>
        </div>
      </div>

      {/* Sub-navigation Tabs */}
      <div className="flex items-center gap-2 overflow-x-auto pb-1">
        {ADMIN_TABS.map((tab) => {
          const Icon = tab.icon;
          const active = currentPath === tab.path;
          return (
            <Link
              key={tab.path}
              to={tab.path}
              className={`px-4 py-2.5 rounded-xl text-xs font-semibold inline-flex items-center gap-2 whitespace-nowrap border transition-colors ${
                active
                  ? 'bg-[#1B4332] text-white border-[#1B4332]'
                  : 'bg-white text-stone-700 border-stone-200 hover:border-stone-300'
              }`}
            >
              <Icon className="w-4 h-4" />
              <span>{tab.label}</span>
            </Link>
          );
        })}
      </div>

      {/* TAB 1: OVERVIEW (/admin) */}
      {currentPath === '/admin' && (
        <div className="space-y-8">
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-4">
            <div className="bg-white p-5 rounded-2xl border border-stone-200/90">
              <p className="text-xs text-stone-500">Net Verified Revenue</p>
              <p className="font-mono text-2xl font-bold text-[#14281D] mt-1 tabular-nums">
                ₹{stats.totalRevenue}
              </p>
              <p className="text-[11px] text-stone-500 mt-1 font-mono">
                Gross: ₹{stats.grossVerifiedRevenue} · Refunded: ₹{stats.totalRefundedAmount}
              </p>
            </div>

            <div className="bg-white p-5 rounded-2xl border border-stone-200/90">
              <p className="text-xs text-stone-500">Total Orders</p>
              <p className="font-mono text-2xl font-bold text-[#14281D] mt-1 tabular-nums">
                {stats.totalOrders}
              </p>
              <p className="text-[11px] text-[#2D6A4F] mt-1">All local + Razorpay orders</p>
            </div>

            <div className="bg-white p-5 rounded-2xl border border-stone-200/90">
              <p className="text-xs text-stone-500">Active / Pending Orders</p>
              <p className="font-mono text-2xl font-bold text-[#E76F51] mt-1 tabular-nums">
                {stats.pendingOrders}
              </p>
              <p className="text-[11px] text-stone-500 mt-1">Awaiting fulfillment or payment</p>
            </div>

            <div className="bg-white p-5 rounded-2xl border border-stone-200/90">
              <p className="text-xs text-stone-500">Registered Customers</p>
              <p className="font-mono text-2xl font-bold text-[#14281D] mt-1 tabular-nums">
                {stats.totalCustomers}
              </p>
              <p className="text-[11px] text-stone-500 mt-1">Firebase Auth accounts</p>
            </div>

            <div className="bg-white p-5 rounded-2xl border border-stone-200/90">
              <p className="text-xs text-stone-500">Low Stock Alerts</p>
              <p className="font-mono text-2xl font-bold text-amber-600 mt-1 tabular-nums">
                {stats.lowStockCount}
              </p>
              <p className="text-[11px] text-stone-500 mt-1">Varieties ≤ 10 units</p>
            </div>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
            <div className="lg:col-span-7 bg-white rounded-3xl border border-stone-200/90 p-6 space-y-4">
              <div className="flex items-center justify-between">
                <h2 className="font-display font-bold text-base text-[#14281D]">Recent Orders</h2>
                <Link
                  to="/admin/orders"
                  className="text-xs font-semibold text-[#1B4332] hover:underline"
                >
                  Manage All Orders
                </Link>
              </div>
              {orders.length === 0 ? (
                <p className="text-xs text-stone-500 py-6 text-center">
                  No customer orders placed yet.
                </p>
              ) : (
                <div className="divide-y divide-stone-100">
                  {orders.slice(0, 6).map((order) => (
                    <div
                      key={order.orderId}
                      className="py-3 flex items-center justify-between text-xs gap-4"
                    >
                      <div>
                        <p className="font-mono font-bold text-[#14281D]">{order.orderId}</p>
                        <p className="text-stone-500">
                          {order.customerDetails.fullName} · {order.items.length} items
                        </p>
                      </div>
                      <div className="text-right">
                        <p className="font-mono font-bold text-[#14281D] tabular-nums">
                          ₹{order.totalAmount}
                        </p>
                        <p className="text-[11px] text-[#2D6A4F] font-semibold">
                          {order.orderStatus} ({order.paymentStatus})
                        </p>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>

            <div className="lg:col-span-5 bg-white rounded-3xl border border-stone-200/90 p-6 space-y-4">
              <div className="flex items-center justify-between">
                <h2 className="font-display font-bold text-base text-[#14281D]">
                  Low Stock & Out-of-Stock Alerts
                </h2>
                <Link
                  to="/admin/products"
                  className="text-xs font-semibold text-[#1B4332] hover:underline"
                >
                  Restock Inventory
                </Link>
              </div>
              {lowStockProducts.length === 0 ? (
                <div className="p-6 text-center text-xs text-stone-500 space-y-1">
                  <CheckCircle2 className="w-6 h-6 text-[#2D6A4F] mx-auto" />
                  <p>All fruit varieties have healthy stock levels (&gt; 10 units).</p>
                </div>
              ) : (
                <div className="divide-y divide-stone-100">
                  {lowStockProducts.map((p) => (
                    <div
                      key={p.id}
                      className="py-3 flex items-center justify-between text-xs gap-3"
                    >
                      <div>
                        <p className="font-semibold text-[#14281D]">{p.name}</p>
                        <p className="text-stone-500">{p.category}</p>
                      </div>
                      <div className="flex items-center gap-3">
                        <span
                          className={`font-mono font-bold tabular-nums ${
                            p.stock === 0 ? 'text-red-600' : 'text-amber-600'
                          }`}
                        >
                          {p.stock} {p.unit}
                        </span>
                        <button
                          type="button"
                          onClick={async () => {
                            await productService.updateProduct(p.id, { stock: p.stock + 25 });
                            showToast(`Restocked +25 ${p.unit} of ${p.name}`, 'success');
                            await refreshCatalogue();
                            await loadAdminData();
                          }}
                          className="px-2.5 py-1 rounded-lg bg-[#D8F3DC] text-[#1B4332] font-semibold hover:bg-[#b7e4c7]"
                        >
                          +25 {p.unit}
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* TAB 2: PRODUCTS & INVENTORY (/admin/products) */}
      {currentPath === '/admin/products' && (
        <div className="bg-white rounded-3xl border border-stone-200/90 overflow-hidden">
          <div className="p-6 border-b border-stone-200 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div>
              <h2 className="font-display font-bold text-lg text-[#14281D]">
                Product Catalogue & Inventory Control
              </h2>
              <p className="text-xs text-stone-500">
                Edit fruit prices, stock quantities, categories, or enable/disable listings.
              </p>
            </div>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="bg-stone-50 border-b border-stone-200 text-stone-600 font-semibold">
                  <th className="py-3.5 px-4">Fruit</th>
                  <th className="py-3.5 px-4">Category</th>
                  <th className="py-3.5 px-4">Price</th>
                  <th className="py-3.5 px-4">Stock</th>
                  <th className="py-3.5 px-4">Status</th>
                  <th className="py-3.5 px-4 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-stone-100">
                {products.map((product) => (
                  <tr key={product.id} className="hover:bg-stone-50/70">
                    <td className="py-3.5 px-4">
                      <p className="font-semibold text-[#14281D]">{product.name}</p>
                      <p className="text-[11px] text-stone-500">{product.origin}</p>
                    </td>
                    <td className="py-3.5 px-4 text-stone-600">{product.category}</td>
                    <td className="py-3.5 px-4 font-mono font-semibold text-[#14281D] tabular-nums">
                      ₹{product.price} / {product.unit}
                    </td>
                    <td className="py-3.5 px-4">
                      <div className="flex items-center gap-2">
                        <span
                          className={`font-mono font-bold tabular-nums ${
                            product.stock === 0
                              ? 'text-red-600'
                              : product.stock <= 10
                              ? 'text-amber-600'
                              : 'text-[#2D6A4F]'
                          }`}
                        >
                          {product.stock} {product.unit}
                        </span>
                      </div>
                    </td>
                    <td className="py-3.5 px-4">
                      <button
                        type="button"
                        onClick={async () => {
                          await productService.updateProduct(product.id, {
                            enabled: !product.enabled,
                          });
                          await refreshCatalogue();
                          await loadAdminData();
                        }}
                        className={`font-semibold ${
                          product.enabled ? 'text-[#2D6A4F]' : 'text-stone-400'
                        }`}
                      >
                        {product.enabled ? 'Enabled' : 'Disabled'}
                      </button>
                    </td>
                    <td className="py-3.5 px-4 text-right space-x-2">
                      <button
                        type="button"
                        onClick={() => {
                          setIsNewProduct(false);
                          setEditingProduct({ ...product });
                        }}
                        className="p-1.5 rounded-lg border border-stone-200 hover:bg-stone-100 text-stone-700 inline-flex items-center"
                        title="Edit product"
                      >
                        <Edit3 className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => handleDeleteProduct(product)}
                        className="p-1.5 rounded-lg border border-stone-200 hover:bg-red-50 text-red-600 inline-flex items-center"
                        title="Delete product"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* TAB 3: ORDERS MANAGEMENT (/admin/orders) */}
      {currentPath === '/admin/orders' && (
        <div className="bg-white rounded-3xl border border-stone-200/90 overflow-hidden">
          <div className="p-6 border-b border-stone-200">
            <h2 className="font-display font-bold text-lg text-[#14281D]">
              Customer Orders & Fulfillment Status
            </h2>
            <p className="text-xs text-stone-500">
              Update order lifecycle states from Confirmed to Preparing, Out for Delivery, and
              Delivered.
            </p>
          </div>

          {orders.length === 0 ? (
            <p className="p-8 text-center text-xs text-stone-500">No orders recorded yet.</p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="bg-stone-50 border-b border-stone-200 text-stone-600 font-semibold">
                    <th className="py-3.5 px-4">Order ID</th>
                    <th className="py-3.5 px-4">Customer</th>
                    <th className="py-3.5 px-4">Items</th>
                    <th className="py-3.5 px-4">Total</th>
                    <th className="py-3.5 px-4">Payment</th>
                    <th className="py-3.5 px-4">Order Status</th>
                    <th className="py-3.5 px-4 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-stone-100">
                  {orders.map((order) => {
                    const nextStatuses = NEXT_ORDER_STATUSES[order.orderStatus] || [];
                    const deliveryLocked = DELIVERY_LOCKED_STATUSES.includes(order.orderStatus);
                    const expanded = expandedOrderId === order.orderId;
                    return (
                    <React.Fragment key={order.orderId}>
                    <tr className="hover:bg-stone-50/70">
                      <td className="py-3.5 px-4 font-mono font-bold text-[#14281D]">
                        {order.orderId}
                        <p className="text-[10px] font-normal text-stone-400">
                          {new Date(order.createdAt).toLocaleString()}
                        </p>
                      </td>
                      <td className="py-3.5 px-4">
                        <p className="font-semibold text-[#14281D]">
                          {order.customerDetails.fullName}
                        </p>
                        <p className="text-stone-500">
                          {order.deliveryAddress.city} · {order.customerDetails.phone}
                        </p>
                      </td>
                      <td className="py-3.5 px-4 max-w-xs">
                        {order.items.map((i) => `${i.name} (${i.quantity})`).join(', ')}
                      </td>
                      <td className="py-3.5 px-4 font-mono font-bold text-[#14281D] tabular-nums">
                        ₹{order.totalAmount}
                      </td>
                      <td className="py-3.5 px-4 font-mono text-stone-700">
                        {order.paymentStatus}
                        {order.orderStatus === 'Cancelled' &&
                          ['CAPTURED', 'PARTIALLY_REFUNDED'].includes(order.paymentStatus) && (
                            <Link to="/admin/refunds" className="block text-[10px] font-semibold text-red-700 underline">
                              Refund due
                            </Link>
                          )}
                      </td>
                      <td className="py-3.5 px-4">
                        <select
                          value={order.orderStatus}
                          disabled={nextStatuses.length === 0}
                          onChange={(e) =>
                            handleOrderStatusUpdate(order.orderId, e.target.value as OrderStatus)
                          }
                          className="px-3 py-1.5 rounded-lg border border-stone-300 bg-white text-xs font-semibold text-[#14281D] focus:outline-none focus:border-[#1B4332] disabled:bg-stone-100 disabled:text-stone-500"
                        >
                          {[order.orderStatus, ...nextStatuses].map((st) => (
                            <option key={st} value={st}>
                              {st === order.orderStatus ? st : `→ ${st}`}
                            </option>
                          ))}
                        </select>
                      </td>
                      <td className="py-3.5 px-4 text-right whitespace-nowrap space-x-2">
                        <button
                          type="button"
                          onClick={() => setExpandedOrderId(expanded ? null : order.orderId)}
                          className="px-2.5 py-1.5 rounded-lg border border-stone-300 text-stone-700 font-semibold text-[11px] hover:bg-stone-100"
                        >
                          {expanded ? 'Hide' : 'Details'}
                        </button>
                        <button
                          type="button"
                          disabled={deliveryLocked}
                          title={deliveryLocked ? `Locked: order is ${order.orderStatus}` : 'Edit delivery details'}
                          onClick={() => openDeliveryEditor(order)}
                          className="px-2.5 py-1.5 rounded-lg bg-[#1B4332] text-white font-semibold text-[11px] disabled:opacity-40 disabled:cursor-not-allowed"
                        >
                          Edit delivery
                        </button>
                      </td>
                    </tr>
                    {expanded && (
                      <tr className="bg-stone-50/80">
                        <td colSpan={7} className="px-4 py-4">
                          <div className="grid sm:grid-cols-3 gap-4 text-xs">
                            <div className="space-y-0.5">
                              <p className="font-semibold text-stone-500 uppercase text-[10px] tracking-wider">Customer</p>
                              <p className="font-semibold text-[#14281D]">{order.customerDetails.fullName}</p>
                              <p>
                                <a className="underline" href={`tel:${order.customerDetails.phone}`}>{order.customerDetails.phone}</a>
                              </p>
                              <p>
                                <a className="underline" href={`mailto:${order.customerDetails.email}`}>{order.customerDetails.email}</a>
                              </p>
                            </div>
                            <div className="space-y-0.5">
                              <p className="font-semibold text-stone-500 uppercase text-[10px] tracking-wider">Deliver to</p>
                              <p className="whitespace-pre-line">{order.deliveryAddress.address}</p>
                              <p>
                                {order.deliveryAddress.city}, {order.deliveryAddress.state} – {order.deliveryAddress.pinCode}
                              </p>
                              {order.deliveryAddress.instructions && (
                                <p className="text-amber-800">Note: {order.deliveryAddress.instructions}</p>
                              )}
                              {order.deliveryUpdatedAt && (
                                <p className="text-[10px] text-stone-400">
                                  Edited {new Date(order.deliveryUpdatedAt).toLocaleString()}
                                  {order.deliveryUpdatedBy ? ` by ${order.deliveryUpdatedBy}` : ''}
                                </p>
                              )}
                            </div>
                            <div className="space-y-0.5">
                              <p className="font-semibold text-stone-500 uppercase text-[10px] tracking-wider">Items</p>
                              {order.items.map((i) => (
                                <p key={i.productId}>
                                  {i.name} × {i.quantity} {i.unit} — ₹{i.lineTotal}
                                </p>
                              ))}
                              {order.discount > 0 && <p>Discount: −₹{order.discount}</p>}
                              <p className="font-bold text-[#14281D]">Total: ₹{order.totalAmount}</p>
                              {order.razorpayPaymentId && (
                                <p className="font-mono text-[10px] text-stone-400">{order.razorpayPaymentId}</p>
                              )}
                            </div>
                          </div>
                        </td>
                      </tr>
                    )}
                    </React.Fragment>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {/* TAB 4: PAYMENTS & WEBHOOKS (/admin/payments) */}
      {currentPath === '/admin/payments' && (
        <div className="space-y-8">
          <div className="bg-white rounded-3xl border border-stone-200/90 overflow-hidden">
            <div className="p-6 border-b border-stone-200">
              <h2 className="font-display font-bold text-lg text-[#14281D]">
                Razorpay Payment Verification Ledger
              </h2>
              <p className="text-xs text-stone-500">
                Inspect Razorpay Order IDs, Payment IDs, HMAC-SHA256 verification status, and
                trigger signed webhooks or refunds.
              </p>
            </div>

            {payments.length === 0 ? (
              <p className="p-8 text-center text-xs text-stone-500">
                No payment records created yet.
              </p>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse text-xs">
                  <thead>
                    <tr className="bg-stone-50 border-b border-stone-200 text-stone-600 font-semibold">
                      <th className="py-3.5 px-4">Local Order</th>
                      <th className="py-3.5 px-4">Razorpay Order ID</th>
                      <th className="py-3.5 px-4">Payment ID</th>
                      <th className="py-3.5 px-4">Amount</th>
                      <th className="py-3.5 px-4">Status & HMAC</th>
                      <th className="py-3.5 px-4 text-right">Refund Actions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-stone-100">
                    {payments.map((pay) => (
                      <tr key={pay.paymentId} className="hover:bg-stone-50/70">
                        <td className="py-3.5 px-4 font-mono font-bold text-[#14281D]">
                          {pay.localOrderId}
                        </td>
                        <td className="py-3.5 px-4 font-mono text-stone-700">
                          {pay.razorpayOrderId}
                        </td>
                        <td className="py-3.5 px-4 font-mono text-stone-700">
                          {pay.razorpayPaymentId || '—'}
                        </td>
                        <td className="py-3.5 px-4 font-mono font-bold text-[#14281D] tabular-nums">
                          ₹{pay.amount}
                          {pay.refundedAmount ? (
                            <span className="block text-[10px] text-amber-700">
                              Refunded: ₹{pay.refundedAmount}
                            </span>
                          ) : null}
                        </td>
                        <td className="py-3.5 px-4">
                          <span className="font-mono font-semibold text-[#14281D]">
                            {pay.status}
                          </span>
                          <span className="block text-[10px] text-stone-500">
                            HMAC Verified: {pay.signatureVerified ? 'Yes' : 'No'}
                          </span>
                        </td>
                        <td className="py-3.5 px-4 text-right space-x-2">
                          {(pay.status === 'CAPTURED' || pay.status === 'PARTIALLY_REFUNDED') && (
                            <button
                              type="button"
                              onClick={() => {
                                setRefundTargetPayment(pay);
                                const remaining = pay.amount - (pay.refundedAmount || 0);
                                setRefundAmountInput(String(remaining));
                              }}
                              className="px-2.5 py-1.5 rounded-lg bg-[#E76F51] hover:bg-[#d65f41] text-white font-semibold text-[11px]"
                            >
                              Issue Refund
                            </button>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>

          {/* Webhook Events Idempotency Log */}
          <div className="bg-white rounded-3xl border border-stone-200/90 p-6 space-y-4">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <Webhook className="w-5 h-5 text-[#1B4332]" />
                <h3 className="font-display font-bold text-base text-[#14281D]">
                  Razorpay Webhook Event Log (`POST /api/payments/webhook`)
                </h3>
              </div>
            </div>

            {webhookEvents.length === 0 ? (
              <p className="text-xs text-stone-500">
                No webhook events received yet. Configure a Razorpay webhook pointing to
                /api/payments/webhook (events: payment.captured, payment.failed, order.paid,
                refund.processed, refund.failed).
              </p>
            ) : (
              <div className="divide-y divide-stone-100 text-xs">
                {webhookEvents.map((ev, idx) => (
                  <div
                    key={`${ev.eventId}-${idx}`}
                    className="py-2.5 flex flex-wrap items-center justify-between gap-2"
                  >
                    <div className="font-mono">
                      <span className="font-bold text-[#14281D]">{ev.eventType}</span> ·{' '}
                      <span className="text-stone-500">{ev.eventId}</span>
                    </div>
                    <div className="text-stone-600">{ev.summary}</div>
                    <span
                      className={`font-mono font-semibold ${
                        ev.status === 'PROCESSED' ? 'text-[#2D6A4F]' : 'text-amber-700'
                      }`}
                    >
                      {ev.status}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {/* TAB 5: CUSTOMERS (/admin/customers) */}
      {currentPath === '/admin/customers' && (
        <div className="bg-white rounded-3xl border border-stone-200/90 overflow-hidden">
          <div className="p-6 border-b border-stone-200">
            <h2 className="font-display font-bold text-lg text-[#14281D]">
              Registered Customer Directory
            </h2>
            <p className="text-xs text-stone-500">
              Customer profiles and saved delivery destinations.
            </p>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="bg-stone-50 border-b border-stone-200 text-stone-600 font-semibold">
                  <th className="py-3.5 px-4">Name</th>
                  <th className="py-3.5 px-4">Email</th>
                  <th className="py-3.5 px-4">Phone</th>
                  <th className="py-3.5 px-4">City / PIN</th>
                  <th className="py-3.5 px-4">Role</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-stone-100">
                {customers.map((c) => (
                  <tr key={c.uid} className="hover:bg-stone-50/70">
                    <td className="py-3.5 px-4 font-semibold text-[#14281D]">{c.name}</td>
                    <td className="py-3.5 px-4 font-mono text-stone-600">{c.email}</td>
                    <td className="py-3.5 px-4 font-mono text-stone-600">{c.phone || '—'}</td>
                    <td className="py-3.5 px-4 text-stone-600">
                      {c.city ? `${c.city} (${c.pinCode})` : '—'}
                    </td>
                    <td className="py-3.5 px-4 font-mono uppercase font-semibold text-[#1B4332]">
                      {c.role}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {currentPath === '/admin/coupons' && <CouponsTab />}
      {currentPath === '/admin/delivery' && <DeliveryAreaTab />}
      {currentPath === '/admin/reviews' && <ReviewsTab />}

      {/* TAB 6: REFUNDS (/admin/refunds) */}
      {currentPath === '/admin/refunds' && (
        <div className="space-y-6">
          <div className="bg-white rounded-3xl border border-stone-200/90 p-6 space-y-4">
            <h2 className="font-display font-bold text-lg text-[#14281D]">
              Razorpay Refund Management (`POST /api/payments/:paymentId/refund`)
            </h2>
            <p className="text-xs text-stone-500">
              Select any captured payment below to initiate a full or partial Razorpay refund, or
              review processed refunds.
            </p>

            <div className="pt-2">
              <h3 className="font-display font-semibold text-sm text-[#14281D] mb-3">
                Captured Payments Eligible for Refund
              </h3>
              {payments.filter(
                (p) => p.status === 'CAPTURED' || p.status === 'PARTIALLY_REFUNDED'
              ).length === 0 ? (
                <p className="text-xs text-stone-500">
                  No captured payments currently awaiting refund. Complete a test checkout first!
                </p>
              ) : (
                <div className="divide-y divide-stone-100 border border-stone-200 rounded-2xl px-4">
                  {payments
                    .filter((p) => p.status === 'CAPTURED' || p.status === 'PARTIALLY_REFUNDED')
                    .map((pay) => {
                      const remaining = pay.amount - (pay.refundedAmount || 0);
                      return (
                        <div
                          key={pay.paymentId}
                          className="py-3 flex flex-wrap items-center justify-between gap-4 text-xs"
                        >
                          <div>
                            <p className="font-mono font-bold text-[#14281D]">
                              Order {pay.localOrderId} · Payment {pay.razorpayPaymentId}
                            </p>
                            <p className="text-stone-500 font-mono">
                              Captured: ₹{pay.amount} · Refundable Balance: ₹{remaining}
                            </p>
                          </div>
                          <button
                            type="button"
                            onClick={() => {
                              setRefundTargetPayment(pay);
                              setRefundAmountInput(String(remaining));
                            }}
                            className="px-4 py-2 rounded-xl bg-[#E76F51] hover:bg-[#d65f41] text-white font-semibold text-xs"
                          >
                            Initiate Full / Partial Refund
                          </button>
                        </div>
                      );
                    })}
                </div>
              )}
            </div>
          </div>

          <div className="bg-white rounded-3xl border border-stone-200/90 overflow-hidden">
            <div className="p-6 border-b border-stone-200">
              <h3 className="font-display font-bold text-base text-[#14281D]">
                Refund History
              </h3>
            </div>
            {refunds.length === 0 ? (
              <p className="p-8 text-center text-xs text-stone-500">No refunds issued yet.</p>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse text-xs">
                  <thead>
                    <tr className="bg-stone-50 border-b border-stone-200 text-stone-600 font-semibold">
                      <th className="py-3.5 px-4">Refund ID</th>
                      <th className="py-3.5 px-4">Razorpay Refund ID</th>
                      <th className="py-3.5 px-4">Local Order</th>
                      <th className="py-3.5 px-4">Amount</th>
                      <th className="py-3.5 px-4">Reason</th>
                      <th className="py-3.5 px-4">Status</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-stone-100">
                    {refunds.map((r) => (
                      <tr key={r.refundId}>
                        <td className="py-3.5 px-4 font-mono font-semibold text-[#14281D]">
                          {r.refundId}
                        </td>
                        <td className="py-3.5 px-4 font-mono text-stone-600">
                          {r.razorpayRefundId}
                        </td>
                        <td className="py-3.5 px-4 font-mono text-stone-700">{r.localOrderId}</td>
                        <td className="py-3.5 px-4 font-mono font-bold text-[#14281D] tabular-nums">
                          ₹{r.amount}
                        </td>
                        <td className="py-3.5 px-4 text-stone-600">{r.reason}</td>
                        <td
                          className={`py-3.5 px-4 font-mono font-semibold ${
                            r.status === 'FAILED'
                              ? 'text-red-700'
                              : r.status === 'PENDING'
                              ? 'text-amber-700'
                              : 'text-[#2D6A4F]'
                          }`}
                        >
                          {r.status}
                          {r.status === 'PENDING' && (
                            <button
                              type="button"
                              disabled={submittingAction}
                              onClick={() => handleSyncRefund(r.refundId)}
                              className="block text-[11px] underline font-sans disabled:opacity-50"
                            >
                              Check status
                            </button>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>
      )}

      {/* PRODUCT EDIT / CREATE MODAL */}
      {editingProduct && (
        <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-center justify-center p-4">
          <form
            onSubmit={handleSaveProduct}
            className="bg-white w-full max-w-lg rounded-3xl border border-stone-200 p-6 sm:p-8 space-y-4 max-h-[90vh] overflow-y-auto"
          >
            <h3 className="font-display text-xl font-bold text-[#14281D]">
              {isNewProduct ? 'Add New Fruit Product' : `Edit ${editingProduct.name}`}
            </h3>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-xs">
              <div className="sm:col-span-2">
                <label className="block font-semibold text-stone-700 mb-1">Product Name *</label>
                <input
                  type="text"
                  required
                  value={editingProduct.name || ''}
                  onChange={(e) =>
                    setEditingProduct({ ...editingProduct, name: e.target.value })
                  }
                  className="w-full px-3 py-2 border border-stone-300 rounded-xl"
                />
              </div>

              <div>
                <label className="block font-semibold text-stone-700 mb-1">Category *</label>
                <select
                  value={editingProduct.category || 'Seasonal Fruits'}
                  onChange={(e) =>
                    setEditingProduct({
                      ...editingProduct,
                      category: e.target.value as Exclude<FruitCategoryName, 'All Fruits'>,
                    })
                  }
                  className="w-full px-3 py-2 border border-stone-300 rounded-xl bg-white"
                >
                  {FRUIT_CATEGORIES.map((c) => (
                    <option key={c} value={c}>
                      {c}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block font-semibold text-stone-700 mb-1">Origin</label>
                <input
                  type="text"
                  value={editingProduct.origin || ''}
                  onChange={(e) =>
                    setEditingProduct({ ...editingProduct, origin: e.target.value })
                  }
                  className="w-full px-3 py-2 border border-stone-300 rounded-xl"
                />
              </div>

              <div>
                <label className="block font-semibold text-stone-700 mb-1">Price (₹ INR) *</label>
                <input
                  type="number"
                  required
                  min={1}
                  value={editingProduct.price ?? 100}
                  onChange={(e) =>
                    setEditingProduct({ ...editingProduct, price: Number(e.target.value) })
                  }
                  className="w-full px-3 py-2 border border-stone-300 rounded-xl font-mono"
                />
              </div>

              <div>
                <label className="block font-semibold text-stone-700 mb-1">Unit *</label>
                <input
                  type="text"
                  required
                  value={editingProduct.unit || 'kg'}
                  onChange={(e) =>
                    setEditingProduct({ ...editingProduct, unit: e.target.value })
                  }
                  placeholder="kg, dozen, 250g, piece"
                  className="w-full px-3 py-2 border border-stone-300 rounded-xl"
                />
              </div>

              <div>
                <label className="block font-semibold text-stone-700 mb-1">Stock Quantity *</label>
                <input
                  type="number"
                  required
                  min={0}
                  value={editingProduct.stock ?? 0}
                  onChange={(e) =>
                    setEditingProduct({ ...editingProduct, stock: Number(e.target.value) })
                  }
                  className="w-full px-3 py-2 border border-stone-300 rounded-xl font-mono"
                />
              </div>

              <div>
                <label className="block font-semibold text-stone-700 mb-1">Image URL</label>
                <input
                  type="text"
                  value={editingProduct.imageUrl || ''}
                  onChange={(e) =>
                    setEditingProduct({ ...editingProduct, imageUrl: e.target.value })
                  }
                  className="w-full px-3 py-2 border border-stone-300 rounded-xl font-mono"
                />
                <div className="mt-2 flex items-center gap-3">
                  {editingProduct.imageUrl && (
                    <ResilientFruitImage
                      src={editingProduct.imageUrl}
                      alt={editingProduct.name || 'Product photo'}
                      productId={editingProduct.id}
                      className="w-16 h-12 rounded-lg"
                    />
                  )}
                  <label className="px-3 py-2 rounded-xl border border-stone-300 font-semibold cursor-pointer hover:bg-stone-50 focus-within:border-[#1B4332]">
                    {uploadingImage ? 'Uploading...' : 'Upload photo'}
                    <input
                      type="file"
                      accept="image/jpeg,image/png,image/webp"
                      disabled={uploadingImage}
                      onChange={handleImageFile}
                      className="sr-only"
                    />
                  </label>
                </div>
              </div>

              <div className="sm:col-span-2">
                <label className="block font-semibold text-stone-700 mb-1">Description *</label>
                <textarea
                  rows={3}
                  required
                  value={editingProduct.description || ''}
                  onChange={(e) =>
                    setEditingProduct({ ...editingProduct, description: e.target.value })
                  }
                  className="w-full px-3 py-2 border border-stone-300 rounded-xl"
                />
              </div>

              <div className="sm:col-span-2 flex flex-wrap gap-4 pt-1">
                <label className="inline-flex items-center gap-2">
                  <input
                    type="checkbox"
                    checked={Boolean(editingProduct.featured)}
                    onChange={(e) =>
                      setEditingProduct({ ...editingProduct, featured: e.target.checked })
                    }
                  />
                  <span>Featured</span>
                </label>
                <label className="inline-flex items-center gap-2">
                  <input
                    type="checkbox"
                    checked={Boolean(editingProduct.bestSeller)}
                    onChange={(e) =>
                      setEditingProduct({ ...editingProduct, bestSeller: e.target.checked })
                    }
                  />
                  <span>Best Seller</span>
                </label>
                <label className="inline-flex items-center gap-2">
                  <input
                    type="checkbox"
                    checked={Boolean(editingProduct.seasonal)}
                    onChange={(e) =>
                      setEditingProduct({ ...editingProduct, seasonal: e.target.checked })
                    }
                  />
                  <span>Seasonal</span>
                </label>
                <label className="inline-flex items-center gap-2">
                  <input
                    type="checkbox"
                    checked={editingProduct.enabled !== false}
                    onChange={(e) =>
                      setEditingProduct({ ...editingProduct, enabled: e.target.checked })
                    }
                  />
                  <span>Enabled</span>
                </label>
              </div>
            </div>

            <div className="pt-4 border-t border-stone-200 flex justify-end gap-3">
              <button
                type="button"
                onClick={() => setEditingProduct(null)}
                className="px-4 py-2 rounded-xl border border-stone-300 text-xs font-semibold text-stone-700"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={submittingAction}
                className="px-5 py-2 rounded-xl bg-[#1B4332] text-white text-xs font-semibold"
              >
                {submittingAction ? 'Saving...' : 'Save Product'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* DELIVERY DETAILS MODAL */}
      {deliveryForm && (
        <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-center justify-center p-4">
          <form
            onSubmit={handleSaveDelivery}
            className="bg-white w-full max-w-xl rounded-3xl border border-stone-200 p-6 sm:p-8 space-y-4 max-h-[90vh] overflow-y-auto"
          >
            <div>
              <h3 className="font-display text-lg font-bold text-[#14281D]">Edit Delivery Details</h3>
              <p className="text-xs text-stone-500">
                Order <span className="font-mono font-bold">{deliveryForm.orderId}</span>. The customer
                sees the updated details on their order page.
              </p>
            </div>

            <div className="grid sm:grid-cols-2 gap-3 text-xs">
              {(
                [
                  ['fullName', 'Full name *', 'text', true, 'sm:col-span-2'],
                  ['phone', 'Mobile (10 digits) *', 'tel', true, ''],
                  ['email', 'Email *', 'email', true, ''],
                  ['address', 'Address *', 'text', true, 'sm:col-span-2'],
                  ['city', 'City *', 'text', true, ''],
                  ['state', 'State *', 'text', true, ''],
                  ['pinCode', 'PIN code (6 digits) *', 'text', true, ''],
                  ['instructions', 'Delivery instructions', 'text', false, 'sm:col-span-2'],
                ] as Array<[keyof Omit<DeliveryForm, 'orderId'>, string, string, boolean, string]>
              ).map(([field, label, type, required, span]) => (
                <div key={field} className={span}>
                  <label className="block font-semibold text-stone-700 mb-1">{label}</label>
                  <input
                    type={type}
                    required={required}
                    value={deliveryForm[field]}
                    onChange={(e) => setDeliveryForm({ ...deliveryForm, [field]: e.target.value })}
                    className="w-full px-3 py-2 border border-stone-300 rounded-xl"
                  />
                </div>
              ))}
            </div>

            <div className="pt-4 border-t border-stone-200 flex justify-end gap-3">
              <button
                type="button"
                onClick={() => setDeliveryForm(null)}
                className="px-4 py-2 rounded-xl border border-stone-300 text-xs font-semibold text-stone-700"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={submittingAction}
                className="px-5 py-2 rounded-xl bg-[#1B4332] text-white text-xs font-semibold"
              >
                {submittingAction ? 'Saving...' : 'Save Delivery Details'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* REFUND MODAL */}
      {refundTargetPayment && (
        <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-center justify-center p-4">
          <form
            onSubmit={handleInitiateRefund}
            className="bg-white w-full max-w-md rounded-3xl border border-stone-200 p-6 sm:p-8 space-y-4"
          >
            <div className="flex items-center gap-2 text-[#E76F51]">
              <AlertTriangle className="w-5 h-5" />
              <h3 className="font-display text-lg font-bold text-[#14281D]">
                Initiate Razorpay Refund
              </h3>
            </div>

            <p className="text-xs text-stone-600">
              Order <span className="font-mono font-bold">{refundTargetPayment.localOrderId}</span>{' '}
              · Payment{' '}
              <span className="font-mono">{refundTargetPayment.razorpayPaymentId}</span>
            </p>

            <div className="space-y-3 text-xs">
              <div>
                <label className="block font-semibold text-stone-700 mb-1">
                  Refund Amount in INR (Max ₹
                  {refundTargetPayment.amount - (refundTargetPayment.refundedAmount || 0)})
                </label>
                <input
                  type="number"
                  required
                  min={1}
                  max={refundTargetPayment.amount - (refundTargetPayment.refundedAmount || 0)}
                  value={refundAmountInput}
                  onChange={(e) => setRefundAmountInput(e.target.value)}
                  className="w-full px-3 py-2 border border-stone-300 rounded-xl font-mono"
                />
              </div>

              <div>
                <label className="block font-semibold text-stone-700 mb-1">Refund Reason *</label>
                <input
                  type="text"
                  required
                  value={refundReasonInput}
                  onChange={(e) => setRefundReasonInput(e.target.value)}
                  className="w-full px-3 py-2 border border-stone-300 rounded-xl"
                />
              </div>
            </div>

            <div className="pt-4 border-t border-stone-200 flex justify-end gap-3">
              <button
                type="button"
                onClick={() => setRefundTargetPayment(null)}
                className="px-4 py-2 rounded-xl border border-stone-300 text-xs font-semibold text-stone-700"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={submittingAction}
                className="px-5 py-2 rounded-xl bg-[#E76F51] hover:bg-[#d65f41] text-white text-xs font-semibold"
              >
                {submittingAction ? 'Processing Refund...' : 'Confirm Refund'}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
};
