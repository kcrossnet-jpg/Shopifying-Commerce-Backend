import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  Boxes,
  ClipboardList,
  Database,
  Globe,
  Menu,
  Package,
  Plus,
  Users,
  X,
} from 'lucide-react';
import type { User } from 'firebase/auth';
import type {
  OrderStatus,
  Product,
  StoreBootstrapPayload,
  StoreConnection,
} from './types/store';
import {
  observeFirebaseAuth,
  signInWithGoogleWorkspace,
  signOutFirebaseWorkspace,
  syncStorePayloadToFirestore,
} from './firebase';
import type { WebsiteFirebaseConfig } from './utils/shopBackend';
import {
  fetchWebsiteAccountOnce,
  observeWebsiteAuth,
  signInWebsiteEmail,
  signInWebsiteGoogle,
  signOutWebsiteAccount,
  subscribeWebsiteAccountOrders,
  type WebsiteAccountSyncPayload,
} from './utils/websiteAccountSync';
import { ProductsView } from './components/ProductsView';
import { InventoryView } from './components/InventoryView';
import { OrdersView, type CreateOrderInput } from './components/OrdersView';
import { CustomersView, type CustomerFormInput } from './components/CustomersView';
import { ProductEditorModal } from './components/ProductEditorModal';
import { StoreConnectionView } from './components/StoreConnectionView';
import { JsonDatabaseView } from './components/JsonDatabaseView';
import { ShopifyingLogo } from './components/ShopifyingLogo';

type AdminTab =
  | 'products'
  | 'inventory'
  | 'orders'
  | 'customers'
  | 'connection'
  | 'database';

const NAV_ITEMS: Array<{
  id: AdminTab;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
}> = [
  { id: 'products', label: 'Products', icon: Package },
  { id: 'inventory', label: 'Inventory', icon: Boxes },
  { id: 'orders', label: 'Orders', icon: ClipboardList },
  { id: 'customers', label: 'Customers', icon: Users },
  { id: 'connection', label: 'Connected Website', icon: Globe },
  { id: 'database', label: 'JSON Database', icon: Database },
];

