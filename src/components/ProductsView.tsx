import React, { useMemo, useState } from 'react';
import {
  Check,
  ExternalLink,
  Globe,
  Pencil,
  Plus,
  RefreshCw,
  Search,
  SlidersHorizontal,
  Trash2,
} from 'lucide-react';
import type { Product, ProductStatus, StoreConnection } from '../types/store';
import {
  calculateDiscountPercent,
  calculateMargin,
  formatINR,
  getPrimaryImage,
} from '../utils/pricing';
import { ProductImage } from './ProductImage';

interface ProductsViewProps {
  products: Product[];
  connectedDomain: string;
  storeName: string;
  syncStatus: StoreConnection['syncStatus'];
  lastSyncAt: string;
  selectedIds: string[];
  onToggleSelect: (id: string) => void;
  onSelectAllVisible: (ids: string[], checked: boolean) => void;
  onOpenEditor: (product: Product | null) => void;
  onInlinePriceSave: (
    product: Product,
    nextPrice: number,
    nextCompareAt: number | null
  ) => Promise<void>;
  onDeleteProduct: (product: Product) => Promise<void>;
  onOpenBulkPrice: () => void;
  onOpenInventory: () => void;
  onOpenConnectedWebsite: () => void;
  onSyncWebsite: (scope: 'products') => Promise<void>;
}

interface InlineDraft {
  price: string;
  compareAt: string;
}

