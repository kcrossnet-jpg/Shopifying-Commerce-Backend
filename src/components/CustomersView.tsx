import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  ExternalLink,
  Globe,
  Pencil,
  Plus,
  RefreshCw,
  Search,
  User,
  X,
} from 'lucide-react';
import type { CustomerRecord, OrderRecord } from '../types/store';
import { formatINR } from '../utils/pricing';
import {
  buildFirestoreSetupUrl,
  formatOrderStatusLabel,
} from '../utils/shopBackend';

export interface CustomerFormInput {
  name: string;
  email: string;
  phone: string;
  address?: string;
  city?: string;
  state?: string;
  postalCode?: string;
  sourceWebsite: string;
}

interface CustomersViewProps {
  customers: CustomerRecord[];
  orders: OrderRecord[];
  connectedDomain: string;
  syncStatus?: 'connected' | 'paused';
  syncWarning?: string | null;
  firestoreProjectId?: string;
  firestoreDatabaseReady?: boolean | null;
  focusCustomerId?: string | null;
  focusCustomerEmail?: string | null;
  onClearFocusCustomer?: () => void;
  onDismissSyncWarning?: () => void;
  onCreateCustomer: (payload: CustomerFormInput) => Promise<void>;
  onUpdateCustomer: (
    customerId: string,
    patch: Partial<CustomerFormInput>
  ) => Promise<void>;
  onSyncWebsite?: (scope: 'customers') => Promise<void>;
  onOpenConnectedWebsite?: () => void;
  onOpenOrders?: () => void;
  onInspectOrder?: (orderId: string) => void;
}