export default function App() {
  const [data, setData] = useState<StoreBootstrapPayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [activeTab, setActiveTab] = useState<AdminTab>('products');
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [editorOpen, setEditorOpen] = useState(false);
  const [editingProduct, setEditingProduct] = useState<Product | null>(null);
  const [mobileNavOpen, setMobileNavOpen] = useState(false);
  const [bannerMessage, setBannerMessage] = useState<string | null>(null);

  const [focusOrderId, setFocusOrderId] = useState<string | null>(null);
  const [focusCustomerId, setFocusCustomerId] = useState<string | null>(null);
  const [focusCustomerEmail, setFocusCustomerEmail] = useState<string | null>(
    null
  );

  const [websiteFirebaseConfig, setWebsiteFirebaseConfig] =
    useState<WebsiteFirebaseConfig | null>(null);
  const [websiteFirebaseError, setWebsiteFirebaseError] = useState<string | null>(
    null
  );
  const [firestoreDatabaseReady, setFirestoreDatabaseReady] = useState<
    boolean | null
  >(null);
  const [websiteUser, setWebsiteUser] = useState<User | null>(null);
  const [websiteSyncing, setWebsiteSyncing] = useState(false);
  const [websiteSyncStatus, setWebsiteSyncStatus] = useState<string | null>(null);
  const [websiteSyncWarning, setWebsiteSyncWarning] = useState<string | null>(
    null
  );
  const [firebaseUser, setFirebaseUser] = useState<User | null>(null);
  const [firebaseSyncing, setFirebaseSyncing] = useState(false);
  const lastWebsiteSyncSignatureRef = useRef<string>('');

  const loadBootstrap = useCallback(async () => {
    try {
      const res = await fetch('/api/bootstrap');
      if (!res.ok) {
        throw new Error('Failed to load store catalog.');
      }
      const json = (await res.json()) as StoreBootstrapPayload;
      setData(json);
      setLoadError(null);
    } catch (err) {
      setLoadError(
        err instanceof Error ? err.message : 'Unable to connect to backend.'
      );
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadBootstrap();
  }, [loadBootstrap]);

  useEffect(() => {
    const onFocus = () => {
      if (document.visibilityState === 'visible') {
        loadBootstrap();
      }
    };
    window.addEventListener('focus', onFocus);
    const intervalId = window.setInterval(() => {
      if (document.visibilityState === 'visible') {
        loadBootstrap();
      }
    }, 10000);
    return () => {
      window.removeEventListener('focus', onFocus);
      window.clearInterval(intervalId);
    };
  }, [loadBootstrap]);

  const detectWebsiteFirebaseConfig = useCallback(
    async (domain?: string, forceRefresh = false) => {
      try {
        const params = new URLSearchParams();
        if (domain) params.set('domain', domain);
        if (forceRefresh) params.set('refresh', '1');
        const qs = params.toString() ? `?${params.toString()}` : '';
        const res = await fetch(`/api/connection/website-firebase-config${qs}`);
        const json = await res.json();
        if (!res.ok || !json.firebaseConfig) {
          setWebsiteFirebaseError(
            json.error || 'Could not detect website Firebase configuration.'
          );
          return;
        }
        setWebsiteFirebaseConfig(json.firebaseConfig as WebsiteFirebaseConfig);
        if (
          typeof json.firestoreDatabaseReady === 'boolean' ||
          json.firestoreDatabaseReady === null
        ) {
          setFirestoreDatabaseReady(json.firestoreDatabaseReady);
          if (json.firestoreDatabaseReady === true) {
            setWebsiteSyncWarning(null);
          }
        }
        setWebsiteFirebaseError(null);
      } catch {
        setWebsiteFirebaseError('Could not reach backend to inspect website auth config.');
      }
    },
    []
  );

  const currentDomain = data?.connection.domain;
  useEffect(() => {
    if (currentDomain) {
      detectWebsiteFirebaseConfig(currentDomain);
    }
  }, [currentDomain, detectWebsiteFirebaseConfig]);

  useEffect(() => {
    if (!websiteFirebaseConfig) {
      setWebsiteUser(null);
      return;
    }
    return observeWebsiteAuth(websiteFirebaseConfig, (user) => {
      setWebsiteUser(user);
      if (!user) {
        lastWebsiteSyncSignatureRef.current = '';
        setWebsiteSyncStatus(null);
      }
    });
  }, [websiteFirebaseConfig]);

  useEffect(() => {
    return observeFirebaseAuth((user) => {
      setFirebaseUser(user);
    });
  }, []);

  const pushWebsiteAccountToBackend = useCallback(
    async (payload: WebsiteAccountSyncPayload, force = false) => {
      const signature = JSON.stringify({
        uid: payload.uid,
        email: payload.email,
        warning: payload.firestoreWarning || null,
        orders: payload.orders.map((o) => ({
          n: o.orderNumber,
          s: o.status,
          t: o.total,
        })),
      });
      if (!force && signature === lastWebsiteSyncSignatureRef.current) {
        return;
      }
      lastWebsiteSyncSignatureRef.current = signature;
      setWebsiteSyncing(true);
      try {
        const res = await fetch('/api/storefront/sync-website-account', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            ...payload,
            sourceWebsite: currentDomain,
          }),
        });
        const json = await res.json();
        if (!res.ok) {
          throw new Error(json.error || 'Failed to save website account orders.');
        }
        setData(json.db);
        if (payload.firestoreWarning) {
          setWebsiteSyncWarning(payload.firestoreWarning);
          setWebsiteSyncStatus(
            `Account ${payload.email || payload.displayName} saved to Customers & auth-db.json.`
          );
        } else {
          setWebsiteSyncWarning(null);
          setWebsiteSyncStatus(
            `Synced ${json.syncedOrders} order${json.syncedOrders === 1 ? '' : 's'} from ${payload.email || payload.displayName}.`
          );
        }
        setWebsiteFirebaseError(null);
        if (json.createdOrders > 0) {
          showToast(
            `Received ${json.createdOrders} new order${json.createdOrders === 1 ? '' : 's'} from ${payload.displayName || payload.email}.`
          );
        }
      } catch (err) {
        setWebsiteFirebaseError(
          err instanceof Error ? err.message : 'Failed to sync website orders.'
        );
      } finally {
        setWebsiteSyncing(false);
      }
    },
    [currentDomain]
  );

  useEffect(() => {
    if (!websiteFirebaseConfig || !websiteUser) return;
    return subscribeWebsiteAccountOrders(
      websiteFirebaseConfig,
      websiteUser,
      (payload) => {
        pushWebsiteAccountToBackend(payload);
      },
      (err) => {
        setWebsiteFirebaseError(err.message);
      }
    );
  }, [websiteFirebaseConfig, websiteUser, pushWebsiteAccountToBackend]);

  const showToast = (msg: string) => {
    setBannerMessage(msg);
    setTimeout(() => {
      setBannerMessage((curr) => (curr === msg ? null : curr));
    }, 3500);
  };

  const handleToggleSelect = (id: string) => {
    setSelectedIds((prev) =>
      prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id]
    );
  };

  const handleSelectAllVisible = (ids: string[], checked: boolean) => {
    if (checked) {
      setSelectedIds((prev) => Array.from(new Set([...prev, ...ids])));
    } else {
      setSelectedIds((prev) => prev.filter((id) => !ids.includes(id)));
    }
  };

  const handleOpenEditor = (product: Product | null) => {
    setEditingProduct(product);
    setEditorOpen(true);
  };

  const handleSaveProduct = async (
    payload: Partial<Product>,
    existingId?: string
  ) => {
    const url = existingId ? `/api/products/${existingId}` : '/api/products';
    const method = existingId ? 'PATCH' : 'POST';
    const res = await fetch(url, {
      method,
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ ...payload, priceSource: 'editor' }),
    });
    const json = await res.json();
    if (!res.ok) {
      throw new Error(json.error || 'Failed to save product.');
    }
    setData(json.db);
    showToast(
      existingId
        ? `Saved "${json.product.title}" and synced to connected store.`
        : `Created "${json.product.title}" in catalog.`
    );
  };

  const handleInlinePriceSave = async (
    product: Product,
    nextPrice: number,
    nextCompareAt: number | null
  ) => {
    const res = await fetch(`/api/products/${product.id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        price: nextPrice,
        compareAtPrice: nextCompareAt,
        priceSource: 'inline',
        priceNote: 'Inline catalog price adjustment',
      }),
    });
    const json = await res.json();
    if (!res.ok) {
      throw new Error(json.error || 'Failed to update price.');
    }
    setData(json.db);
    showToast(`Updated price for ${product.sku} to ₹${nextPrice}.`);
  };

  const handleDeleteProduct = async (product: Product) => {
    const res = await fetch(`/api/products/${product.id}`, {
      method: 'DELETE',
    });
    const json = await res.json();
    if (!res.ok) {
      showToast(json.error || 'Could not delete product.');
      return;
    }
    setData(json.db);
    setSelectedIds((prev) => prev.filter((id) => id !== product.id));
    showToast(`Deleted "${product.title}" from catalog.`);
  };

  const handleAdjustStock = async (
    productId: string,
    change: number,
    reason: string,
    reference?: string
  ) => {
    const res = await fetch(`/api/inventory/${productId}/adjust`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ change, reason, reference }),
    });
    const json = await res.json();
    if (!res.ok) {
      throw new Error(json.error || 'Failed to adjust stock.');
    }
    setData(json.db);
    showToast(
      `Adjusted ${json.product.sku} stock (${change > 0 ? `+${change}` : change}).`
    );
  };

  const handleUpdateReorderLevel = async (
    productId: string,
    reorderLevel: number
  ) => {
    const res = await fetch(`/api/inventory/${productId}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ reorderLevel }),
    });
    const json = await res.json();
    if (!res.ok) {
      throw new Error(json.error || 'Failed to update reorder level.');
    }
    setData(json.db);
    showToast(`Updated reorder threshold for ${json.product.sku}.`);
  };

  const handleUpdateOrderStatus = async (
    orderId: string,
    status: OrderStatus
  ) => {
    const res = await fetch(`/api/orders/${orderId}/status`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ status }),
    });
    const json = await res.json();
    if (!res.ok) {
      throw new Error(json.error || 'Failed to update order status.');
    }
    setData(json.db);
    showToast(`Order ${json.order.orderNumber} updated to ${status}.`);
  };

  const handleCreateOrder = async (payload: CreateOrderInput) => {
    const res = await fetch('/api/orders', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
    const json = await res.json();
    if (!res.ok) {
      throw new Error(json.error || 'Failed to create order.');
    }
    setData(json.db);
    showToast(`Created order ${json.order.orderNumber}.`);
  };

  const handleCreateCustomer = async (payload: CustomerFormInput) => {
    const res = await fetch('/api/customers', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
    const json = await res.json();
    if (!res.ok) {
      throw new Error(json.error || 'Failed to create customer.');
    }
    setData(json.db);
    showToast(`Added customer ${json.customer.name}.`);
  };

  const handleUpdateCustomer = async (
    customerId: string,
    patch: Partial<CustomerFormInput>
  ) => {
    const res = await fetch(`/api/customers/${customerId}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(patch),
    });
    const json = await res.json();
    if (!res.ok) {
      throw new Error(json.error || 'Failed to update customer.');
    }
    setData(json.db);
    showToast(`Updated customer ${json.customer.name}.`);
  };

  const handleSaveConnection = async (patch: Partial<StoreConnection>) => {
    const res = await fetch('/api/connection', {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(patch),
    });
    const json = await res.json();
    if (!res.ok) {
      throw new Error(json.error || 'Failed to update connection.');
    }
    setData(json.db);
    if (patch.firestoreDatabaseId !== undefined || patch.domain !== undefined) {
      await detectWebsiteFirebaseConfig(json.connection?.domain || data?.connection.domain, true);
    }
  };

  const handleVerifyConnection = async (domain?: string) => {
    const res = await fetch('/api/connection/verify', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ domain }),
    });
    const json = await res.json();
    if (!res.ok) {
      throw new Error(json.error || 'Could not reach connected website.');
    }
    setData(json.db);
    return json;
  };

  const handleSyncWebsite = async (
    scope: 'products' | 'inventory' | 'orders' | 'customers'
  ) => {
    if (
      (scope === 'orders' || scope === 'customers') &&
      websiteFirebaseConfig &&
      websiteUser
    ) {
      const accountPayload = await fetchWebsiteAccountOnce(
        websiteFirebaseConfig,
        websiteUser
      );
      await pushWebsiteAccountToBackend(accountPayload, true);
    }

    const res = await fetch('/api/connection/sync', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ scope }),
    });
    const json = await res.json();
    if (!res.ok) {
      throw new Error(json.error || `Failed to sync ${scope} with website.`);
    }
    setData(json.db);
    if (typeof json.firestoreDatabaseReady === 'boolean') {
      setFirestoreDatabaseReady(json.firestoreDatabaseReady);
    }
    if (json.warning) {
      setWebsiteSyncWarning(json.warning);
      showToast(
        `${json.domain.replace(/^https?:\/\//, '')} has no direct /api/${scope} JSON feed — see notice.`
      );
      return;
    }
    setWebsiteSyncWarning(null);
    const label =
      scope === 'inventory'
        ? `${json.inStockSkus} in-stock SKUs`
        : scope === 'orders'
          ? `${json.orderCount} orders`
          : scope === 'customers'
            ? `${json.customerCount} customers`
            : `${json.activeProducts} active products`;
    showToast(`Synced ${label} with ${json.domain} (HTTP ${json.statusCode}).`);
  };

  const handleImportWebsiteOrders = async (
    orders: Array<Record<string, unknown>>
  ): Promise<{ processed: number; created: number; updated: number }> => {
    const res = await fetch('/api/orders/import-website', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        orders,
        sourceWebsite: currentDomain,
      }),
    });
    const json = await res.json();
    if (!res.ok) {
      throw new Error(json.error || 'Failed to import website orders.');
    }
    setData(json.db);
    showToast(
      `Imported ${json.processed} website order${json.processed === 1 ? '' : 's'} (${json.created} new) into Orders & Customers.`
    );
    return {
      processed: json.processed,
      created: json.created,
      updated: json.updated,
    };
  };

  const handleRestoreDatabase = async (payload: StoreBootstrapPayload) => {
    const res = await fetch('/api/backup/restore', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
    const json = await res.json();
    if (!res.ok) {
      throw new Error(json.error || 'Failed to restore JSON database.');
    }
    setData(json.db);
    showToast('Saved changes to data/store-db.json.');
  };

  const handleWebsiteEmailSignIn = async (email: string, password: string) => {
    if (!websiteFirebaseConfig) {
      throw new Error('Website Firebase configuration is not loaded yet.');
    }
    const user = await signInWebsiteEmail(websiteFirebaseConfig, email, password);
    const payload = await fetchWebsiteAccountOnce(websiteFirebaseConfig, user);
    await pushWebsiteAccountToBackend(payload, true);
  };

  const handleWebsiteGoogleSignIn = async () => {
    if (!websiteFirebaseConfig) {
      throw new Error('Website Firebase configuration is not loaded yet.');
    }
    const user = await signInWebsiteGoogle(websiteFirebaseConfig);
    const payload = await fetchWebsiteAccountOnce(websiteFirebaseConfig, user);
    await pushWebsiteAccountToBackend(payload, true);
  };

  const handleWebsiteSyncNow = async () => {
    if (!websiteFirebaseConfig || !websiteUser) return;
    const payload = await fetchWebsiteAccountOnce(
      websiteFirebaseConfig,
      websiteUser
    );
    await pushWebsiteAccountToBackend(payload, true);
  };

  const handleWebsiteSignOut = async () => {
    if (!websiteFirebaseConfig) return;
    await signOutWebsiteAccount(websiteFirebaseConfig);
    setWebsiteSyncStatus(null);
  };

  const handleFirebaseGoogleSignIn = async () => {
    const user = await signInWithGoogleWorkspace();
    showToast(`Signed in to Cloud Firestore as ${user.email || user.displayName}.`);
  };

  const handleFirebaseSignOut = async () => {
    await signOutFirebaseWorkspace();
    showToast('Signed out of Cloud Firestore Workspace.');
  };

  const handleFirebaseSyncStore = async () => {
    if (!firebaseUser || !data) return;
    setFirebaseSyncing(true);
    try {
      const counts = await syncStorePayloadToFirestore(firebaseUser, data);
      showToast(
        `Synced ${counts.products} products, ${counts.orders} orders, and ${counts.customers} customers to Cloud Firestore.`
      );
    } finally {
      setFirebaseSyncing(false);
    }
  };

  const handleRotateWebhookKey = async () => {
    const res = await fetch('/api/connection/rotate-key', { method: 'POST' });
    const json = await res.json();
    if (!res.ok) {
      throw new Error(json.error || 'Failed to rotate webhook key.');
    }
    setData(json.db);
  };

  const handleTestWebhook = async () => {
    const res = await fetch('/api/connection/test-webhook', { method: 'POST' });
    const json = await res.json();
    if (!res.ok) {
      throw new Error(json.error || 'Failed to test webhook link.');
    }
    setData(json.db);
  };

  const currentNavLabel =
    NAV_ITEMS.find((item) => item.id === activeTab)?.label || 'Products';

  const connectedDomain =
    data?.connection.domain || 'https://kcross-india-store.kcross-net.workers.dev';
  const connectedStoreName = data?.connection.storeName || 'kcross india store';

  return (
    <div className="min-h-screen flex bg-[#FAF9F7] text-zinc-900">
      {/* Desktop Sidebar */}
      <aside className="hidden lg:flex lg:w-64 lg:flex-col lg:fixed lg:inset-y-0 bg-white border-r border-stone-200 print:hidden">
        <div className="px-5 py-5 border-b border-stone-200">
          <div className="flex items-center gap-2.5">
            <ShopifyingLogo className="w-8 h-8 shrink-0" />
            <div className="min-w-0">
              <div className="text-base font-bold tracking-tight text-zinc-900 leading-tight">
                Shopifying
              </div>
              <div className="mt-0.5 text-xs text-stone-500 truncate">
                {data?.connection.tagline || 'India Beauty Commerce'}
              </div>
            </div>
          </div>
        </div>

        <nav
          aria-label="Admin workspace navigation"
          className="flex-1 p-3 space-y-1 overflow-y-auto"
        >
          {NAV_ITEMS.map((item) => {
            const Icon = item.icon;
            const active = activeTab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setActiveTab(item.id)}
                className={`w-full flex items-center gap-3 px-3 py-2.5 text-sm font-medium rounded-lg transition-colors whitespace-nowrap ${
                  active
                    ? 'bg-red-50/70 text-zinc-900'
                    : 'text-stone-600 hover:bg-stone-50 hover:text-zinc-900'
                }`}
              >
                <Icon
                  className={`w-4 h-4 shrink-0 ${
                    active ? 'text-red-600' : 'text-stone-400'
                  }`}
                />
                <span>{item.label}</span>
              </button>
            );
          })}
        </nav>

        <div className="p-4 border-t border-stone-200 text-xs text-stone-500 space-y-1">
          <div className="font-medium text-zinc-800">Storefront Sync</div>
          <div>
            {data?.connection.syncStatus === 'paused'
              ? 'Sync paused'
              : 'Connected · INR (₹)'}
          </div>
          <a
            href={connectedDomain}
            target="_blank"
            rel="noopener noreferrer"
            className="block font-mono text-[11px] text-rose-900 hover:underline truncate"
          >
            {connectedDomain.replace(/^https?:\/\//, '')}
          </a>
          {data && (
            <div className="pt-1 font-mono tabular-nums text-zinc-700">
              {data.products.length} products · {data.orders.length} orders ·{' '}
              {data.customers.length} customers
            </div>
          )}
        </div>
      </aside>

      {/* Mobile Navigation Drawer */}
      {mobileNavOpen && (
        <div
          className="fixed inset-0 z-50 lg:hidden bg-zinc-950/45 flex print:hidden"
          role="dialog"
          aria-modal="true"
          aria-label="Mobile navigation"
        >
          <div className="w-64 bg-white h-full border-r border-stone-200 flex flex-col">
            <div className="px-5 py-4 border-b border-stone-200 flex items-center justify-between">
              <div className="flex items-center gap-2.5 min-w-0">
                <ShopifyingLogo className="w-7 h-7 shrink-0" />
                <div className="min-w-0">
                  <div className="text-base font-bold tracking-tight text-zinc-900 leading-tight">
                    Shopifying
                  </div>
                  <div className="text-[11px] text-stone-500 truncate">
                    {data?.connection.tagline || 'India Beauty Commerce'}
                  </div>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setMobileNavOpen(false)}
                aria-label="Close navigation menu"
                className="p-1.5 text-stone-500 hover:text-zinc-900"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <nav className="flex-1 p-3 space-y-1 overflow-y-auto">
              {NAV_ITEMS.map((item) => {
                const Icon = item.icon;
                const active = activeTab === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => {
                      setActiveTab(item.id);
                      setMobileNavOpen(false);
                    }}
                    className={`w-full flex items-center gap-3 px-3 py-2.5 text-sm font-medium rounded-lg transition-colors whitespace-nowrap ${
                      active
                        ? 'bg-red-50/70 text-zinc-900'
                        : 'text-stone-600 hover:bg-stone-50 hover:text-zinc-900'
                    }`}
                  >
                    <Icon
                      className={`w-4 h-4 shrink-0 ${
                        active ? 'text-red-600' : 'text-stone-400'
                      }`}
                    />
                    <span>{item.label}</span>
                  </button>
                );
              })}
            </nav>
          </div>
        </div>
      )}

      {/* Main Content Shell */}
      <div className="flex-1 lg:pl-64 print:pl-0 flex flex-col min-w-0">
        {/* Top Bar Contract: Breadcrumb Left — Primary Action Right */}
        <header className="sticky top-0 z-30 bg-white/95 backdrop-blur border-b border-stone-200 px-4 sm:px-8 py-3.5 flex items-center justify-between gap-4 print:hidden">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setMobileNavOpen(true)}
              aria-label="Open navigation menu"
              className="lg:hidden p-2 -ml-2 text-zinc-700 hover:bg-stone-100 rounded-lg"
            >
              <Menu className="w-5 h-5" />
            </button>
            <div className="flex items-center gap-2 text-sm min-w-0">
              <span className="text-stone-500 truncate hidden sm:inline">
                {connectedStoreName}
              </span>
              <span className="text-stone-300 hidden sm:inline">/</span>
              <h1 className="font-semibold text-zinc-900 truncate">
                {currentNavLabel}
              </h1>
            </div>
          </div>

          <button
            type="button"
            onClick={() => handleOpenEditor(null)}
            className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium text-white bg-zinc-900 hover:bg-rose-900 rounded-lg transition-colors whitespace-nowrap shrink-0"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>Add Product</span>
          </button>
        </header>

        {bannerMessage && (
          <div
            role="status"
            className="mx-4 sm:mx-8 mt-4 px-4 py-2.5 bg-zinc-900 text-white text-xs font-medium rounded-lg flex items-center justify-between print:hidden"
          >
            <span>{bannerMessage}</span>
            <button
              type="button"
              onClick={() => setBannerMessage(null)}
              aria-label="Dismiss notification"
              className="text-stone-300 hover:text-white ml-4"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        )}

        <main className="flex-1 p-4 sm:p-8 print:p-0 max-w-[1440px] print:max-w-none w-full mx-auto">
          {loading ? (
            <div className="space-y-4">
              <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
                {[1, 2, 3, 4].map((n) => (
                  <div
                    key={n}
                    className="h-24 bg-white border border-stone-200 rounded-lg animate-pulse"
                  />
                ))}
              </div>
              <div className="h-80 bg-white border border-stone-200 rounded-lg animate-pulse" />
            </div>
          ) : loadError || !data ? (
            <div className="bg-white border border-stone-200 rounded-lg p-8 text-center space-y-3">
              <p className="text-sm font-medium text-zinc-900">
                {loadError || 'Unable to load backend data.'}
              </p>
              <button
                type="button"
                onClick={loadBootstrap}
                className="px-4 py-2 text-xs font-medium text-white bg-zinc-900 rounded-lg"
              >
                Retry Connection
              </button>
            </div>
          ) : (
            <>
              {activeTab === 'products' && (
                <ProductsView
                  products={data.products}
                  connectedDomain={connectedDomain}
                  storeName={connectedStoreName}
                  syncStatus={data.connection.syncStatus}
                  lastSyncAt={data.connection.lastSyncAt}
                  selectedIds={selectedIds}
                  onToggleSelect={handleToggleSelect}
                  onSelectAllVisible={handleSelectAllVisible}
                  onOpenEditor={handleOpenEditor}
                  onInlinePriceSave={handleInlinePriceSave}
                  onDeleteProduct={handleDeleteProduct}
                  onOpenInventory={() => setActiveTab('inventory')}
                  onOpenConnectedWebsite={() => setActiveTab('connection')}
                  onSyncWebsite={handleSyncWebsite}
                />
              )}

              {activeTab === 'inventory' && (
                <InventoryView
                  products={data.products}
                  movements={data.inventoryMovements}
                  connectedDomain={connectedDomain}
                  syncStatus={data.connection.syncStatus}
                  onAdjustStock={handleAdjustStock}
                  onUpdateReorderLevel={handleUpdateReorderLevel}
                  onSyncWebsite={handleSyncWebsite}
                  onOpenProducts={() => setActiveTab('products')}
                />
              )}

              {activeTab === 'orders' && (
                <OrdersView
                  orders={data.orders}
                  products={data.products}
                  customers={data.customers}
                  connectedDomain={connectedDomain}
                  storeName={connectedStoreName}
                  syncStatus={data.connection.syncStatus}
                  syncWarning={websiteSyncWarning}
                  firestoreProjectId={websiteFirebaseConfig?.projectId || 'protean-glyph-35v9p'}
                  firestoreDatabaseReady={firestoreDatabaseReady}
                  firebaseUser={firebaseUser}
                  focusOrderId={focusOrderId}
                  onClearFocusOrder={() => setFocusOrderId(null)}
                  onDismissSyncWarning={() => setWebsiteSyncWarning(null)}
                  onUpdateOrderStatus={handleUpdateOrderStatus}
                  onCreateOrder={handleCreateOrder}
                  onImportWebsiteOrders={handleImportWebsiteOrders}
                  onSyncWebsite={handleSyncWebsite}
                  onOpenConnectedWebsite={() => setActiveTab('connection')}
                  onInspectCustomer={(custId, email) => {
                    setFocusCustomerId(custId);
                    setFocusCustomerEmail(email);
                    setActiveTab('customers');
                  }}
                />
              )}

              {activeTab === 'customers' && (
                <CustomersView
                  customers={data.customers}
                  orders={data.orders}
                  connectedDomain={connectedDomain}
                  syncStatus={data.connection.syncStatus}
                  syncWarning={websiteSyncWarning}
                  firestoreProjectId={websiteFirebaseConfig?.projectId || 'protean-glyph-35v9p'}
                  firestoreDatabaseReady={firestoreDatabaseReady}
                  focusCustomerId={focusCustomerId}
                  focusCustomerEmail={focusCustomerEmail}
                  onClearFocusCustomer={() => {
                    setFocusCustomerId(null);
                    setFocusCustomerEmail(null);
                  }}
                  onDismissSyncWarning={() => setWebsiteSyncWarning(null)}
                  onCreateCustomer={handleCreateCustomer}
                  onUpdateCustomer={handleUpdateCustomer}
                  onSyncWebsite={handleSyncWebsite}
                  onOpenConnectedWebsite={() => setActiveTab('connection')}
                  onOpenOrders={() => setActiveTab('orders')}
                  onInspectOrder={(orderId) => {
                    setFocusOrderId(orderId);
                    setActiveTab('orders');
                  }}
                />
              )}

              {activeTab === 'connection' && (
                <StoreConnectionView
                  connection={data.connection}
                  websiteFirebaseConfig={websiteFirebaseConfig}
                  websiteFirebaseError={websiteFirebaseError}
                  firestoreDatabaseReady={firestoreDatabaseReady}
                  websiteUser={websiteUser}
                  websiteSyncing={websiteSyncing}
                  websiteSyncStatus={websiteSyncStatus}
                  websiteSyncWarning={websiteSyncWarning}
                  firebaseUser={firebaseUser}
                  firebaseSyncing={firebaseSyncing}
                  onFirebaseGoogleSignIn={handleFirebaseGoogleSignIn}
                  onFirebaseSignOut={handleFirebaseSignOut}
                  onFirebaseSyncStore={handleFirebaseSyncStore}
                  onRotateWebhookKey={handleRotateWebhookKey}
                  onTestWebhook={handleTestWebhook}
                  onSaveConnection={handleSaveConnection}
                  onVerifyConnection={handleVerifyConnection}
                  onDetectWebsiteFirebase={(forceRefresh = true) =>
                    detectWebsiteFirebaseConfig(data.connection.domain, forceRefresh)
                  }
                  onWebsiteEmailSignIn={handleWebsiteEmailSignIn}
                  onWebsiteGoogleSignIn={handleWebsiteGoogleSignIn}
                  onWebsiteSyncNow={handleWebsiteSyncNow}
                  onWebsiteSignOut={handleWebsiteSignOut}
                />
              )}

              {activeTab === 'database' && (
                <JsonDatabaseView
                  data={data}
                  onRestoreDatabase={handleRestoreDatabase}
                  onRefreshStore={loadBootstrap}
                />
              )}
            </>
          )}
        </main>
      </div>

      <ProductEditorModal
        isOpen={editorOpen}
        product={editingProduct}
        onClose={() => setEditorOpen(false)}
        onSave={handleSaveProduct}
      />
    </div>
  );
}
