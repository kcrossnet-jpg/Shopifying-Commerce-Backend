import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  Check,
  Copy,
  Download,
  ExternalLink,
  Eye,
  FileText,
  Globe,
  Plus,
  Printer,
  RefreshCw,
  Search,
  Sparkles,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import type { User } from 'firebase/auth';
import type {
  CustomerRecord,
  OrderRecord,
  OrderStatus,
  Product,
} from '../types/store';
import { formatINR } from '../utils/pricing';
import {
  buildFirestoreSetupUrl,
  buildStorefrontExtractorScript,
  formatOrderStatusLabel,
  generateOrdersCsv,
  getAllowedOrderTransitions,
  paiseToINR,
  parseWebsiteOrdersImport,
} from '../utils/shopBackend';
import {
  generateOrderInvoicePdf,
  getOrderInvoiceFilename,
} from '../utils/invoicePdf';
import { OrdersPipelinePanel } from './OrdersPipelinePanel';
import { PrintOrderReceiptModal } from './PrintOrderReceiptModal';

export interface CreateOrderInput {
  customerName: string;
  customerEmail?: string;
  phone: string;
  address: string;
  city?: string;
  state?: string;
  postalCode: string;
  paymentMethod: 'COD' | 'UPI' | 'ONLINE';
  sourceWebsite: string;
  items: Array<{
    productId?: string;
    title?: string;
    sku?: string;
    price?: number;
    quantity: number;
  }>;
}

interface OrdersViewProps {
  orders: OrderRecord[];
  products: Product[];
  customers: CustomerRecord[];
  connectedDomain: string;
  storeName?: string;
  syncStatus?: 'connected' | 'paused';
  syncWarning?: string | null;
  firestoreProjectId?: string;
  firestoreDatabaseReady?: boolean | null;
  firebaseUser?: User | null;
  focusOrderId?: string | null;
  onClearFocusOrder?: () => void;
  onDismissSyncWarning?: () => void;
  onUpdateOrderStatus: (orderId: string, status: OrderStatus) => Promise<void>;
  onCreateOrder: (payload: CreateOrderInput) => Promise<void>;
  onImportWebsiteOrders?: (
    orders: Array<Record<string, unknown>>
  ) => Promise<{ processed: number; created: number; updated: number }>;
  onSyncWebsite?: (scope: 'orders') => Promise<void>;
  onOpenConnectedWebsite?: () => void;
  onInspectCustomer?: (customerId: string | null, email: string | null) => void;
}

const STATUS_FILTERS: Array<'all' | OrderStatus> = [
  'all',
  'pending_payment',
  'paid',
  'shipped',
  'delivered',
  'cancelled',
];

function getStatusColorClass(status: OrderStatus): string {
  switch (status) {
    case 'pending_payment':
      return 'text-amber-700';
    case 'paid':
      return 'text-emerald-700';
    case 'shipped':
      return 'text-sky-700';
    case 'delivered':
      return 'text-zinc-800';
    case 'cancelled':
      return 'text-red-700';
  }
}