export const CustomersView: React.FC<CustomersViewProps> = ({
  customers,
  orders,
  connectedDomain,
  syncStatus = 'connected',
  syncWarning = null,
  firestoreProjectId,
  firestoreDatabaseReady = null,
  focusCustomerId,
  focusCustomerEmail,
  onClearFocusCustomer,
  onDismissSyncWarning,
  onCreateCustomer,
  onUpdateCustomer,
  onSyncWebsite,
  onOpenConnectedWebsite,
  onOpenOrders,
  onInspectOrder,
}) => {
  const [search, setSearch] = useState('');
  const [syncing, setSyncing] = useState(false);
  const [syncError, setSyncError] = useState<string | null>(null);
  const [selectedCustomerId, setSelectedCustomerId] = useState<string | null>(
    null
  );

  // Add / Edit modal state
  const [editorOpen, setEditorOpen] = useState(false);
  const [editingCustomer, setEditingCustomer] =
    useState<CustomerRecord | null>(null);
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [phone, setPhone] = useState('');
  const [address, setAddress] = useState('');
  const [city, setCity] = useState('');
  const [stateName, setStateName] = useState('');
  const [postalCode, setPostalCode] = useState('');
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  useEffect(() => {
    if (focusCustomerId || focusCustomerEmail) {
      const matched = customers.find(
        (c) =>
          (focusCustomerId && c.id === focusCustomerId) ||
          (focusCustomerEmail &&
            c.email.toLowerCase() === focusCustomerEmail.toLowerCase())
      );
      if (matched) {
        setSelectedCustomerId(matched.id);
      }
      onClearFocusCustomer?.();
    }
  }, [focusCustomerId, focusCustomerEmail, customers, onClearFocusCustomer]);

  const selectedCustomer = useMemo(
    () => customers.find((c) => c.id === selectedCustomerId) || null,
    [customers, selectedCustomerId]
  );

  const enriched = useMemo(() => {
    const q = search.trim().toLowerCase();
    return customers
      .map((cust) => {
        const custOrders = orders.filter(
          (o) =>
            o.customerId === cust.id ||
            (o.customerEmail &&
              o.customerEmail.toLowerCase() === cust.email.toLowerCase())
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
          (c.phone || '').includes(q) ||
          (c.city || '').toLowerCase().includes(q)
        );
      });
  }, [customers, orders, search]);

  const selectedOrders = useMemo(() => {
    if (!selectedCustomer) return [];
    return orders.filter(
      (o) =>
        o.customerId === selectedCustomer.id ||
        (o.customerEmail &&
          o.customerEmail.toLowerCase() ===
            selectedCustomer.email.toLowerCase())
    );
  }, [selectedCustomer, orders]);

  const openEditor = (cust: CustomerRecord | null) => {
    setFormError(null);
    setEditingCustomer(cust);
    if (cust) {
      setName(cust.name);
      setEmail(cust.email);
      setPhone(cust.phone || '');
      setAddress(cust.address || '');
      setCity(cust.city || '');
      setStateName(cust.state || '');
      setPostalCode(cust.postalCode || '');
    } else {
      setName('');
      setEmail('');
      setPhone('');
      setAddress('');
      setCity('');
      setStateName('');
      setPostalCode('');
    }
    setEditorOpen(true);
  };

  const handleSaveCustomer = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setFormError(null);
    try {
      if (editingCustomer) {
        await onUpdateCustomer(editingCustomer.id, {
          name,
          phone,
          address: address || undefined,
          city: city || undefined,
          state: stateName || undefined,
          postalCode: postalCode || undefined,
        });
      } else {
        await onCreateCustomer({
          name,
          email,
          phone,
          address: address || undefined,
          city: city || undefined,
          state: stateName || undefined,
          postalCode: postalCode || undefined,
          sourceWebsite: connectedDomain,
        });
      }
      setEditorOpen(false);
    } catch (err) {
      setFormError(
        err instanceof Error ? err.message : 'Failed to save customer.'
      );
    } finally {
      setSaving(false);
    }
  };

  const handleSyncCustomers = async () => {
    if (!onSyncWebsite) return;
    setSyncing(true);
    setSyncError(null);
    try {
      await onSyncWebsite('customers');
    } catch (err) {
      setSyncError(
        err instanceof Error ? err.message : 'Failed to sync customers.'
      );
    } finally {
      setSyncing(false);
    }
  };

  return (
    <div className="space-y-6">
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
              ? 'Receiving Website Buyers'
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
          {onSyncWebsite && (
            <button
              type="button"
              disabled={syncing}
              onClick={handleSyncCustomers}
              className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-zinc-700 bg-white border border-stone-200 hover:bg-stone-50 rounded-lg transition-colors disabled:opacity-50 whitespace-nowrap"
            >
              <RefreshCw
                className={`w-3.5 h-3.5 ${syncing ? 'animate-spin' : ''}`}
              />
              <span>{syncing ? 'Syncing...' : 'Sync Customers'}</span>
            </button>
          )}
          <button
            type="button"
            onClick={() => openEditor(null)}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-white bg-rose-900 hover:bg-rose-950 rounded-lg transition-colors whitespace-nowrap shrink-0"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>Add Customer</span>
          </button>
        </div>
      </div>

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
            {onOpenOrders && (
              <button
                type="button"
                onClick={onOpenOrders}
                className="px-3 py-1.5 text-xs font-medium text-white bg-rose-900 hover:bg-rose-950 rounded-md whitespace-nowrap"
              >
                Import in Orders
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

      <div className="bg-white border border-stone-200 rounded-lg">
        <div className="p-4 border-b border-stone-200 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
          <div>
            <h2 className="text-sm font-semibold text-zinc-900">
              Customer Directory ({customers.length})
            </h2>
            <p className="text-xs text-stone-500">
              Registered storefront buyers synced with {connectedDomain}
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
            {customers.length === 0
              ? 'No customers yet. Every buyer from connected website orders or added here will appear automatically.'
              : 'No customers match your search.'}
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
                  <th className="py-3 pl-3 pr-4 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-stone-100 text-sm">
                {enriched.map((cust) => (
                  <tr
                    key={cust.id}
                    className="hover:bg-stone-50/80 transition-colors"
                  >
                    <td className="py-3 pl-4 pr-3 whitespace-nowrap">
                      <div className="font-medium text-zinc-900">{cust.name}</div>
                      {(cust.city || cust.sourceWebsite) && (
                        <div className="text-xs text-stone-500">
                          {[
                            cust.city,
                            cust.sourceWebsite
                              ? cust.sourceWebsite.replace(/^https?:\/\//, '')
                              : null,
                          ]
                            .filter(Boolean)
                            .join(' · ')}
                        </div>
                      )}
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
                      <div className="inline-flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => openEditor(cust)}
                          aria-label={`Edit ${cust.name}`}
                          className="p-1.5 text-stone-500 hover:text-zinc-900 bg-white border border-stone-200 hover:bg-stone-50 rounded-md transition-colors"
                        >
                          <Pencil className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => setSelectedCustomerId(cust.id)}
                          aria-label={`View orders for ${cust.name}`}
                          className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-zinc-700 bg-white border border-stone-200 hover:bg-stone-50 rounded-md transition-colors whitespace-nowrap"
                        >
                          <User className="w-3.5 h-3.5" />
                          <span>View Orders</span>
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Add / Edit Customer Modal */}
      {editorOpen && (
        <div
          className="fixed inset-0 z-50 bg-zinc-950/45 flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="customer-editor-title"
        >
          <div className="bg-white border border-stone-200 rounded-xl w-full max-w-lg shadow-xl overflow-hidden">
            <div className="px-5 py-4 border-b border-stone-200 flex items-center justify-between">
              <div>
                <h3
                  id="customer-editor-title"
                  className="text-base font-semibold text-zinc-900"
                >
                  {editingCustomer ? `Edit ${editingCustomer.name}` : 'Add Customer'}
                </h3>
                <p className="text-xs text-stone-500 font-mono truncate">
                  Linked to {connectedDomain}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setEditorOpen(false)}
                aria-label="Close customer modal"
                className="p-1.5 text-stone-500 hover:text-zinc-900 rounded-lg"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleSaveCustomer} className="p-5 space-y-4">
              {formError && (
                <div
                  role="alert"
                  className="p-2.5 bg-red-50 border border-red-200 rounded-lg text-xs text-red-800"
                >
                  {formError}
                </div>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label
                    htmlFor="cust-name"
                    className="block text-xs font-medium text-zinc-800 mb-1"
                  >
                    Full Name
                  </label>
                  <input
                    id="cust-name"
                    type="text"
                    required
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    className="w-full h-9 px-3 text-sm border border-stone-200 rounded-lg"
                  />
                </div>
                <div>
                  <label
                    htmlFor="cust-email"
                    className="block text-xs font-medium text-zinc-800 mb-1"
                  >
                    Email Address
                  </label>
                  <input
                    id="cust-email"
                    type="email"
                    required
                    disabled={Boolean(editingCustomer)}
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    className="w-full h-9 px-3 text-sm border border-stone-200 rounded-lg disabled:bg-stone-50 disabled:text-stone-500"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label
                    htmlFor="cust-phone"
                    className="block text-xs font-medium text-zinc-800 mb-1"
                  >
                    Phone Number
                  </label>
                  <input
                    id="cust-phone"
                    type="tel"
                    value={phone}
                    onChange={(e) => setPhone(e.target.value)}
                    placeholder="+919820144510"
                    className="w-full h-9 px-3 text-sm font-mono border border-stone-200 rounded-lg"
                  />
                </div>
                <div>
                  <label
                    htmlFor="cust-pin"
                    className="block text-xs font-medium text-zinc-800 mb-1"
                  >
                    PIN Code
                  </label>
                  <input
                    id="cust-pin"
                    type="text"
                    value={postalCode}
                    onChange={(e) => setPostalCode(e.target.value)}
                    placeholder="400050"
                    className="w-full h-9 px-3 text-sm font-mono border border-stone-200 rounded-lg"
                  />
                </div>
              </div>

              <div>
                <label
                  htmlFor="cust-address"
                  className="block text-xs font-medium text-zinc-800 mb-1"
                >
                  Address
                </label>
                <input
                  id="cust-address"
                  type="text"
                  value={address}
                  onChange={(e) => setAddress(e.target.value)}
                  className="w-full h-9 px-3 text-sm border border-stone-200 rounded-lg"
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label
                    htmlFor="cust-city"
                    className="block text-xs font-medium text-zinc-800 mb-1"
                  >
                    City
                  </label>
                  <input
                    id="cust-city"
                    type="text"
                    value={city}
                    onChange={(e) => setCity(e.target.value)}
                    className="w-full h-9 px-3 text-sm border border-stone-200 rounded-lg"
                  />
                </div>
                <div>
                  <label
                    htmlFor="cust-state"
                    className="block text-xs font-medium text-zinc-800 mb-1"
                  >
                    State
                  </label>
                  <input
                    id="cust-state"
                    type="text"
                    value={stateName}
                    onChange={(e) => setStateName(e.target.value)}
                    className="w-full h-9 px-3 text-sm border border-stone-200 rounded-lg"
                  />
                </div>
              </div>

              <div className="pt-2 flex items-center justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setEditorOpen(false)}
                  className="px-4 py-2 text-xs font-medium text-zinc-700 bg-white border border-stone-200 hover:bg-stone-50 rounded-lg"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={saving}
                  className="px-4 py-2 text-xs font-medium text-white bg-rose-900 hover:bg-rose-950 rounded-lg disabled:opacity-50"
                >
                  {saving
                    ? 'Saving...'
                    : editingCustomer
                      ? 'Save Changes'
                      : 'Add Customer'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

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
                {selectedCustomer.address && (
                  <p className="mt-0.5 text-xs text-stone-500">
                    {[
                      selectedCustomer.address,
                      selectedCustomer.city,
                      selectedCustomer.state,
                      selectedCustomer.postalCode,
                    ]
                      .filter(Boolean)
                      .join(', ')}
                  </p>
                )}
              </div>
              <button
                type="button"
                onClick={() => setSelectedCustomerId(null)}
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
                    <div className="flex items-center justify-between gap-2 pt-1">
                      <span className="text-[11px] font-mono tabular-nums text-stone-400">
                        {new Date(ord.createdAt).toLocaleString('en-IN', {
                          dateStyle: 'medium',
                          timeStyle: 'short',
                        })}
                      </span>
                      {onInspectOrder && (
                        <button
                          type="button"
                          onClick={() => {
                            setSelectedCustomerId(null);
                            onInspectOrder(ord.id);
                          }}
                          className="text-xs font-medium text-rose-900 hover:underline"
                        >
                          Manage Order
                        </button>
                      )}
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
