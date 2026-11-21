import React, { useMemo, useState } from 'react';
import { AlertTriangle, Eye, Search, X } from 'lucide-react';
import type { OrderRecord, OrderStatus } from '../types/store';
import { formatINR } from '../utils/pricing';
import {
  formatOrderStatusLabel,
  getAllowedOrderTransitions,
  paiseToINR,
} from '../utils/shopBackend';

interface OrdersViewProps {
  orders: OrderRecord[];
  onUpdateOrderStatus: (orderId: string, status: OrderStatus) => Promise<void>;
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
  onUpdateOrderStatus,
}) => {
  const [statusFilter, setStatusFilter] = useState<'all' | OrderStatus>('all');
  const [search, setSearch] = useState('');
  const [selectedOrderId, setSelectedOrderId] = useState<string | null>(null);
  const [updatingStatus, setUpdatingStatus] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const selectedOrder = useMemo(
    () => orders.find((o) => o.id === selectedOrderId) || null,
    [orders, selectedOrderId]
  );

  const metrics = useMemo(() => {
    const activeOrders = orders.filter((o) => o.status !== 'cancelled');
    const grossRevenue = activeOrders.reduce((sum, o) => sum + o.totalAmount, 0);
    const awaitingDispatch = orders.filter(
      (o) => o.status === 'paid' || o.status === 'pending_payment'
    ).length;
    const refundCount = orders.filter((o) => o.refundRequired).length;
    return {
      totalOrders: orders.length,
      grossRevenue,
      awaitingDispatch,
      refundCount,
    };
  }, [orders]);

  const filteredOrders = useMemo(() => {
    const q = search.trim().toLowerCase();
    return orders.filter((o) => {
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
  }, [orders, statusFilter, search]);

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

  return (
    <div className="space-y-6">
      {/* KPI Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-white border border-stone-200 rounded-lg p-4">
          <div className="text-xs font-medium text-stone-500">Total Orders</div>
          <div className="mt-1.5 text-2xl font-semibold text-zinc-900 tabular-nums">
            {metrics.totalOrders}
          </div>
          <div className="mt-1 text-xs text-stone-500">Storefront & API orders</div>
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
            No orders match the selected filter.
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
                        <div className="font-medium text-zinc-900">
                          {order.customerName}
                        </div>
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
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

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
              <button
                type="button"
                onClick={() => setSelectedOrderId(null)}
                aria-label="Close order detail modal"
                className="p-2 text-stone-500 hover:text-zinc-900 hover:bg-stone-100 rounded-lg"
              >
                <X className="w-4 h-4" />
              </button>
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
                      This order was cancelled after payment capture. Stock has been restored; initiate a manual or Razorpay refund of{' '}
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
                  <div className="font-semibold text-zinc-900">Customer & Contact</div>
                  <div className="text-zinc-800">{selectedOrder.customerName}</div>
                  {selectedOrder.customerEmail && (
                    <div className="text-stone-600">{selectedOrder.customerEmail}</div>
                  )}
                  <div className="font-mono tabular-nums text-stone-600">
                    {selectedOrder.phone}
                  </div>
                </div>
                <div className="bg-white border border-stone-200 rounded-lg p-4 space-y-1 text-xs">
                  <div className="font-semibold text-zinc-900">Delivery Address</div>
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
                  {selectedOrder.razorpayOrderId && (
                    <span className="font-mono text-stone-500">
                      RZP: {selectedOrder.razorpayOrderId}
                    </span>
                  )}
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
    </div>
  );
};
