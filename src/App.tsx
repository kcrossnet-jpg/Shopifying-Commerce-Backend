import React, { useCallback, useEffect, useState } from 'react';
import {
  Boxes,
  ClipboardList,
  Database,
  Images,
  IndianRupee,
  Menu,
  Package,
  Plus,
  Store,
  Users,
  X,
} from 'lucide-react';
import type {
  OrderStatus,
  Product,
  StoreBootstrapPayload,
  StoreConnection,
} from './types/store';
import type {
  BulkPriceDirection,
  BulkPriceMode,
  BulkPriceRounding,
} from './utils/pricing';
import { ProductsView } from './components/ProductsView';
import { InventoryView } from './components/InventoryView';
import { OrdersView } from './components/OrdersView';
import { CustomersView } from './components/CustomersView';
import { ProductEditorModal } from './components/ProductEditorModal';
import { PriceControlView } from './components/PriceControlView';
import { MediaLibraryView } from './components/MediaLibraryView';
import { StoreConnectionView } from './components/StoreConnectionView';
import { StorefrontView } from './components/StorefrontView';
import { ShopifyingLogo } from './components/ShopifyingLogo';

type AdminTab =
  | 'products'
  | 'inventory'
  | 'orders'
  | 'customers'
  | 'pricing'
  | 'media'
  | 'connection'
  | 'storefront';

const NAV_ITEMS: Array<{
  id: AdminTab;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
}> = [
  { id: 'products', label: 'Products', icon: Package },
  { id: 'inventory', label: 'Inventory', icon: Boxes },
  { id: 'orders', label: 'Orders', icon: ClipboardList },
  { id: 'customers', label: 'Customers', icon: Users },
  { id: 'pricing', label: 'Price Control', icon: IndianRupee },
  { id: 'media', label: 'Media Library', icon: Images },
  { id: 'connection', label: 'Backup & Connect', icon: Database },
  { id: 'storefront', label: 'Live Storefront', icon: Store },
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
  const [storefrontRefresh, setStorefrontRefresh] = useState(0);
  const [bannerMessage, setBannerMessage] = useState<string | null>(null);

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
    setStorefrontRefresh((n) => n + 1);
    showToast(
      existingId
        ? `Saved "${json.product.title}" and synced to KCross India Beauty Store.`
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
    setStorefrontRefresh((n) => n + 1);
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
    setStorefrontRefresh((n) => n + 1);
    showToast(`Deleted "${product.title}" from catalog.`);
  };

  const handleBulkPriceApply = async (
    productIds: string[],
    rule: {
      mode: BulkPriceMode;
      direction: BulkPriceDirection;
      value: number;
      rounding: BulkPriceRounding;
    },
    note: string
  ) => {
    const res = await fetch('/api/products/bulk-price', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ productIds, rule, note }),
    });
    const json = await res.json();
    if (!res.ok) {
      throw new Error(json.error || 'Bulk price update failed.');
    }
    setData(json.db);
    setStorefrontRefresh((n) => n + 1);
    return json.updatedCount as number;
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
    setStorefrontRefresh((n) => n + 1);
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
    setStorefrontRefresh((n) => n + 1);
    showToast(`Order ${json.order.orderNumber} updated to ${status}.`);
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
    setStorefrontRefresh((n) => n + 1);
  };

  const handleRestoreDb = (restoredDb: StoreBootstrapPayload) => {
    setData(restoredDb);
    setStorefrontRefresh((n) => n + 1);
    showToast('Backup snapshot restored successfully.');
  };

  const currentNavLabel =
    NAV_ITEMS.find((item) => item.id === activeTab)?.label || 'Products';

  return (
    <div className="min-h-screen flex bg-[#FAF9F7] text-zinc-900">
      {/* Desktop Sidebar */}
      <aside className="hidden lg:flex lg:w-64 lg:flex-col lg:fixed lg:inset-y-0 bg-white border-r border-stone-200">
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
          {data && data.orders.length > 0 && (
            <div className="pt-1 font-mono tabular-nums text-zinc-700">
              {data.orders.length}{' '}
              {data.orders.length === 1 ? 'store order' : 'store orders'}
            </div>
          )}
        </div>
      </aside>

      {/* Mobile Navigation Drawer */}
      {mobileNavOpen && (
        <div
          className="fixed inset-0 z-50 lg:hidden bg-zinc-950/45 flex"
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
      <div className="flex-1 lg:pl-64 flex flex-col min-w-0">
        {/* Top Bar Contract: Breadcrumb Left — Primary Action Right */}
        <header className="sticky top-0 z-30 bg-white/95 backdrop-blur border-b border-stone-200 px-4 sm:px-8 py-3.5 flex items-center justify-between gap-4">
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
                {data?.connection.storeName || 'KCross India Beauty Store'}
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
            className="mx-4 sm:mx-8 mt-4 px-4 py-2.5 bg-zinc-900 text-white text-xs font-medium rounded-lg flex items-center justify-between"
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

        <main className="flex-1 p-4 sm:p-8 max-w-[1440px] w-full mx-auto">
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
                  selectedIds={selectedIds}
                  onToggleSelect={handleToggleSelect}
                  onSelectAllVisible={handleSelectAllVisible}
                  onOpenEditor={handleOpenEditor}
                  onInlinePriceSave={handleInlinePriceSave}
                  onDeleteProduct={handleDeleteProduct}
                  onOpenBulkPrice={() => setActiveTab('pricing')}
                />
              )}

              {activeTab === 'inventory' && (
                <InventoryView
                  products={data.products}
                  movements={data.inventoryMovements}
                  onAdjustStock={handleAdjustStock}
                  onUpdateReorderLevel={handleUpdateReorderLevel}
                />
              )}

              {activeTab === 'orders' && (
                <OrdersView
                  orders={data.orders}
                  onUpdateOrderStatus={handleUpdateOrderStatus}
                />
              )}

              {activeTab === 'customers' && (
                <CustomersView
                  customers={data.customers}
                  orders={data.orders}
                />
              )}

              {activeTab === 'pricing' && (
                <PriceControlView
                  products={data.products}
                  priceLogs={data.priceLogs}
                  preselectedIds={selectedIds}
                  onApplyBulkPrice={handleBulkPriceApply}
                />
              )}

              {activeTab === 'media' && <MediaLibraryView />}

              {activeTab === 'connection' && (
                <StoreConnectionView
                  connection={data.connection}
                  razorpayConfigured={data.razorpayConfigured}
                  onSaveConnection={handleSaveConnection}
                  onRestoreDb={handleRestoreDb}
                />
              )}

              {activeTab === 'storefront' && (
                <StorefrontView
                  refreshTrigger={storefrontRefresh}
                  onOrderCreated={loadBootstrap}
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
