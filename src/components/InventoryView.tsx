import React, { useMemo, useState } from 'react';
import {
  ArrowDownUp,
  ExternalLink,
  Globe,
  RefreshCw,
  Search,
  X,
} from 'lucide-react';
import type { InventoryMovement, Product, StoreConnection } from '../types/store';

interface InventoryViewProps {
  products: Product[];
  movements: InventoryMovement[];
  connectedDomain: string;
  syncStatus: StoreConnection['syncStatus'];
  onAdjustStock: (
    productId: string,
    change: number,
    reason: string,
    reference?: string
  ) => Promise<void>;
  onUpdateReorderLevel: (productId: string, reorderLevel: number) => Promise<void>;
  onSyncWebsite: (scope: 'inventory') => Promise<void>;
  onOpenProducts: () => void;
  onOpenPriceControl: () => void;
}

const REASONS = [
  { value: 'restock', label: 'Restock / Batch Intake' },
  { value: 'correction', label: 'Stock Count Correction' },
  { value: 'damage', label: 'Damaged / Expired Units' },
  { value: 'return', label: 'Customer Return' },
  { value: 'sample', label: 'Promo / PR Sample' },
];

export const InventoryView: React.FC<InventoryViewProps> = ({
  products,
  movements,
  connectedDomain,
  syncStatus,
  onAdjustStock,
  onUpdateReorderLevel,
  onSyncWebsite,
  onOpenProducts,
  onOpenPriceControl,
}) => {
  const [search, setSearch] = useState('');
  const [lowStockOnly, setLowStockOnly] = useState(false);
  const [reorderDrafts, setReorderDrafts] = useState<Record<string, string>>({});
  const [savingReorderId, setSavingReorderId] = useState<string | null>(null);
  const [adjustTarget, setAdjustTarget] = useState<Product | null>(null);
  const [adjustChange, setAdjustChange] = useState('10');
  const [adjustReason, setAdjustReason] = useState('restock');
  const [adjustRef, setAdjustRef] = useState('');
  const [adjusting, setAdjusting] = useState(false);
  const [syncing, setSyncing] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const summary = useMemo(() => {
    const totalUnits = products.reduce((sum, p) => sum + p.stock, 0);
    const lowStockCount = products.filter(
      (p) => p.stock <= (p.reorderLevel ?? 10)
    ).length;
    const outOfStockCount = products.filter((p) => p.stock === 0).length;
    const inStockActiveCount = products.filter(
      (p) => p.status === 'active' && p.stock > 0
    ).length;
    return {
      totalSkus: products.length,
      totalUnits,
      lowStockCount,
      outOfStockCount,
      inStockActiveCount,
    };
  }, [products]);

  const filteredProducts = useMemo(() => {
    const q = search.trim().toLowerCase();
    return products
      .filter((p) => {
        const reorder = p.reorderLevel ?? 10;
        if (lowStockOnly && p.stock > reorder) return false;
        if (
          q &&
          !p.title.toLowerCase().includes(q) &&
          !p.sku.toLowerCase().includes(q) &&
          !p.category.toLowerCase().includes(q)
        ) {
          return false;
        }
        return true;
      })
      .sort((a, b) => a.stock - b.stock);
  }, [products, search, lowStockOnly]);

  const handleSaveReorder = async (product: Product) => {
    const raw = reorderDrafts[product.id];
    if (raw === undefined) return;
    const parsed = Number(raw);
    if (!Number.isInteger(parsed) || parsed < 0) {
      setError(`Reorder level for ${product.sku} must be 0 or higher.`);
      return;
    }
    setSavingReorderId(product.id);
    setError(null);
    try {
      await onUpdateReorderLevel(product.id, parsed);
      setReorderDrafts((prev) => {
        const next = { ...prev };
        delete next[product.id];
        return next;
      });
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'Failed to update reorder level.'
      );
    } finally {
      setSavingReorderId(null);
    }
  };

  const handleOpenAdjust = (product: Product) => {
    setAdjustTarget(product);
    setAdjustChange('5');
    setAdjustReason('restock');
    setAdjustRef('');
    setError(null);
  };

  const handleSubmitAdjust = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!adjustTarget) return;
    const delta = Number(adjustChange);
    if (!Number.isInteger(delta) || delta === 0) {
      setError('Enter a non-zero whole number (e.g. 5 or -2).');
      return;
    }
    if (adjustTarget.stock + delta < 0) {
      setError(
        `Cannot reduce below 0. Current stock is ${adjustTarget.stock} units.`
      );
      return;
    }
    setAdjusting(true);
    setError(null);
    try {
      await onAdjustStock(
        adjustTarget.id,
        delta,
        adjustReason,
        adjustRef.trim() || undefined
      );
      setAdjustTarget(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Stock adjustment failed.');
    } finally {
      setAdjusting(false);
    }
  };

  const handleSyncStock = async () => {
    setSyncing(true);
    setError(null);
    try {
      await onSyncWebsite('inventory');
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'Failed to sync inventory with storefront.'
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
            {syncStatus === 'connected'
              ? `${summary.inStockActiveCount} SKUs live in stock`
              : 'Sync paused'}
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={onOpenProducts}
            className="px-3 py-1.5 text-xs font-medium text-zinc-700 bg-white border border-stone-200 hover:bg-stone-50 rounded-lg transition-colors whitespace-nowrap"
          >
            Products
          </button>
          <button
            type="button"
            onClick={onOpenPriceControl}
            className="px-3 py-1.5 text-xs font-medium text-zinc-700 bg-white border border-stone-200 hover:bg-stone-50 rounded-lg transition-colors whitespace-nowrap"
          >
            Price Control
          </button>
          <button
            type="button"
            disabled={syncing}
            onClick={handleSyncStock}
            className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-medium text-white bg-rose-900 hover:bg-rose-950 rounded-lg transition-colors disabled:opacity-50 whitespace-nowrap shrink-0"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${syncing ? 'animate-spin' : ''}`} />
            <span>{syncing ? 'Syncing...' : 'Sync Stock to Website'}</span>
          </button>
        </div>
      </div>

      {/* KPI Summary */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-white border border-stone-200 rounded-lg p-4">
          <div className="text-xs font-medium text-stone-500">Tracked SKUs</div>
          <div className="mt-1.5 text-2xl font-semibold text-zinc-900 tabular-nums">
            {summary.totalSkus}
          </div>
          <div className="mt-1 text-xs text-stone-500">Active & draft catalog</div>
        </div>
        <div className="bg-white border border-stone-200 rounded-lg p-4">
          <div className="text-xs font-medium text-stone-500">Total Units On Hand</div>
          <div className="mt-1.5 text-2xl font-semibold text-zinc-900 tabular-nums">
            {summary.totalUnits}
          </div>
          <div className="mt-1 text-xs text-stone-500">Ready for dispatch</div>
        </div>
        <div className="bg-white border border-stone-200 rounded-lg p-4">
          <div className="text-xs font-medium text-stone-500">Low-Stock Alerts</div>
          <div
            className={`mt-1.5 text-2xl font-semibold tabular-nums ${
              summary.lowStockCount > 0 ? 'text-amber-700' : 'text-zinc-900'
            }`}
          >
            {summary.lowStockCount}
          </div>
          <div className="mt-1 text-xs text-stone-500">At or below reorder level</div>
        </div>
        <div className="bg-white border border-stone-200 rounded-lg p-4">
          <div className="text-xs font-medium text-stone-500">Stock Movements</div>
          <div className="mt-1.5 text-2xl font-semibold text-zinc-900 tabular-nums">
            {movements.length}
          </div>
          <div className="mt-1 text-xs text-stone-500">Synced ledger entries</div>
        </div>
      </div>

      {/* Inventory Table */}
      <div className="bg-white border border-stone-200 rounded-lg">
        <div className="p-4 border-b border-stone-200 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
          <div className="flex items-center gap-1 p-1 bg-stone-100 rounded-lg w-fit">
            <button
              type="button"
              onClick={() => setLowStockOnly(false)}
              className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                !lowStockOnly
                  ? 'bg-white text-zinc-900 shadow-sm'
                  : 'text-stone-600 hover:text-zinc-900'
              }`}
            >
              All SKUs ({products.length})
            </button>
            <button
              type="button"
              onClick={() => setLowStockOnly(true)}
              className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                lowStockOnly
                  ? 'bg-white text-zinc-900 shadow-sm'
                  : 'text-stone-600 hover:text-zinc-900'
              }`}
            >
              Low Stock Only ({summary.lowStockCount})
            </button>
          </div>

          <div className="relative sm:w-64">
            <Search className="w-4 h-4 text-stone-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <label htmlFor="inventory-search" className="sr-only">
              Search inventory by SKU or title
            </label>
            <input
              id="inventory-search"
              type="search"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search SKU or product..."
              className="w-full h-9 pl-9 pr-3 text-sm bg-stone-50 border border-stone-200 rounded-lg placeholder:text-stone-400 focus:bg-white focus:outline-none focus:ring-2 focus:ring-rose-900/20"
            />
          </div>
        </div>

        {error && !adjustTarget && (
          <div
            role="alert"
            className="px-4 py-2.5 bg-red-50 border-b border-red-200 text-xs font-medium text-red-800"
          >
            {error}
          </div>
        )}

        {filteredProducts.length === 0 ? (
          <div className="py-14 px-6 text-center text-sm text-stone-500">
            {products.length === 0
              ? 'No products in inventory yet. Add a product first to manage stock levels.'
              : 'No products match the current inventory filter.'}
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-stone-200 bg-stone-50/70 text-[11px] font-semibold uppercase tracking-wider text-stone-500">
                  <th className="py-3 pl-4 pr-3">SKU</th>
                  <th className="py-3 px-3">Product</th>
                  <th className="py-3 px-3 text-right">On Hand</th>
                  <th className="py-3 px-3 text-right">Reorder Level</th>
                  <th className="py-3 px-3">Status</th>
                  <th className="py-3 pl-3 pr-4 text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-stone-100 text-sm">
                {filteredProducts.map((product) => {
                  const reorder = product.reorderLevel ?? 10;
                  const isLow = product.stock <= reorder;
                  const draftVal = reorderDrafts[product.id];
                  const displayReorder =
                    draftVal !== undefined ? draftVal : String(reorder);
                  const reorderDirty =
                    draftVal !== undefined && Number(draftVal) !== reorder;

                  return (
                    <tr
                      key={product.id}
                      className="hover:bg-stone-50/80 transition-colors"
                    >
                      <td className="py-3 pl-4 pr-3 font-mono text-xs tabular-nums text-zinc-700 whitespace-nowrap">
                        {product.sku}
                      </td>
                      <td className="py-3 px-3 min-w-[220px]">
                        <div className="font-medium text-zinc-900 line-clamp-1">
                          {product.title}
                        </div>
                        <div className="text-xs text-stone-500">{product.category}</div>
                      </td>
                      <td className="py-3 px-3 text-right font-mono tabular-nums font-semibold text-zinc-900 whitespace-nowrap">
                        {product.stock}
                      </td>
                      <td className="py-3 px-3 text-right whitespace-nowrap">
                        <div className="inline-flex items-center justify-end gap-1.5">
                          <input
                            type="number"
                            min={0}
                            step={1}
                            aria-label={`Reorder level for ${product.title}`}
                            value={displayReorder}
                            onChange={(e) =>
                              setReorderDrafts((prev) => ({
                                ...prev,
                                [product.id]: e.target.value,
                              }))
                            }
                            className="w-20 h-8 px-2 text-right text-xs font-mono tabular-nums bg-white border border-stone-200 rounded-md focus:outline-none focus:ring-2 focus:ring-rose-900/20"
                          />
                          {reorderDirty && (
                            <button
                              type="button"
                              disabled={savingReorderId === product.id}
                              onClick={() => handleSaveReorder(product)}
                              className="px-2.5 py-1.5 text-xs font-medium text-white bg-zinc-900 hover:bg-zinc-800 rounded-md whitespace-nowrap"
                            >
                              {savingReorderId === product.id ? '...' : 'Save'}
                            </button>
                          )}
                        </div>
                      </td>
                      <td className="py-3 px-3 whitespace-nowrap">
                        <span
                          className={`text-xs font-medium ${
                            product.stock === 0
                              ? 'text-red-700'
                              : isLow
                                ? 'text-amber-700'
                                : 'text-emerald-700'
                          }`}
                        >
                          {product.stock === 0
                            ? 'Out of Stock'
                            : isLow
                              ? 'Low Stock'
                              : 'In Stock'}
                        </span>
                      </td>
                      <td className="py-3 pl-3 pr-4 text-right whitespace-nowrap">
                        <button
                          type="button"
                          onClick={() => handleOpenAdjust(product)}
                          aria-label={`Adjust stock for ${product.title}`}
                          className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-zinc-700 bg-white border border-stone-200 hover:bg-stone-50 rounded-md transition-colors whitespace-nowrap"
                        >
                          <ArrowDownUp className="w-3.5 h-3.5" />
                          <span>Adjust Stock</span>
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

      {/* Stock Movement Ledger */}
      <div className="bg-white border border-stone-200 rounded-lg overflow-hidden">
        <div className="px-5 py-4 border-b border-stone-200 flex items-center justify-between">
          <div>
            <h2 className="text-sm font-semibold text-zinc-900">
              Stock Movement History
            </h2>
            <p className="text-xs text-stone-500">
              Audit trail of restocks, order sales, cancellations, and manual adjustments
            </p>
          </div>
          <span className="text-xs font-mono tabular-nums text-stone-500">
            {movements.length} {movements.length === 1 ? 'entry' : 'entries'}
          </span>
        </div>

        {movements.length === 0 ? (
          <div className="py-10 px-6 text-center text-xs text-stone-500">
            No stock movements recorded yet.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-stone-200 bg-stone-50/70 text-[11px] font-semibold uppercase tracking-wider text-stone-500">
                  <th className="py-2.5 pl-4 pr-3">SKU</th>
                  <th className="py-2.5 px-3">Product</th>
                  <th className="py-2.5 px-3 text-right">Delta</th>
                  <th className="py-2.5 px-3">Reason</th>
                  <th className="py-2.5 px-3">Reference</th>
                  <th className="py-2.5 pl-3 pr-4 text-right">Timestamp</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-stone-100 text-xs">
                {movements.map((mov) => (
                  <tr key={mov.id} className="hover:bg-stone-50/60">
                    <td className="py-2.5 pl-4 pr-3 font-mono tabular-nums text-zinc-700 whitespace-nowrap">
                      {mov.sku}
                    </td>
                    <td className="py-2.5 px-3 font-medium text-zinc-900">
                      {mov.productTitle}
                    </td>
                    <td
                      className={`py-2.5 px-3 text-right font-mono tabular-nums font-semibold whitespace-nowrap ${
                        mov.change > 0 ? 'text-emerald-700' : 'text-rose-800'
                      }`}
                    >
                      {mov.change > 0 ? `+${mov.change}` : mov.change}
                    </td>
                    <td className="py-2.5 px-3 text-stone-700 capitalize whitespace-nowrap">
                      {mov.reason.replace(/_/g, ' ')}
                    </td>
                    <td className="py-2.5 px-3 font-mono text-stone-500 whitespace-nowrap">
                      {mov.reference || '—'}
                    </td>
                    <td className="py-2.5 pl-3 pr-4 text-right font-mono tabular-nums text-stone-500 whitespace-nowrap">
                      {new Date(mov.createdAt).toLocaleString('en-IN', {
                        dateStyle: 'medium',
                        timeStyle: 'short',
                      })}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Adjust Stock Modal */}
      {adjustTarget && (
        <div
          className="fixed inset-0 z-50 bg-zinc-950/45 flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="adjust-stock-title"
        >
          <div className="bg-white border border-stone-200 rounded-xl w-full max-w-md shadow-xl overflow-hidden">
            <div className="px-5 py-4 border-b border-stone-200 flex items-center justify-between">
              <div>
                <h3
                  id="adjust-stock-title"
                  className="text-base font-semibold text-zinc-900"
                >
                  Adjust Stock · {adjustTarget.sku}
                </h3>
                <p className="text-xs text-stone-500 line-clamp-1">
                  {adjustTarget.title} ({adjustTarget.stock} on hand)
                </p>
              </div>
              <button
                type="button"
                onClick={() => setAdjustTarget(null)}
                aria-label="Close stock adjustment modal"
                className="p-1.5 text-stone-500 hover:text-zinc-900 rounded-lg"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleSubmitAdjust} className="p-5 space-y-4">
              {error && (
                <div
                  role="alert"
                  className="p-2.5 bg-red-50 border border-red-200 rounded-lg text-xs text-red-800"
                >
                  {error}
                </div>
              )}

              <div>
                <label
                  htmlFor="adjust-change"
                  className="block text-xs font-medium text-zinc-800 mb-1.5"
                >
                  Quantity Change (+ to add, - to deduct)
                </label>
                <div className="flex items-center gap-2">
                  <input
                    id="adjust-change"
                    type="number"
                    step={1}
                    required
                    value={adjustChange}
                    onChange={(e) => setAdjustChange(e.target.value)}
                    className="flex-1 h-10 px-3 text-sm font-mono tabular-nums border border-stone-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-rose-900/20"
                  />
                  {[-1, 5, 10, 25].map((preset) => (
                    <button
                      key={preset}
                      type="button"
                      onClick={() => setAdjustChange(String(preset))}
                      className="px-2.5 h-10 text-xs font-mono tabular-nums bg-stone-100 hover:bg-stone-200 text-zinc-800 rounded-lg"
                    >
                      {preset > 0 ? `+${preset}` : preset}
                    </button>
                  ))}
                </div>
              </div>

              <div>
                <label
                  htmlFor="adjust-reason"
                  className="block text-xs font-medium text-zinc-800 mb-1.5"
                >
                  Movement Reason
                </label>
                <select
                  id="adjust-reason"
                  value={adjustReason}
                  onChange={(e) => setAdjustReason(e.target.value)}
                  className="w-full h-10 px-3 text-sm bg-white border border-stone-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-rose-900/20"
                >
                  {REASONS.map((r) => (
                    <option key={r.value} value={r.value}>
                      {r.label}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label
                  htmlFor="adjust-ref"
                  className="block text-xs font-medium text-zinc-800 mb-1.5"
                >
                  Batch / Reference (optional)
                </label>
                <input
                  id="adjust-ref"
                  type="text"
                  value={adjustRef}
                  onChange={(e) => setAdjustRef(e.target.value)}
                  placeholder="e.g. BATCH-AYU-22 or PO-108"
                  className="w-full h-10 px-3 text-sm font-mono border border-stone-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-rose-900/20"
                />
              </div>

              <div className="pt-2 flex items-center justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setAdjustTarget(null)}
                  className="px-4 py-2 text-xs font-medium text-zinc-700 bg-white border border-stone-200 hover:bg-stone-50 rounded-lg"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={adjusting}
                  className="px-4 py-2 text-xs font-medium text-white bg-rose-900 hover:bg-rose-950 rounded-lg disabled:opacity-50"
                >
                  {adjusting ? 'Updating...' : 'Apply Adjustment'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