export const OrdersView: React.FC<OrdersViewProps> = ({
  orders,
  products,
  customers,
  connectedDomain,
  storeName = 'kcross india store',
  syncStatus = 'connected',
  syncWarning = null,
  firestoreProjectId,
  firestoreDatabaseReady = null,
  firebaseUser = null,
  focusOrderId,
  onClearFocusOrder,
  onDismissSyncWarning,
  onUpdateOrderStatus,
  onCreateOrder,
  onImportWebsiteOrders,
  onSyncWebsite,
  onOpenConnectedWebsite,
  onInspectCustomer,
}) => {
  const [statusFilter, setStatusFilter] = useState<'all' | OrderStatus>('all');
  const [search, setSearch] = useState('');
  const [apiOrders, setApiOrders] = useState<OrderRecord[]>(orders);
  const [fetchingApi, setFetchingApi] = useState(false);
  const [pipelineOpen, setPipelineOpen] = useState(false);
  const [selectedOrderId, setSelectedOrderId] = useState<string | null>(null);
  const [printOrder, setPrintOrder] = useState<OrderRecord | null>(null);
  const [updatingStatus, setUpdatingStatus] = useState(false);
  const [syncing, setSyncing] = useState(false);
  const [syncError, setSyncError] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  // Import Website Orders JSON modal
  const [importOpen, setImportOpen] = useState(false);
  const [importJsonText, setImportJsonText] = useState('');
  const [importingOrders, setImportingOrders] = useState(false);
  const [importError, setImportError] = useState<string | null>(null);
  const [copiedScript, setCopiedScript] = useState(false);

  const storefrontImportUrl =
    typeof window !== 'undefined'
      ? `${window.location.origin}/api/orders/import-website`
      : '/api/orders/import-website';
  const extractorScript = useMemo(
    () => buildStorefrontExtractorScript(storefrontImportUrl),
    [storefrontImportUrl]
  );

  // Create order modal state
  const [createOpen, setCreateOpen] = useState(false);
  const [selectedCustomerId, setSelectedCustomerId] = useState('');
  const [customerName, setCustomerName] = useState('');
  const [customerEmail, setCustomerEmail] = useState('');
  const [phone, setPhone] = useState('');
  const [address, setAddress] = useState('');
  const [city, setCity] = useState('');
  const [stateName, setStateName] = useState('');
  const [postalCode, setPostalCode] = useState('');
  const [paymentMethod, setPaymentMethod] = useState<'UPI' | 'COD' | 'ONLINE'>('UPI');
  const [lineItems, setLineItems] = useState<
    Array<{
      productId?: string;
      title?: string;
      sku?: string;
      price?: number;
      quantity: number;
    }>
  >([]);
  const [creating, setCreating] = useState(false);
  const [createError, setCreateError] = useState<string | null>(null);

  useEffect(() => {
    setApiOrders(orders);
  }, [orders]);

  const loadAdminOrders = async () => {
    setFetchingApi(true);
    setSyncError(null);
    try {
      const token =
        typeof window !== 'undefined' ? localStorage.getItem('adminToken') : null;
      const headers: Record<string, string> = {};
      if (token && token !== 'null' && token !== 'undefined') {
        headers.Authorization = `Bearer ${token}`;
      }
      const response = await fetch('/api/orders', { headers });
      if (!response.ok) {
        const errJson = (await response.json().catch(() => ({}))) as { error?: string };
        throw new Error(errJson.error || `Failed to load orders (HTTP ${response.status}).`);
      }
      const payload = (await response.json()) as { orders?: OrderRecord[] } | OrderRecord[];
      const nextOrders = Array.isArray(payload) ? payload : payload.orders || [];
      setApiOrders(nextOrders);
    } catch (err) {
      setSyncError(
        err instanceof Error ? err.message : 'Failed to load orders from API.'
      );
    } finally {
      setFetchingApi(false);
    }
  };

  useEffect(() => {
    loadAdminOrders();
  }, []);

  useEffect(() => {
    if (focusOrderId) {
      setSelectedOrderId(focusOrderId);
      onClearFocusOrder?.();
    }
  }, [focusOrderId, onClearFocusOrder]);

  const selectedOrder = useMemo(
    () => apiOrders.find((o) => o.id === selectedOrderId) || null,
    [apiOrders, selectedOrderId]
  );

  const metrics = useMemo(() => {
    const activeOrders = apiOrders.filter((o) => o.status !== 'cancelled');
    const grossRevenue = activeOrders.reduce((sum, o) => sum + o.totalAmount, 0);
    const awaitingDispatch = apiOrders.filter(
      (o) => o.status === 'paid' || o.status === 'pending_payment'
    ).length;
    const refundCount = apiOrders.filter((o) => o.refundRequired).length;
    return {
      totalOrders: apiOrders.length,
      grossRevenue,
      awaitingDispatch,
      refundCount,
    };
  }, [apiOrders]);

  const filteredOrders = useMemo(() => {
    const q = search.trim().toLowerCase();
    return apiOrders.filter((o) => {
      if (statusFilter !== 'all' && o.status !== statusFilter) return false;
      if (
        q &&
        !o.orderNumber.toLowerCase().includes(q) &&
        !o.customerName.toLowerCase().includes(q) &&
        !(o.customerEmail || '').toLowerCase().includes(q) &&
        !o.phone.includes(q)
      ) {
        return false;
      }
      return true;
    });
  }, [apiOrders, statusFilter, search]);

  const availableProducts = useMemo(
    () => products.filter((p) => p.stock > 0),
    [products]
  );

  const openCreateModal = () => {
    setCreateError(null);
    setSelectedCustomerId('');
    setCustomerName('');
    setCustomerEmail('');
    setPhone('');
    setAddress('');
    setCity('');
    setStateName('');
    setPostalCode('');
    setPaymentMethod('UPI');
    setLineItems(
      availableProducts.length > 0
        ? [{ productId: availableProducts[0].id, quantity: 1 }]
        : [{ title: '', sku: 'WEB-ITEM', price: 0, quantity: 1 }]
    );
    setCreateOpen(true);
  };

  const handlePickExistingCustomer = (custId: string) => {
    setSelectedCustomerId(custId);
    const found = customers.find((c) => c.id === custId);
    if (!found) return;
    setCustomerName(found.name);
    setCustomerEmail(found.email);
    setPhone(found.phone || '');
    setAddress(found.address || '');
    setCity(found.city || '');
    setStateName(found.state || '');
    setPostalCode(found.postalCode || '');
  };

  const orderDraftTotal = useMemo(() => {
    return lineItems.reduce((sum, line) => {
      if (line.productId) {
        const prod = products.find((p) => p.id === line.productId);
        return sum + (prod ? prod.price * line.quantity : 0);
      }
      return sum + (Number(line.price) || 0) * line.quantity;
    }, 0);
  }, [lineItems, products]);

  const handleCreateSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (lineItems.length === 0) {
      setCreateError('Add at least one product for the order.');
      return;
    }
    const invalidCustom = lineItems.some(
      (line) => !line.productId && (!line.title?.trim() || Number(line.price) < 0)
    );
    if (invalidCustom) {
      setCreateError('Enter a product title and valid INR price.');
      return;
    }
    setCreating(true);
    setCreateError(null);
    try {
      await onCreateOrder({
        customerName,
        customerEmail: customerEmail || undefined,
        phone,
        address,
        city: city || undefined,
        state: stateName || undefined,
        postalCode,
        paymentMethod,
        sourceWebsite: connectedDomain,
        items: lineItems,
      });
      setCreateOpen(false);
    } catch (err) {
      setCreateError(
        err instanceof Error ? err.message : 'Failed to create order.'
      );
    } finally {
      setCreating(false);
    }
  };

  const handleTransition = async (orderId: string, nextStatus: OrderStatus) => {
    setUpdatingStatus(true);
    setError(null);
    try {
      await onUpdateOrderStatus(orderId, nextStatus);
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'Could not update order status.'
      );
    } finally {
      setUpdatingStatus(false);
    }
  };

  const handleSyncOrders = async () => {
    if (!onSyncWebsite) return;
    setSyncing(true);
    setSyncError(null);
    try {
      await onSyncWebsite('orders');
    } catch (err) {
      setSyncError(
        err instanceof Error ? err.message : 'Could not sync website orders.'
      );
    } finally {
      setSyncing(false);
    }
  };

  const handleImportSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!onImportWebsiteOrders) return;
    const parsed = parseWebsiteOrdersImport(importJsonText);
    if (!parsed.valid) {
      setImportError(parsed.error);
      return;
    }
    setImportingOrders(true);
    setImportError(null);
    try {
      await onImportWebsiteOrders(parsed.orders);
      setImportJsonText('');
      setImportOpen(false);
    } catch (err) {
      setImportError(
        err instanceof Error ? err.message : 'Failed to import website orders.'
      );
    } finally {
      setImportingOrders(false);
    }
  };

  const handleCopySyncScript = async () => {
    try {
      await navigator.clipboard.writeText(extractorScript);
      setCopiedScript(true);
      setTimeout(() => setCopiedScript(false), 2000);
    } catch {
      // Clipboard blocked in restricted context
    }
  };

  const handleOrdersFileUpload = async (
    e: React.ChangeEvent<HTMLInputElement>
  ) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const text = await file.text();
      setImportJsonText(text);
      setImportError(null);
    } catch {
      setImportError('Could not read the selected JSON file.');
    } finally {
      e.target.value = '';
    }
  };

  const handleExportCsv = () => {
    const csv = generateOrdersCsv(filteredOrders);
    const blob = new Blob([`\uFEFF${csv}`], {
      type: 'text/csv;charset=utf-8;',
    });
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement('a');
    const stamp = new Date().toISOString().slice(0, 10);
    anchor.href = url;
    anchor.download = `kcross-orders-${stamp}.csv`;
    document.body.appendChild(anchor);
    anchor.click();
    document.body.removeChild(anchor);
    URL.revokeObjectURL(url);
  };

  const handleDownloadPdf = (order: OrderRecord) => {
    const pdfBytes = generateOrderInvoicePdf(order, { storeName });
    const blob = new Blob([pdfBytes.slice()], {
      type: 'application/pdf',
    });
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement('a');
    anchor.href = url;
    anchor.download = getOrderInvoiceFilename(order.orderNumber);
    document.body.appendChild(anchor);
    anchor.click();
    document.body.removeChild(anchor);
    URL.revokeObjectURL(url);
  };

  const printOrderReceipt = (order: OrderRecord) => {
    setPrintOrder(order);
  };

  return (
    <>
    <div className="space-y-6 print:hidden">
      {/* Connected Website Link Bar */}
      <div className="bg-white border border-stone-200 rounded-lg px-4 py-3 flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 text-xs min-w-0">
          <Globe className="w-4 h-4 text-red-600 shrink-0" />
          <span className="font-medium text-zinc-800">Linked Storefront:</span>
          <a
            href={connectedDomain}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-1 font-mono text-rose-900 hover:underline truncate"
          >
            <span className="truncate">{connectedDomain}</span>
            <ExternalLink className="w-3 h-3 shrink-0" />
          </a>
          <span className="text-stone-300 hidden sm:inline">·</span>
          <span
            className={`font-medium whitespace-nowrap ${
              syncStatus === 'connected' ? 'text-emerald-700' : 'text-amber-700'
            }`}
          >
            {syncStatus === 'connected'
              ? 'Receiving Orders & Customers'
              : 'Sync paused'}
          </span>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {onOpenConnectedWebsite && (
            <button
              type="button"
              onClick={onOpenConnectedWebsite}
              className="px-3 py-2 text-xs font-medium text-zinc-700 bg-white border border-stone-200 hover:bg-stone-50 rounded-lg transition-colors whitespace-nowrap"
            >
              Website Receiver
            </button>
          )}
          <button
            type="button"
            disabled={fetchingApi}
            onClick={loadAdminOrders}
            className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-zinc-700 bg-white border border-stone-200 hover:bg-stone-50 rounded-lg transition-colors disabled:opacity-50 whitespace-nowrap"
          >
            <RefreshCw
              className={`w-3.5 h-3.5 ${fetchingApi ? 'animate-spin' : ''}`}
            />
            <span>{fetchingApi ? 'Loading...' : 'Refresh Orders'}</span>
          </button>
          {onSyncWebsite && (
            <button
              type="button"
              disabled={syncing}
              onClick={handleSyncOrders}
              className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-zinc-700 bg-white border border-stone-200 hover:bg-stone-50 rounded-lg transition-colors disabled:opacity-50 whitespace-nowrap"
            >
              <RefreshCw
                className={`w-3.5 h-3.5 ${syncing ? 'animate-spin' : ''}`}
              />
              <span>{syncing ? 'Syncing...' : 'Sync Orders'}</span>
            </button>
          )}
          <button
            type="button"
            aria-expanded={pipelineOpen}
            onClick={() => setPipelineOpen((prev) => !prev)}
            className={`inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium border rounded-lg transition-colors whitespace-nowrap ${
              pipelineOpen
                ? 'text-rose-950 bg-rose-50 border-rose-200'
                : 'text-zinc-700 bg-white border-stone-200 hover:bg-stone-50'
            }`}
          >
            <Sparkles className="w-3.5 h-3.5 text-rose-900" />
            <span>Pipeline</span>
          </button>
          <button
            type="button"
            onClick={handleExportCsv}
            aria-label="Export CSV"
            className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-zinc-700 bg-white border border-stone-200 hover:bg-stone-50 rounded-lg transition-colors whitespace-nowrap"
          >
            <Download className="w-3.5 h-3.5" />
            <span>Export CSV</span>
          </button>
          {onImportWebsiteOrders && (
            <button
              type="button"
              onClick={() => {
                setImportError(null);
                setImportOpen(true);
              }}
              className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-zinc-700 bg-white border border-stone-200 hover:bg-stone-50 rounded-lg transition-colors whitespace-nowrap"
            >
              <Upload className="w-3.5 h-3.5" />
              <span>Import Website Orders</span>
            </button>
          )}
          <button
            type="button"
            onClick={openCreateModal}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-white bg-rose-900 hover:bg-rose-950 rounded-lg transition-colors whitespace-nowrap shrink-0"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>New Order</span>
          </button>
        </div>
      </div>

      {pipelineOpen && (
        <OrdersPipelinePanel orders={apiOrders} firebaseUser={firebaseUser} />
      )}

      {syncError && (
        <div
          role="alert"
          className="p-3 bg-red-50 border border-red-200 rounded-lg text-xs font-medium text-red-800"
        >
          {syncError}
        </div>
      )}

      {syncWarning && (
        <div
          role="status"
          className="p-3.5 bg-amber-50 border border-amber-200 rounded-lg flex flex-col lg:flex-row lg:items-center lg:justify-between gap-3 text-xs text-amber-900"
        >
          <div className="flex items-start gap-2">
            <AlertTriangle className="w-4 h-4 text-amber-700 shrink-0 mt-0.5" />
            <span>{syncWarning}</span>
          </div>
          <div className="flex flex-wrap items-center gap-2 shrink-0 self-start lg:self-auto">
            {firestoreDatabaseReady === false && firestoreProjectId && (
              <a
                href={buildFirestoreSetupUrl(firestoreProjectId)}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-amber-950 bg-white border border-amber-300 hover:bg-amber-100/60 rounded-md whitespace-nowrap"
              >
                <span>Create Firestore DB</span>
                <ExternalLink className="w-3 h-3" />
              </a>
            )}
            {onImportWebsiteOrders && (
              <button
                type="button"
                onClick={() => {
                  setImportError(null);
                  setImportOpen(true);
                }}
                className="px-3 py-1.5 text-xs font-medium text-white bg-rose-900 hover:bg-rose-950 rounded-md whitespace-nowrap"
              >
                Import / Sync Script
              </button>
            )}
            {onDismissSyncWarning && (
              <button
                type="button"
                onClick={onDismissSyncWarning}
                aria-label="Dismiss sync warning"
                className="p-1.5 text-amber-800 hover:text-amber-950 hover:bg-amber-100/80 rounded-md"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            )}
          </div>
        </div>
      )}

      {/* KPI Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-white border border-stone-200 rounded-lg p-4">
          <div className="text-xs font-medium text-stone-500">Total Orders</div>
          <div className="mt-1.5 text-2xl font-semibold text-zinc-900 tabular-nums">
            {metrics.totalOrders}
          </div>
          <div className="mt-1 text-xs text-stone-500">Linked website & storefront</div>
        </div>
        <div className="bg-white border border-stone-200 rounded-lg p-4">
          <div className="text-xs font-medium text-stone-500">Active Revenue</div>
          <div className="mt-1.5 text-2xl font-semibold text-zinc-900 tabular-nums">
            {formatINR(metrics.grossRevenue)}
          </div>
          <div className="mt-1 text-xs text-stone-500">Excluding cancelled</div>
        </div>
        <div className="bg-white border border-stone-200 rounded-lg p-4">
          <div className="text-xs font-medium text-stone-500">Awaiting Dispatch</div>
          <div className="mt-1.5 text-2xl font-semibold text-zinc-900 tabular-nums">
            {metrics.awaitingDispatch}
          </div>
          <div className="mt-1 text-xs text-stone-500">Pending payment or paid</div>
        </div>
        <div className="bg-white border border-stone-200 rounded-lg p-4">
          <div className="text-xs font-medium text-stone-500">Refund Reviews</div>
          <div
            className={`mt-1.5 text-2xl font-semibold tabular-nums ${
              metrics.refundCount > 0 ? 'text-amber-700' : 'text-zinc-900'
            }`}
          >
            {metrics.refundCount}
          </div>
          <div className="mt-1 text-xs text-stone-500">Paid orders cancelled</div>
        </div>
      </div>

      {/* Orders Table */}
      <div className="bg-white border border-stone-200 rounded-lg">
        <div className="p-4 border-b border-stone-200 flex flex-col lg:flex-row lg:items-center lg:justify-between gap-3">
          <div className="flex flex-wrap items-center gap-1 p-1 bg-stone-100 rounded-lg">
            {STATUS_FILTERS.map((st) => (
              <button
                key={st}
                type="button"
                onClick={() => setStatusFilter(st)}
                className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                  statusFilter === st
                    ? 'bg-white text-zinc-900 shadow-sm'
                    : 'text-stone-600 hover:text-zinc-900'
                }`}
              >
                {st === 'all' ? 'All' : formatOrderStatusLabel(st)}
              </button>
            ))}
          </div>

          <div className="relative sm:w-64">
            <Search className="w-4 h-4 text-stone-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <label htmlFor="orders-search" className="sr-only">
              Search orders by order number or customer
            </label>
            <input
              id="orders-search"
              type="search"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search order #, customer, phone..."
              className="w-full h-9 pl-9 pr-3 text-sm bg-stone-50 border border-stone-200 rounded-lg placeholder:text-stone-400 focus:bg-white focus:outline-none focus:ring-2 focus:ring-rose-900/20"
            />
          </div>
        </div>

        {filteredOrders.length === 0 ? (
          <div className="py-14 px-6 text-center text-sm text-stone-500">
            {orders.length === 0
              ? 'No orders yet. Every order placed on your connected website or created here will appear automatically.'
              : 'No orders match the selected filter.'}
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-stone-200 bg-stone-50/70 text-[11px] font-semibold uppercase tracking-wider text-stone-500">
                  <th className="py-3 pl-4 pr-3">Order #</th>
                  <th className="py-3 px-3">Customer</th>
                  <th className="py-3 px-3 text-right">Items</th>
                  <th className="py-3 px-3">Payment</th>
                  <th className="py-3 px-3">Status</th>
                  <th className="py-3 px-3 text-right">Total (₹)</th>
                  <th className="py-3 px-3 text-right">Placed</th>
                  <th className="py-3 pl-3 pr-4 text-right">Manage</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-stone-100 text-sm">
                {filteredOrders.map((order) => {
                  const unitCount = order.items.reduce(
                    (sum, item) => sum + item.quantity,
                    0
                  );
                  return (
                    <tr
                      key={order.id}
                      className="hover:bg-stone-50/80 transition-colors"
                    >
                      <td className="py-3 pl-4 pr-3 font-mono text-xs font-semibold tabular-nums text-zinc-900 whitespace-nowrap">
                        <button
                          type="button"
                          onClick={() => {
                            setSelectedOrderId(order.id);
                            setError(null);
                          }}
                          className="hover:text-rose-900 transition-colors"
                        >
                          {order.orderNumber}
                        </button>
                      </td>
                      <td className="py-3 px-3 min-w-[180px]">
                        {onInspectCustomer ? (
                          <button
                            type="button"
                            onClick={() =>
                              onInspectCustomer(
                                order.customerId,
                                order.customerEmail
                              )
                            }
                            className="font-medium text-zinc-900 hover:text-rose-900 text-left transition-colors"
                          >
                            {order.customerName}
                          </button>
                        ) : (
                          <div className="font-medium text-zinc-900">
                            {order.customerName}
                          </div>
                        )}
                        <div className="text-xs text-stone-500 font-mono tabular-nums">
                          {order.phone}
                        </div>
                      </td>
                      <td className="py-3 px-3 text-right font-mono text-xs tabular-nums text-zinc-700 whitespace-nowrap">
                        {unitCount} {unitCount === 1 ? 'unit' : 'units'}
                      </td>
                      <td className="py-3 px-3 font-mono text-xs text-stone-700 whitespace-nowrap">
                        {order.paymentMethod}
                      </td>
                      <td className="py-3 px-3 whitespace-nowrap">
                        <span
                          className={`text-xs font-medium ${getStatusColorClass(
                            order.status
                          )}`}
                        >
                          {formatOrderStatusLabel(order.status)}
                        </span>
                        {order.refundRequired && (
                          <span className="ml-1.5 text-[11px] font-medium text-amber-700">
                            · Refund due
                          </span>
                        )}
                      </td>
                      <td className="py-3 px-3 text-right font-mono tabular-nums font-medium text-zinc-900 whitespace-nowrap">
                        {formatINR(order.totalAmount)}
                      </td>
                      <td className="py-3 px-3 text-right font-mono text-xs tabular-nums text-stone-500 whitespace-nowrap">
                        {new Date(order.createdAt).toLocaleDateString('en-IN', {
                          day: '2-digit',
                          month: 'short',
                          year: 'numeric',
                        })}
                      </td>
                      <td className="py-3 pl-3 pr-4 text-right whitespace-nowrap">
                        <div className="inline-flex items-center justify-end gap-1.5">
                          <button
                            type="button"
                            onClick={() => printOrderReceipt(order)}
                            aria-label={`Print order ${order.orderNumber}`}
                            className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-zinc-700 bg-white border border-stone-200 hover:bg-stone-50 rounded-md transition-colors whitespace-nowrap"
                          >
                            <Printer className="w-3.5 h-3.5 text-zinc-700" />
                            <span>Print</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => handleDownloadPdf(order)}
                            aria-label={`Download PDF invoice for ${order.orderNumber}`}
                            className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-zinc-700 bg-white border border-stone-200 hover:bg-stone-50 rounded-md transition-colors whitespace-nowrap"
                          >
                            <FileText className="w-3.5 h-3.5 text-rose-900" />
                            <span>PDF</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              setSelectedOrderId(order.id);
                              setError(null);
                            }}
                            aria-label={`Inspect order ${order.orderNumber}`}
                            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-zinc-700 bg-white border border-stone-200 hover:bg-stone-50 rounded-md transition-colors whitespace-nowrap"
                          >
                            <Eye className="w-3.5 h-3.5" />
                            <span>Manage</span>
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Create Order Modal */}
      {createOpen && (
        <div
          className="fixed inset-0 z-50 bg-zinc-950/45 flex items-center justify-center p-4 overflow-y-auto"
          role="dialog"
          aria-modal="true"
          aria-labelledby="create-order-title"
        >
          <div className="bg-[#FAF9F7] border border-stone-200 rounded-xl w-full max-w-2xl max-h-[92vh] flex flex-col overflow-hidden shadow-xl">
            <div className="px-6 py-4 bg-white border-b border-stone-200 flex items-center justify-between gap-4">
              <div>
                <h2
                  id="create-order-title"
                  className="text-base font-semibold text-zinc-900"
                >
                  Record Website Order
                </h2>
                <p className="text-xs text-stone-500 font-mono truncate">
                  Linked to {connectedDomain}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setCreateOpen(false)}
                aria-label="Close new order modal"
                className="p-2 text-stone-500 hover:text-zinc-900 hover:bg-stone-100 rounded-lg"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form
              onSubmit={handleCreateSubmit}
              className="flex-1 overflow-y-auto p-6 space-y-5"
            >
              {createError && (
                <div
                  role="alert"
                  className="p-3 bg-red-50 border border-red-200 rounded-lg text-xs font-medium text-red-800"
                >
                  {createError}
                </div>
              )}

              <div className="bg-white border border-stone-200 rounded-lg p-4 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <label
                    htmlFor="order-existing-customer"
                    className="text-xs font-semibold text-zinc-900"
                  >
                    Customer Details
                  </label>
                  <select
                    id="order-existing-customer"
                    value={selectedCustomerId}
                    onChange={(e) => handlePickExistingCustomer(e.target.value)}
                    className="h-8 px-2.5 text-xs bg-stone-50 border border-stone-200 rounded-md"
                  >
                    <option value="">New or select saved customer...</option>
                    {customers.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.name} ({c.email})
                      </option>
                    ))}
                  </select>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  <input
                    type="text"
                    required
                    placeholder="Customer Name"
                    aria-label="Order customer name"
                    value={customerName}
                    onChange={(e) => setCustomerName(e.target.value)}
                    className="h-9 px-3 text-sm border border-stone-200 rounded-lg"
                  />
                  <input
                    type="email"
                    placeholder="Email (optional)"
                    aria-label="Order customer email"
                    value={customerEmail}
                    onChange={(e) => setCustomerEmail(e.target.value)}
                    className="h-9 px-3 text-sm border border-stone-200 rounded-lg"
                  />
                  <input
                    type="tel"
                    required
                    placeholder="Phone (+91)"
                    aria-label="Order customer phone"
                    value={phone}
                    onChange={(e) => setPhone(e.target.value)}
                    className="h-9 px-3 text-sm font-mono border border-stone-200 rounded-lg"
                  />
                </div>

                <input
                  type="text"
                  required
                  placeholder="Delivery Street Address"
                  aria-label="Order delivery address"
                  value={address}
                  onChange={(e) => setAddress(e.target.value)}
                  className="w-full h-9 px-3 text-sm border border-stone-200 rounded-lg"
                />

                <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                  <input
                    type="text"
                    placeholder="City"
                    aria-label="Delivery city"
                    value={city}
                    onChange={(e) => setCity(e.target.value)}
                    className="h-9 px-3 text-sm border border-stone-200 rounded-lg"
                  />
                  <input
                    type="text"
                    placeholder="State"
                    aria-label="Delivery state"
                    value={stateName}
                    onChange={(e) => setStateName(e.target.value)}
                    className="h-9 px-3 text-sm border border-stone-200 rounded-lg"
                  />
                  <input
                    type="text"
                    required
                    placeholder="PIN Code"
                    aria-label="Delivery PIN code"
                    value={postalCode}
                    onChange={(e) => setPostalCode(e.target.value)}
                    className="h-9 px-3 text-sm font-mono border border-stone-200 rounded-lg"
                  />
                  <select
                    aria-label="Order payment method"
                    value={paymentMethod}
                    onChange={(e) =>
                      setPaymentMethod(
                        e.target.value as 'UPI' | 'COD' | 'ONLINE'
                      )
                    }
                    className="h-9 px-2.5 text-xs font-medium bg-white border border-stone-200 rounded-lg"
                  >
                    <option value="UPI">UPI</option>
                    <option value="COD">COD</option>
                    <option value="ONLINE">ONLINE</option>
                  </select>
                </div>
              </div>

              <div className="bg-white border border-stone-200 rounded-lg p-4 space-y-3">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-semibold text-zinc-900">
                    Order Items
                  </span>
                  <button
                    type="button"
                    onClick={() =>
                      setLineItems((prev) => [
                        ...prev,
                        availableProducts.length > 0
                          ? { productId: availableProducts[0].id, quantity: 1 }
                          : { title: '', sku: 'WEB-ITEM', price: 0, quantity: 1 },
                      ])
                    }
                    className="text-xs font-medium text-rose-900 hover:underline"
                  >
                    + Add Line Item
                  </button>
                </div>

                {lineItems.map((line, idx) => (
                  <div key={idx} className="flex flex-wrap sm:flex-nowrap items-center gap-2">
                    {line.productId ? (
                      <select
                        aria-label={`Product for line ${idx + 1}`}
                        value={line.productId}
                        onChange={(e) =>
                          setLineItems((prev) =>
                            prev.map((row, rIdx) =>
                              rIdx === idx
                                ? { ...row, productId: e.target.value }
                                : row
                            )
                          )
                        }
                        className="flex-1 h-9 px-2.5 text-xs bg-white border border-stone-200 rounded-lg"
                      >
                        {availableProducts.map((p) => (
                          <option key={p.id} value={p.id}>
                            {p.title} ({formatINR(p.price)} · {p.stock} left)
                          </option>
                        ))}
                      </select>
                    ) : (
                      <>
                        <input
                          type="text"
                          required
                          placeholder="Website product name"
                          aria-label={`Website product name for line ${idx + 1}`}
                          value={line.title || ''}
                          onChange={(e) =>
                            setLineItems((prev) =>
                              prev.map((row, rIdx) =>
                                rIdx === idx
                                  ? { ...row, title: e.target.value }
                                  : row
                              )
                            )
                          }
                          className="flex-1 min-w-[180px] h-9 px-2.5 text-xs bg-white border border-stone-200 rounded-lg"
                        />
                        <input
                          type="number"
                          min={0}
                          step="1"
                          required
                          placeholder="Price (₹)"
                          aria-label={`Price in INR for line ${idx + 1}`}
                          value={line.price ?? ''}
                          onChange={(e) =>
                            setLineItems((prev) =>
                              prev.map((row, rIdx) =>
                                rIdx === idx
                                  ? { ...row, price: Math.max(0, Number(e.target.value) || 0) }
                                  : row
                              )
                            )
                          }
                          className="w-24 h-9 px-2 text-right text-xs font-mono tabular-nums border border-stone-200 rounded-lg"
                        />
                      </>
                    )}
                    <input
                      type="number"
                      min={1}
                      aria-label={`Quantity for line ${idx + 1}`}
                      value={line.quantity}
                      onChange={(e) =>
                        setLineItems((prev) =>
                          prev.map((row, rIdx) =>
                            rIdx === idx
                              ? {
                                  ...row,
                                  quantity: Math.max(
                                    1,
                                    Number(e.target.value) || 1
                                  ),
                                }
                              : row
                          )
                        )
                      }
                      className="w-20 h-9 px-2 text-right text-xs font-mono tabular-nums border border-stone-200 rounded-lg"
                    />
                    {lineItems.length > 1 && (
                      <button
                        type="button"
                        aria-label={`Remove line ${idx + 1}`}
                        onClick={() =>
                          setLineItems((prev) =>
                            prev.filter((_, rIdx) => rIdx !== idx)
                          )
                        }
                        className="p-1.5 text-stone-400 hover:text-red-700"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    )}
                  </div>
                ))}

                <div className="pt-2 border-t border-stone-100 flex items-center justify-between text-xs font-semibold">
                  <span>Order Total</span>
                  <span className="font-mono tabular-nums text-sm text-zinc-900">
                    {formatINR(orderDraftTotal)}
                  </span>
                </div>
              </div>

              <div className="flex items-center justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setCreateOpen(false)}
                  className="px-4 py-2 text-xs font-medium text-zinc-700 bg-white border border-stone-200 hover:bg-stone-50 rounded-lg"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={creating}
                  className="px-4 py-2 text-xs font-medium text-white bg-rose-900 hover:bg-rose-950 rounded-lg disabled:opacity-50"
                >
                  {creating ? 'Creating...' : 'Create Order'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Order Detail & Lifecycle Modal */}
      {selectedOrder && (
        <div
          className="fixed inset-0 z-50 bg-zinc-950/45 flex items-center justify-center p-4 overflow-y-auto"
          role="dialog"
          aria-modal="true"
          aria-labelledby="order-modal-title"
        >
          <div className="bg-[#FAF9F7] border border-stone-200 rounded-xl w-full max-w-2xl max-h-[90vh] flex flex-col overflow-hidden shadow-xl">
            <div className="px-6 py-4 bg-white border-b border-stone-200 flex items-center justify-between gap-4">
              <div>
                <h2
                  id="order-modal-title"
                  className="text-base font-semibold text-zinc-900 font-mono tabular-nums"
                >
                  {selectedOrder.orderNumber}
                </h2>
                <p className="text-xs text-stone-500 tabular-nums">
                  {formatOrderStatusLabel(selectedOrder.status)} ·{' '}
                  {selectedOrder.paymentMethod} ·{' '}
                  {new Date(selectedOrder.createdAt).toLocaleString('en-IN', {
                    dateStyle: 'medium',
                    timeStyle: 'short',
                  })}
                </p>
              </div>
              <div className="flex items-center gap-2 shrink-0">
                <button
                  type="button"
                  onClick={() => printOrderReceipt(selectedOrder)}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-zinc-700 bg-white border border-stone-200 hover:bg-stone-50 rounded-lg transition-colors whitespace-nowrap"
                >
                  <Printer className="w-3.5 h-3.5" />
                  <span>Print Order</span>
                </button>
                <button
                  type="button"
                  onClick={() => handleDownloadPdf(selectedOrder)}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-white bg-rose-900 hover:bg-rose-950 rounded-lg transition-colors whitespace-nowrap"
                >
                  <FileText className="w-3.5 h-3.5" />
                  <span>Download PDF</span>
                </button>
                <button
                  type="button"
                  onClick={() => setSelectedOrderId(null)}
                  aria-label="Close order detail modal"
                  className="p-2 text-stone-500 hover:text-zinc-900 hover:bg-stone-100 rounded-lg"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            </div>

            <div className="flex-1 overflow-y-auto p-6 space-y-5">
              {error && (
                <div
                  role="alert"
                  className="p-3 bg-red-50 border border-red-200 rounded-lg text-xs font-medium text-red-800"
                >
                  {error}
                </div>
              )}

              {selectedOrder.refundRequired && (
                <div className="p-3.5 bg-amber-50 border border-amber-300 rounded-lg flex items-start gap-2.5 text-xs text-amber-900">
                  <AlertTriangle className="w-4 h-4 text-amber-700 shrink-0 mt-0.5" />
                  <div>
                    <div className="font-semibold">Refund Required</div>
                    <p className="mt-0.5 text-amber-800">
                      This order was cancelled after payment capture. Stock has been restored; initiate a manual refund of{' '}
                      <span className="font-mono font-semibold">
                        {formatINR(selectedOrder.totalAmount)}
                      </span>
                      .
                    </p>
                  </div>
                </div>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div className="bg-white border border-stone-200 rounded-lg p-4 space-y-1 text-xs">
                  <div className="flex items-center justify-between">
                    <span className="font-semibold text-zinc-900">
                      Customer & Contact
                    </span>
                    {onInspectCustomer && (
                      <button
                        type="button"
                        onClick={() => {
                          setSelectedOrderId(null);
                          onInspectCustomer(
                            selectedOrder.customerId,
                            selectedOrder.customerEmail
                          );
                        }}
                        className="text-[11px] font-medium text-rose-900 hover:underline"
                      >
                        View Profile
                      </button>
                    )}
                  </div>
                  <div className="text-zinc-800">{selectedOrder.customerName}</div>
                  {selectedOrder.customerEmail && (
                    <div className="text-stone-600">{selectedOrder.customerEmail}</div>
                  )}
                  <div className="font-mono tabular-nums text-stone-600">
                    {selectedOrder.phone}
                  </div>
                </div>
                <div className="bg-white border border-stone-200 rounded-lg p-4 space-y-1 text-xs">
                  <div className="font-semibold text-zinc-900">Delivery & Source</div>
                  <div className="text-zinc-800">{selectedOrder.address}</div>
                  {(selectedOrder.city || selectedOrder.state) && (
                    <div className="text-stone-600">
                      {[selectedOrder.city, selectedOrder.state]
                        .filter(Boolean)
                        .join(', ')}
                    </div>
                  )}
                  <div className="font-mono tabular-nums text-stone-600">
                    PIN {selectedOrder.postalCode}
                  </div>
                  <div className="pt-1 text-[11px] font-mono text-stone-500 truncate">
                    {selectedOrder.sourceWebsite || connectedDomain}
                  </div>
                </div>
              </div>

              {/* Line Items */}
              <div className="bg-white border border-stone-200 rounded-lg overflow-hidden">
                <div className="px-4 py-3 border-b border-stone-200 text-xs font-semibold text-zinc-900">
                  Order Items
                </div>
                <table className="w-full text-left border-collapse text-xs">
                  <thead>
                    <tr className="border-b border-stone-100 bg-stone-50/70 text-[11px] uppercase tracking-wider text-stone-500">
                      <th className="py-2 pl-4 pr-3">Product</th>
                      <th className="py-2 px-3 text-right">Qty</th>
                      <th className="py-2 px-3 text-right">Unit (₹)</th>
                      <th className="py-2 pl-3 pr-4 text-right">Line Total</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-stone-100">
                    {selectedOrder.items.map((item, idx) => (
                      <tr key={`${item.productId}-${idx}`}>
                        <td className="py-2.5 pl-4 pr-3">
                          <div className="font-medium text-zinc-900">{item.title}</div>
                          <div className="font-mono text-[11px] text-stone-500">
                            {item.sku}
                          </div>
                        </td>
                        <td className="py-2.5 px-3 text-right font-mono tabular-nums">
                          {item.quantity}
                        </td>
                        <td className="py-2.5 px-3 text-right font-mono tabular-nums">
                          {formatINR(
                            item.unitPricePaise
                              ? paiseToINR(item.unitPricePaise)
                              : item.price
                          )}
                        </td>
                        <td className="py-2.5 pl-3 pr-4 text-right font-mono tabular-nums font-medium text-zinc-900">
                          {formatINR(
                            item.lineTotalPaise
                              ? paiseToINR(item.lineTotalPaise)
                              : item.price * item.quantity
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
                <div className="px-4 py-3 border-t border-stone-200 bg-stone-50/50 flex items-center justify-between text-xs font-semibold">
                  <span>Order Total</span>
                  <span className="font-mono tabular-nums text-sm text-zinc-900">
                    {formatINR(selectedOrder.totalAmount)}
                  </span>
                </div>
              </div>

              {/* Payment Records */}
              <div className="bg-white border border-stone-200 rounded-lg p-4 space-y-2.5">
                <div className="flex items-center justify-between text-xs">
                  <span className="font-semibold text-zinc-900">
                    Payment Verification Ledger
                  </span>
                </div>
                {selectedOrder.payments.length === 0 ? (
                  <p className="text-xs text-stone-500">
                    {selectedOrder.paymentMethod === 'COD'
                      ? 'Cash on Delivery — payment collected upon delivery.'
                      : 'Awaiting gateway capture or webhook confirmation.'}
                  </p>
                ) : (
                  <div className="divide-y divide-stone-100 text-xs">
                    {selectedOrder.payments.map((pay) => (
                      <div
                        key={pay.id}
                        className="py-2 flex items-center justify-between gap-4"
                      >
                        <div>
                          <span className="font-medium uppercase text-zinc-800">
                            {pay.provider}
                          </span>{' '}
                          <span className="font-mono text-stone-500">
                            {pay.providerPaymentId}
                          </span>
                        </div>
                        <div className="font-mono tabular-nums">
                          <span className="text-emerald-700 font-medium mr-2">
                            {pay.status}
                          </span>
                          <span className="text-zinc-900 font-semibold">
                            {formatINR(paiseToINR(pay.amountPaise))}
                          </span>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              {/* Status Transitions */}
              <div className="bg-white border border-stone-200 rounded-lg p-4 space-y-3">
                <div className="text-xs font-semibold text-zinc-900">
                  Order Lifecycle Actions
                </div>
                {getAllowedOrderTransitions(selectedOrder.status).length === 0 ? (
                  <p className="text-xs text-stone-500">
                    Order is in terminal state ({formatOrderStatusLabel(selectedOrder.status)}). No further status transitions allowed.
                  </p>
                ) : (
                  <div className="flex flex-wrap items-center gap-2.5">
                    {getAllowedOrderTransitions(selectedOrder.status).map(
                      (nextStatus) => (
                        <button
                          key={nextStatus}
                          type="button"
                          disabled={updatingStatus}
                          onClick={() =>
                            handleTransition(selectedOrder.id, nextStatus)
                          }
                          className={`px-3.5 py-2 text-xs font-medium rounded-lg transition-colors disabled:opacity-50 whitespace-nowrap ${
                            nextStatus === 'cancelled'
                              ? 'text-red-700 bg-white border border-red-200 hover:bg-red-50'
                              : 'text-white bg-zinc-900 hover:bg-rose-900'
                          }`}
                        >
                          {nextStatus === 'cancelled'
                            ? 'Cancel Order & Restore Stock'
                            : `Mark as ${formatOrderStatusLabel(nextStatus)}`}
                        </button>
                      )
                    )}
                  </div>
                )}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Import Website Orders Modal */}
      {importOpen && (
        <div
          className="fixed inset-0 z-50 bg-zinc-950/45 flex items-center justify-center p-4 overflow-y-auto"
          role="dialog"
          aria-modal="true"
          aria-labelledby="import-orders-title"
        >
          <div className="bg-white border border-stone-200 rounded-xl w-full max-w-2xl max-h-[92vh] flex flex-col shadow-xl overflow-hidden">
            <div className="px-5 py-4 border-b border-stone-200 flex items-center justify-between gap-4">
              <div>
                <h2
                  id="import-orders-title"
                  className="text-base font-semibold text-zinc-900"
                >
                  Import Orders from Website
                </h2>
                <p className="text-xs text-stone-500">
                  Pull placed <code className="font-mono">bf_orders::...</code> orders from {connectedDomain} via 1-Click Sync Script or JSON import
                </p>
              </div>
              <button
                type="button"
                onClick={() => setImportOpen(false)}
                aria-label="Close import orders modal"
                className="p-1.5 text-stone-500 hover:text-zinc-900 rounded-lg"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="flex-1 overflow-y-auto p-5 space-y-5">
              {/* Option A: 1-Click Storefront Browser Sync Script */}
              <div className="bg-stone-50 border border-stone-200 rounded-lg p-4 space-y-2.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <div className="text-xs font-semibold text-zinc-900">
                      Option A · 1-Click Storefront Browser Sync Script
                    </div>
                    <p className="text-[11px] text-stone-600 mt-0.5">
                      Open{' '}
                      <span className="font-mono">{connectedDomain.replace(/^https?:\/\//, '')}</span>, press{' '}
                      <kbd className="px-1 py-0.5 bg-white border border-stone-200 rounded text-[10px]">F12</kbd> → Console, paste this script and press Enter to sync all placed local orders directly here.
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={handleCopySyncScript}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-zinc-800 bg-white border border-stone-200 hover:bg-stone-100 rounded-md whitespace-nowrap shrink-0"
                  >
                    {copiedScript ? (
                      <>
                        <Check className="w-3.5 h-3.5 text-emerald-700" />
                        <span>Copied Script</span>
                      </>
                    ) : (
                      <>
                        <Copy className="w-3.5 h-3.5" />
                        <span>Copy Sync Script</span>
                      </>
                    )}
                  </button>
                </div>
                <pre className="p-2.5 bg-white border border-stone-200 rounded-md text-[11px] font-mono text-zinc-700 overflow-x-auto max-h-24 whitespace-pre-wrap break-all">
                  {extractorScript}
                </pre>
              </div>

              {/* Option B: JSON File or Paste */}
              <form onSubmit={handleImportSubmit} className="space-y-3">
                {importError && (
                  <div
                    role="alert"
                    className="p-3 bg-red-50 border border-red-200 rounded-lg text-xs font-medium text-red-800"
                  >
                    {importError}
                  </div>
                )}

                <div className="flex flex-wrap items-center justify-between gap-2">
                  <label
                    htmlFor="website-orders-json"
                    className="text-xs font-semibold text-zinc-900"
                  >
                    Option B · Upload JSON File or Paste Order(s) JSON
                  </label>
                  <label
                    htmlFor="website-orders-file"
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-zinc-700 bg-white border border-stone-200 hover:bg-stone-50 rounded-md cursor-pointer"
                  >
                    <Upload className="w-3.5 h-3.5" />
                    <span>Load .json File</span>
                    <input
                      id="website-orders-file"
                      type="file"
                      accept=".json,application/json"
                      onChange={handleOrdersFileUpload}
                      className="sr-only"
                    />
                  </label>
                </div>

                <textarea
                  id="website-orders-json"
                  rows={7}
                  required
                  value={importJsonText}
                  onChange={(e) => setImportJsonText(e.target.value)}
                  placeholder='[{"orderNumber":"BF-123456","customerName":"Aarav Sharma","email":"aarav@example.in","total":1899,"paymentMethod":"UPI","itemsSummary":"Kumkumadi Serum × 1"}]'
                  className="w-full p-3 text-xs font-mono bg-stone-50 border border-stone-200 rounded-lg focus:bg-white focus:outline-none focus:ring-2 focus:ring-rose-900/20"
                />

                <div className="flex items-center justify-end gap-2 pt-1">
                  <button
                    type="button"
                    onClick={() => setImportOpen(false)}
                    className="px-4 py-2 text-xs font-medium text-zinc-700 bg-white border border-stone-200 hover:bg-stone-50 rounded-lg"
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    disabled={importingOrders}
                    className="px-4 py-2 text-xs font-medium text-white bg-rose-900 hover:bg-rose-950 rounded-lg disabled:opacity-50"
                  >
                    {importingOrders ? 'Importing...' : 'Import Orders & Customers'}
                  </button>
                </div>
              </form>
            </div>
          </div>
        </div>
      )}
    </div>

    <PrintOrderReceiptModal
      order={printOrder}
      storeName={storeName}
      onClose={() => setPrintOrder(null)}
      onDownloadPdf={handleDownloadPdf}
    />
    </>
  );
};
