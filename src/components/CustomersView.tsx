import React, { useMemo, useState } from 'react';
import { Search, User, X } from 'lucide-react';
import type { CustomerRecord, OrderRecord } from '../types/store';
import { formatINR } from '../utils/pricing';
import { formatOrderStatusLabel } from '../utils/shopBackend';

interface CustomersViewProps {
  customers: CustomerRecord[];
  orders: OrderRecord[];
}

export const CustomersView: React.FC<CustomersViewProps> = ({
  customers,
  orders,
}) => {
  const [search, setSearch] = useState('');
  const [selectedCustomer, setSelectedCustomer] =
    useState<CustomerRecord | null>(null);

  const enriched = useMemo(() => {
    const q = search.trim().toLowerCase();
    return customers
      .map((cust) => {
        const custOrders = orders.filter(
          (o) =>
            o.customerId === cust.id ||
            (o.customerEmail && o.customerEmail.toLowerCase() === cust.email.toLowerCase())
        );
        const totalSpent = custOrders
          .filter((o) => o.status !== 'cancelled')
          .reduce((sum, o) => sum + o.totalAmount, 0);
        return {
          ...cust,
          orders: custOrders,
          orderCount: custOrders.length,
          totalSpent,
        };
      })
      .filter((c) => {
        if (!q) return true;
        return (
          c.name.toLowerCase().includes(q) ||
          c.email.toLowerCase().includes(q) ||
          (c.phone || '').includes(q)
        );
      });
  }, [customers, orders, search]);

  const selectedOrders = useMemo(() => {
    if (!selectedCustomer) return [];
    return orders.filter(
      (o) =>
        o.customerId === selectedCustomer.id ||
        (o.customerEmail &&
          o.customerEmail.toLowerCase() === selectedCustomer.email.toLowerCase())
    );
  }, [selectedCustomer, orders]);

  return (
    <div className="space-y-6">
      <div className="bg-white border border-stone-200 rounded-lg">
        <div className="p-4 border-b border-stone-200 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
          <div>
            <h2 className="text-sm font-semibold text-zinc-900">
              Customer Directory ({customers.length})
            </h2>
            <p className="text-xs text-stone-500">
              Registered storefront buyers synced from checkout and customer accounts
            </p>
          </div>

          <div className="relative sm:w-64">
            <Search className="w-4 h-4 text-stone-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <label htmlFor="customers-search" className="sr-only">
              Search customers by name, email, or phone
            </label>
            <input
              id="customers-search"
              type="search"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search name, email, phone..."
              className="w-full h-9 pl-9 pr-3 text-sm bg-stone-50 border border-stone-200 rounded-lg placeholder:text-stone-400 focus:bg-white focus:outline-none focus:ring-2 focus:ring-rose-900/20"
            />
          </div>
        </div>

        {enriched.length === 0 ? (
          <div className="py-14 px-6 text-center text-sm text-stone-500">
            No customers match your search.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-stone-200 bg-stone-50/70 text-[11px] font-semibold uppercase tracking-wider text-stone-500">
                  <th className="py-3 pl-4 pr-3">Customer</th>
                  <th className="py-3 px-3">Email</th>
                  <th className="py-3 px-3">Phone</th>
                  <th className="py-3 px-3 text-right">Orders</th>
                  <th className="py-3 px-3 text-right">Lifetime Spend</th>
                  <th className="py-3 px-3 text-right">Joined</th>
                  <th className="py-3 pl-3 pr-4 text-right">History</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-stone-100 text-sm">
                {enriched.map((cust) => (
                  <tr
                    key={cust.id}
                    className="hover:bg-stone-50/80 transition-colors"
                  >
                    <td className="py-3 pl-4 pr-3 font-medium text-zinc-900 whitespace-nowrap">
                      {cust.name}
                    </td>
                    <td className="py-3 px-3 text-xs text-stone-700 whitespace-nowrap">
                      {cust.email}
                    </td>
                    <td className="py-3 px-3 font-mono text-xs tabular-nums text-stone-600 whitespace-nowrap">
                      {cust.phone || '—'}
                    </td>
                    <td className="py-3 px-3 text-right font-mono text-xs tabular-nums text-zinc-900 whitespace-nowrap">
                      {cust.orderCount}
                    </td>
                    <td className="py-3 px-3 text-right font-mono text-xs tabular-nums font-medium text-zinc-900 whitespace-nowrap">
                      {formatINR(cust.totalSpent)}
                    </td>
                    <td className="py-3 px-3 text-right font-mono text-xs tabular-nums text-stone-500 whitespace-nowrap">
                      {new Date(cust.createdAt).toLocaleDateString('en-IN', {
                        day: '2-digit',
                        month: 'short',
                        year: 'numeric',
                      })}
                    </td>
                    <td className="py-3 pl-3 pr-4 text-right whitespace-nowrap">
                      <button
                        type="button"
                        onClick={() => setSelectedCustomer(cust)}
                        aria-label={`View orders for ${cust.name}`}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-zinc-700 bg-white border border-stone-200 hover:bg-stone-50 rounded-md transition-colors whitespace-nowrap"
                      >
                        <User className="w-3.5 h-3.5" />
                        <span>View Orders</span>
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Customer Order History Modal */}
      {selectedCustomer && (
        <div
          className="fixed inset-0 z-50 bg-zinc-950/45 flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="customer-modal-title"
        >
          <div className="bg-white border border-stone-200 rounded-xl w-full max-w-xl max-h-[85vh] flex flex-col overflow-hidden shadow-xl">
            <div className="px-5 py-4 border-b border-stone-200 flex items-center justify-between">
              <div>
                <h3
                  id="customer-modal-title"
                  className="text-base font-semibold text-zinc-900"
                >
                  {selectedCustomer.name}
                </h3>
                <p className="text-xs text-stone-500">
                  {selectedCustomer.email}
                  {selectedCustomer.phone ? ` · ${selectedCustomer.phone}` : ''}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setSelectedCustomer(null)}
                aria-label="Close customer order history"
                className="p-1.5 text-stone-500 hover:text-zinc-900 rounded-lg"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="flex-1 overflow-y-auto p-5 space-y-3">
              {selectedOrders.length === 0 ? (
                <p className="py-8 text-center text-xs text-stone-500">
                  No orders placed yet by this customer.
                </p>
              ) : (
                selectedOrders.map((ord) => (
                  <div
                    key={ord.id}
                    className="p-4 border border-stone-200 rounded-lg space-y-2 text-xs"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-mono font-semibold text-zinc-900">
                        {ord.orderNumber}
                      </span>
                      <span className="font-medium text-zinc-700">
                        {formatOrderStatusLabel(ord.status)} ·{' '}
                        <span className="font-mono tabular-nums font-semibold">
                          {formatINR(ord.totalAmount)}
                        </span>
                      </span>
                    </div>
                    <div className="text-stone-600">
                      {ord.items
                        .map((i) => `${i.title} × ${i.quantity}`)
                        .join(', ')}
                    </div>
                    <div className="text-[11px] font-mono tabular-nums text-stone-400">
                      {new Date(ord.createdAt).toLocaleString('en-IN', {
                        dateStyle: 'medium',
                        timeStyle: 'short',
                      })}
                    </div>
                  </div>
                ))
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