export const ProductsView: React.FC<ProductsViewProps> = ({
  products,
  connectedDomain,
  storeName,
  syncStatus,
  lastSyncAt,
  selectedIds,
  onToggleSelect,
  onSelectAllVisible,
  onOpenEditor,
  onInlinePriceSave,
  onDeleteProduct,
  onOpenBulkPrice,
  onOpenInventory,
  onOpenConnectedWebsite,
  onSyncWebsite,
}) => {
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<'all' | ProductStatus>('all');
  const [categoryFilter, setCategoryFilter] = useState<string>('All');
  const [drafts, setDrafts] = useState<Record<string, InlineDraft>>({});
  const [savingId, setSavingId] = useState<string | null>(null);
  const [syncing, setSyncing] = useState(false);
  const [inlineError, setInlineError] = useState<string | null>(null);

  const categories = useMemo(() => {
    const unique = Array.from(new Set(products.map((p) => p.category))).sort();
    return ['All', ...unique];
  }, [products]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return products.filter((p) => {
      if (statusFilter !== 'all' && p.status !== statusFilter) return false;
      if (categoryFilter !== 'All' && p.category !== categoryFilter) return false;
      if (
        q &&
        !p.title.toLowerCase().includes(q) &&
        !p.sku.toLowerCase().includes(q) &&
        !p.category.toLowerCase().includes(q)
      ) {
        return false;
      }
      return true;
    });
  }, [products, search, statusFilter, categoryFilter]);

  const metrics = useMemo(() => {
    const active = products.filter((p) => p.status === 'active');
    const margins = products
      .map((p) => calculateMargin(p.price, p.costPerItem).marginPct)
      .filter((m): m is number => m !== null);
    const avgMargin =
      margins.length > 0
        ? Math.round((margins.reduce((a, b) => a + b, 0) / margins.length) * 10) / 10
        : 0;
    const totalInventoryValue = products.reduce((sum, p) => sum + p.price * p.stock, 0);
    return {
      totalCount: products.length,
      activeCount: active.length,
      avgMargin,
      totalInventoryValue,
    };
  }, [products]);

  const allVisibleSelected =
    filtered.length > 0 && filtered.every((p) => selectedIds.includes(p.id));

  const updateDraft = (product: Product, field: 'price' | 'compareAt', value: string) => {
    setInlineError(null);
    setDrafts((prev) => {
      const current = prev[product.id] ?? {
        price: String(product.price),
        compareAt: product.compareAtPrice !== null ? String(product.compareAtPrice) : '',
      };
      return {
        ...prev,
        [product.id]: {
          ...current,
          [field]: value,
        },
      };
    });
  };

  const handleSaveRow = async (product: Product) => {
    const draft = drafts[product.id];
    if (!draft) return;
    const parsedPrice = Number(draft.price);
    const parsedCompareAt =
      draft.compareAt.trim() === '' ? null : Number(draft.compareAt);

    if (!Number.isFinite(parsedPrice) || parsedPrice <= 0) {
      setInlineError(`Price for ${product.sku} must be greater than ₹0.`);
      return;
    }
    if (
      parsedCompareAt !== null &&
      (!Number.isFinite(parsedCompareAt) || parsedCompareAt < 0)
    ) {
      setInlineError(`Compare-at MRP for ${product.sku} cannot be negative.`);
      return;
    }

    setSavingId(product.id);
    setInlineError(null);
    try {
      await onInlinePriceSave(product, parsedPrice, parsedCompareAt);
      setDrafts((prev) => {
        const next = { ...prev };
        delete next[product.id];
        return next;
      });
    } catch (err) {
      setInlineError(err instanceof Error ? err.message : 'Failed to save price.');
    } finally {
      setSavingId(null);
    }
  };

  const handleSyncCatalog = async () => {
    setSyncing(true);
    setInlineError(null);
    try {
      await onSyncWebsite('products');
    } catch (err) {
      setInlineError(
        err instanceof Error ? err.message : 'Failed to sync catalog with storefront.'
      );
    } finally {
      setSyncing(false);
    }
  };

  return (
    <div className="space-y-6">
      {/* Connected Website Link Bar */}
      <div className="bg-white border border-stone-200 rounded-lg px-4 py-3 flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2.5 text-xs min-w-0">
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
            {syncStatus === 'connected' ? 'Catalog sync active' : 'Sync paused'}
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={onOpenInventory}
            className="px-3 py-1.5 text-xs font-medium text-zinc-700 bg-white border border-stone-200 hover:bg-stone-50 rounded-lg transition-colors whitespace-nowrap"
          >
            Inventory
          </button>
          <button
            type="button"
            onClick={onOpenBulkPrice}
            className="px-3 py-1.5 text-xs font-medium text-zinc-700 bg-white border border-stone-200 hover:bg-stone-50 rounded-lg transition-colors whitespace-nowrap"
          >
            Price Control
          </button>
          <button
            type="button"
            disabled={syncing}
            onClick={handleSyncCatalog}
            className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-medium text-white bg-rose-900 hover:bg-rose-950 rounded-lg transition-colors disabled:opacity-50 whitespace-nowrap shrink-0"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${syncing ? 'animate-spin' : ''}`} />
            <span>{syncing ? 'Syncing...' : 'Sync to Website'}</span>
          </button>
        </div>
      </div>

      {/* KPI Overview Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-white border border-stone-200 rounded-lg p-4">
          <div className="text-xs font-medium text-stone-500">Total Products</div>
          <div className="mt-1.5 text-2xl font-semibold text-zinc-900 tabular-nums">
            {metrics.totalCount}
          </div>
          <div className="mt-1 text-xs text-stone-500 tabular-nums">
            {metrics.activeCount} live on storefront
          </div>
        </div>
        <div className="bg-white border border-stone-200 rounded-lg p-4">
          <div className="text-xs font-medium text-stone-500">Average Margin</div>
          <div className="mt-1.5 text-2xl font-semibold text-zinc-900 tabular-nums">
            {metrics.avgMargin}%
          </div>
          <div className="mt-1 text-xs text-stone-500">Across costed SKUs</div>
        </div>
        <div className="bg-white border border-stone-200 rounded-lg p-4">
          <div className="text-xs font-medium text-stone-500">Stock Retail Value</div>
          <div className="mt-1.5 text-2xl font-semibold text-zinc-900 tabular-nums">
            {formatINR(metrics.totalInventoryValue)}
          </div>
          <div className="mt-1 text-xs text-stone-500">INR tax-inclusive</div>
        </div>
        <div className="bg-white border border-stone-200 rounded-lg p-4">
          <div className="text-xs font-medium text-stone-500">Connected Website</div>
          <button
            type="button"
            onClick={onOpenConnectedWebsite}
            className="mt-1.5 text-base font-semibold text-zinc-900 hover:text-rose-900 truncate block text-left w-full"
          >
            {storeName}
          </button>
          <div className="mt-1 text-xs font-mono text-stone-500 truncate">
            {connectedDomain.replace(/^https?:\/\//, '')} ·{' '}
            {new Date(lastSyncAt).toLocaleTimeString('en-IN', {
              hour: '2-digit',
              minute: '2-digit',
            })}
          </div>
        </div>
      </div>

      {/* Filter & Bulk Action Toolbar */}
      <div className="bg-white border border-stone-200 rounded-lg">
        <div className="p-4 border-b border-stone-200 flex flex-col lg:flex-row lg:items-center lg:justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2">
            <div className="flex items-center gap-1 p-1 bg-stone-100 rounded-lg">
              {(['all', 'active', 'draft', 'archived'] as const).map((status) => (
                <button
                  key={status}
                  type="button"
                  onClick={() => setStatusFilter(status)}
                  className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                    statusFilter === status
                      ? 'bg-white text-zinc-900 shadow-sm'
                      : 'text-stone-600 hover:text-zinc-900'
                  }`}
                >
                  {status === 'all'
                    ? 'All'
                    : status.charAt(0).toUpperCase() + status.slice(1)}
                </button>
              ))}
            </div>

            <div className="flex items-center gap-2">
              <label htmlFor="category-filter" className="sr-only">
                Filter by category
              </label>
              <select
                id="category-filter"
                value={categoryFilter}
                onChange={(e) => setCategoryFilter(e.target.value)}
                className="h-9 px-3 text-xs font-medium bg-white border border-stone-200 rounded-lg text-zinc-800 focus:outline-none focus:ring-2 focus:ring-rose-900/20"
              >
                {categories.map((cat) => (
                  <option key={cat} value={cat}>
                    {cat === 'All' ? 'All Categories' : cat}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-3">
            <div className="relative flex-1 sm:w-64">
              <Search className="w-4 h-4 text-stone-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <label htmlFor="catalog-search" className="sr-only">
                Search products by title or SKU
              </label>
              <input
                id="catalog-search"
                type="search"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search title, SKU, or category..."
                className="w-full h-9 pl-9 pr-3 text-sm bg-stone-50 border border-stone-200 rounded-lg placeholder:text-stone-400 focus:bg-white focus:outline-none focus:ring-2 focus:ring-rose-900/20 focus:border-rose-900"
              />
            </div>

            {selectedIds.length > 0 && (
              <button
                type="button"
                onClick={onOpenBulkPrice}
                className="inline-flex items-center gap-2 px-3.5 py-2 text-xs font-medium text-white bg-rose-900 hover:bg-rose-950 rounded-lg transition-colors whitespace-nowrap shrink-0"
              >
                <SlidersHorizontal className="w-3.5 h-3.5" />
                <span>Bulk Price Control ({selectedIds.length})</span>
              </button>
            )}
          </div>
        </div>

        {inlineError && (
          <div
            role="alert"
            className="px-4 py-2.5 bg-red-50 border-b border-red-200 text-xs font-medium text-red-800"
          >
            {inlineError}
          </div>
        )}

        {/* Product Table */}
        {filtered.length === 0 ? (
          <div className="py-16 px-6 text-center">
            <p className="text-sm font-medium text-zinc-900">
              {products.length === 0
                ? 'No products in your catalog yet.'
                : 'No products match the current filters.'}
            </p>
            <p className="mt-1 text-xs text-stone-500">
              {products.length === 0
                ? `Add your first product to sync images, stock, and INR prices with ${connectedDomain}.`
                : `Adjust your search or add a new beauty product to ${storeName}.`}
            </p>
            <button
              type="button"
              onClick={() => onOpenEditor(null)}
              className="mt-4 inline-flex items-center gap-2 px-4 py-2 text-xs font-medium text-white bg-zinc-900 hover:bg-zinc-800 rounded-lg transition-colors whitespace-nowrap"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>Add Product</span>
            </button>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-stone-200 bg-stone-50/70 text-[11px] font-semibold uppercase tracking-wider text-stone-500">
                  <th className="py-3 pl-4 pr-2 w-10">
                    <input
                      type="checkbox"
                      aria-label="Select all visible products"
                      checked={allVisibleSelected}
                      onChange={(e) =>
                        onSelectAllVisible(
                          filtered.map((p) => p.id),
                          e.target.checked
                        )
                      }
                      className="rounded border-stone-300 text-rose-900 focus:ring-rose-900"
                    />
                  </th>
                  <th className="py-3 px-3">Product</th>
                  <th className="py-3 px-3">Status</th>
                  <th className="py-3 px-3 text-right">Stock</th>
                  <th className="py-3 px-3 text-right">Selling Price (₹)</th>
                  <th className="py-3 px-3 text-right">Compare-at MRP (₹)</th>
                  <th className="py-3 px-3 text-right">Margin</th>
                  <th className="py-3 pl-3 pr-4 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-stone-100 text-sm">
                {filtered.map((product) => {
                  const primary = getPrimaryImage(product.images);
                  const draft = drafts[product.id];
                  const displayPrice = draft ? draft.price : String(product.price);
                  const displayCompareAt = draft
                    ? draft.compareAt
                    : product.compareAtPrice !== null
                      ? String(product.compareAtPrice)
                      : '';
                  const numericPrice = Number(displayPrice) || product.price;
                  const numericCompare =
                    displayCompareAt.trim() === '' ? null : Number(displayCompareAt);
                  const { marginPct } = calculateMargin(numericPrice, product.costPerItem);
                  const discountPct = calculateDiscountPercent(numericPrice, numericCompare);

                  const isDirty =
                    draft !== undefined &&
                    (Number(draft.price) !== product.price ||
                      (draft.compareAt.trim() === ''
                        ? null
                        : Number(draft.compareAt)) !== product.compareAtPrice);

                  return (
                    <tr
                      key={product.id}
                      className="hover:bg-stone-50/80 transition-colors group"
                    >
                      <td className="py-3 pl-4 pr-2 align-middle">
                        <input
                          type="checkbox"
                          aria-label={`Select ${product.title}`}
                          checked={selectedIds.includes(product.id)}
                          onChange={() => onToggleSelect(product.id)}
                          className="rounded border-stone-300 text-rose-900 focus:ring-rose-900"
                        />
                      </td>
                      <td className="py-3 px-3 align-middle min-w-[260px]">
                        <div className="flex items-center gap-3">
                          <div className="w-12 h-12 rounded-md border border-stone-200 overflow-hidden shrink-0 bg-stone-100">
                            <ProductImage
                              src={primary?.url}
                              alt={primary?.alt || product.title}
                              fallbackLabel={product.sku}
                            />
                          </div>
                          <div className="min-w-0">
                            <button
                              type="button"
                              onClick={() => onOpenEditor(product)}
                              className="font-medium text-zinc-900 hover:text-rose-900 text-left line-clamp-1 transition-colors"
                            >
                              {product.title}
                            </button>
                            <div className="mt-0.5 flex items-center gap-1.5 text-xs text-stone-500">
                              <span className="font-mono tabular-nums">{product.sku}</span>
                              <span aria-hidden="true">·</span>
                              <span>{product.category}</span>
                              <span aria-hidden="true">·</span>
                              <span className="tabular-nums">
                                {product.images.length}{' '}
                                {product.images.length === 1 ? 'image' : 'images'}
                              </span>
                            </div>
                          </div>
                        </div>
                      </td>
                      <td className="py-3 px-3 align-middle whitespace-nowrap">
                        <span
                          className={`text-xs font-medium ${
                            product.status === 'active'
                              ? 'text-emerald-700'
                              : product.status === 'draft'
                                ? 'text-amber-700'
                                : 'text-stone-500'
                          }`}
                        >
                          {product.status === 'active'
                            ? 'Active'
                            : product.status === 'draft'
                              ? 'Draft'
                              : 'Archived'}
                        </span>
                      </td>
                      <td className="py-3 px-3 align-middle text-right font-mono text-xs tabular-nums text-zinc-700 whitespace-nowrap">
                        {product.stock} in stock
                      </td>
                      <td className="py-3 px-3 align-top text-right whitespace-nowrap">
                        <div className="pt-1.5 inline-flex items-center justify-end gap-1">
                          <span className="text-xs text-stone-400 font-mono">₹</span>
                          <input
                            type="number"
                            min={1}
                            step="1"
                            aria-label={`Selling price for ${product.title}`}
                            value={displayPrice}
                            onChange={(e) =>
                              updateDraft(product, 'price', e.target.value)
                            }
                            className="w-24 h-8 px-2 text-right text-sm font-mono tabular-nums bg-white border border-stone-200 rounded-md focus:outline-none focus:ring-2 focus:ring-rose-900/20 focus:border-rose-900"
                          />
                        </div>
                      </td>
                      <td className="py-3 px-3 align-top text-right whitespace-nowrap">
                        <div className="pt-1.5 inline-flex items-center justify-end gap-1.5">
                          <span className="text-xs text-stone-400 font-mono">₹</span>
                          <input
                            type="number"
                            min={0}
                            step="1"
                            placeholder="—"
                            aria-label={`Compare-at price for ${product.title}`}
                            value={displayCompareAt}
                            onChange={(e) =>
                              updateDraft(product, 'compareAt', e.target.value)
                            }
                            className="w-24 h-8 px-2 text-right text-sm font-mono tabular-nums bg-white border border-stone-200 rounded-md focus:outline-none focus:ring-2 focus:ring-rose-900/20 focus:border-rose-900"
                          />
                        </div>
                        {discountPct !== null && (
                          <div className="mt-1 text-[11px] font-medium text-rose-800 tabular-nums">
                            {discountPct}% off MRP
                          </div>
                        )}
                      </td>
                      <td className="py-3 px-3 align-middle text-right font-mono text-xs tabular-nums text-zinc-700 whitespace-nowrap">
                        {marginPct !== null ? `${marginPct}%` : '—'}
                      </td>
                      <td className="py-3 pl-3 pr-4 align-middle text-right whitespace-nowrap">
                        <div className="inline-flex items-center justify-end gap-1.5">
                          {isDirty && (
                            <button
                              type="button"
                              disabled={savingId === product.id}
                              onClick={() => handleSaveRow(product)}
                              aria-label={`Save price for ${product.title}`}
                              className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-white bg-rose-900 hover:bg-rose-950 rounded-md transition-colors disabled:opacity-50"
                            >
                              <Check className="w-3.5 h-3.5" />
                              <span>{savingId === product.id ? 'Saving...' : 'Save'}</span>
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() => onOpenEditor(product)}
                            aria-label={`Edit ${product.title}`}
                            className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-zinc-700 bg-white border border-stone-200 hover:bg-stone-50 rounded-md transition-colors"
                          >
                            <Pencil className="w-3.5 h-3.5" />
                            <span>Edit</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => onDeleteProduct(product)}
                            aria-label={`Delete ${product.title}`}
                            className="p-1.5 text-stone-400 hover:text-red-700 hover:bg-red-50 rounded-md transition-colors"
                          >
                            <Trash2 className="w-4 h-4" />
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
    </div>
  );
};
