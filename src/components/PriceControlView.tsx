import React, { useMemo, useState } from 'react';
import {
  ArrowDownRight,
  ArrowUpRight,
  CheckCircle2,
  ExternalLink,
  Globe,
  RefreshCw,
} from 'lucide-react';
import type { PriceChangeLog, Product, StoreConnection } from '../types/store';
import {
  applyBulkPriceRule,
  calculateMargin,
  formatINR,
  type BulkPriceDirection,
  type BulkPriceMode,
  type BulkPriceRounding,
} from '../utils/pricing';

interface PriceControlViewProps {
  products: Product[];
  priceLogs: PriceChangeLog[];
  preselectedIds: string[];
  connectedDomain: string;
  storeName: string;
  syncStatus: StoreConnection['syncStatus'];
  onApplyBulkPrice: (
    productIds: string[],
    rule: {
      mode: BulkPriceMode;
      direction: BulkPriceDirection;
      value: number;
      rounding: BulkPriceRounding;
    },
    note: string
  ) => Promise<number>;
  onSyncWebsite: (scope: 'pricing') => Promise<void>;
  onOpenProducts: () => void;
  onOpenInventory: () => void;
}

export const PriceControlView: React.FC<PriceControlViewProps> = ({
  products,
  priceLogs,
  preselectedIds,
  connectedDomain,
  storeName,
  syncStatus,
  onApplyBulkPrice,
  onSyncWebsite,
  onOpenProducts,
  onOpenInventory,
}) => {
  const [scope, setScope] = useState<'all_active' | 'category' | 'selected'>(
    preselectedIds.length > 0 ? 'selected' : 'all_active'
  );
  const [selectedCategory, setSelectedCategory] = useState<string>(
    products[0]?.category || 'Serums & Elixirs'
  );
  const [mode, setMode] = useState<BulkPriceMode>('percent');
  const [direction, setDirection] = useState<BulkPriceDirection>('decrease');
  const [value, setValue] = useState<string>('10');
  const [rounding, setRounding] = useState<BulkPriceRounding>('ending_99');
  const [note, setNote] = useState<string>('Seasonal beauty store price calibration');
  const [applying, setApplying] = useState(false);
  const [syncing, setSyncing] = useState(false);
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; text: string } | null>(
    null
  );

  const categories = useMemo(
    () => Array.from(new Set(products.map((p) => p.category))).sort(),
    [products]
  );

  const targetProducts = useMemo(() => {
    if (scope === 'selected') {
      return products.filter((p) => preselectedIds.includes(p.id));
    }
    if (scope === 'category') {
      return products.filter((p) => p.category === selectedCategory);
    }
    return products.filter((p) => p.status === 'active');
  }, [products, scope, preselectedIds, selectedCategory]);

  const numericValue = Number(value);
  const isValidValue = Number.isFinite(numericValue) && numericValue >= 0;

  const previewRows = useMemo(() => {
    const rule = {
      mode,
      direction,
      value: isValidValue ? numericValue : 0,
      rounding,
    };
    return targetProducts.map((p) => {
      const nextPrice = applyBulkPriceRule(p.price, rule);
      const { marginPct } = calculateMargin(nextPrice, p.costPerItem);
      const diff = nextPrice - p.price;
      return {
        product: p,
        nextPrice,
        diff,
        marginPct,
      };
    });
  }, [targetProducts, mode, direction, isValidValue, numericValue, rounding]);

  const changedCount = previewRows.filter((r) => r.diff !== 0).length;

  const handleApply = async (e: React.FormEvent) => {
    e.preventDefault();
    if (targetProducts.length === 0) {
      setFeedback({ type: 'error', text: 'No products match the selected scope.' });
      return;
    }
    if (!isValidValue) {
      setFeedback({ type: 'error', text: 'Enter a valid adjustment amount.' });
      return;
    }

    setApplying(true);
    setFeedback(null);
    try {
      const updated = await onApplyBulkPrice(
        targetProducts.map((p) => p.id),
        { mode, direction, value: numericValue, rounding },
        note
      );
      setFeedback({
        type: 'success',
        text: `Updated prices for ${updated} ${updated === 1 ? 'product' : 'products'} and synced to ${storeName} (${connectedDomain}).`,
      });
    } catch (err) {
      setFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'Bulk price update failed.',
      });
    } finally {
      setApplying(false);
    }
  };

  const handleSyncPrices = async () => {
    setSyncing(true);
    setFeedback(null);
    try {
      await onSyncWebsite('pricing');
      setFeedback({
        type: 'success',
        text: `Synced active INR prices with ${connectedDomain}.`,
      });
    } catch (err) {
      setFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'Failed to sync pricing with storefront.',
      });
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
            {syncStatus === 'connected' ? 'INR pricing synced' : 'Sync paused'}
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
            onClick={onOpenInventory}
            className="px-3 py-1.5 text-xs font-medium text-zinc-700 bg-white border border-stone-200 hover:bg-stone-50 rounded-lg transition-colors whitespace-nowrap"
          >
            Inventory
          </button>
          <button
            type="button"
            disabled={syncing}
            onClick={handleSyncPrices}
            className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-medium text-white bg-rose-900 hover:bg-rose-950 rounded-lg transition-colors disabled:opacity-50 whitespace-nowrap shrink-0"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${syncing ? 'animate-spin' : ''}`} />
            <span>{syncing ? 'Syncing...' : 'Sync Prices to Website'}</span>
          </button>
        </div>
      </div>

      <div className="grid grid-cols-1 xl:grid-cols-5 gap-6">
        {/* Rule Builder */}
        <form
          onSubmit={handleApply}
          className="xl:col-span-2 bg-white border border-stone-200 rounded-lg p-5 space-y-4"
        >
          <div>
            <h2 className="text-base font-semibold text-zinc-900">
              Bulk Price Control Engine
            </h2>
            <p className="mt-0.5 text-xs text-stone-500">
              Adjust catalog pricing with psychological INR rounding and instant preview
            </p>
          </div>

          {feedback && (
            <div
              role="status"
              className={`p-3 rounded-lg border text-xs font-medium flex items-start gap-2 ${
                feedback.type === 'success'
                  ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
                  : 'bg-red-50 border-red-200 text-red-800'
              }`}
            >
              <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" />
              <span>{feedback.text}</span>
            </div>
          )}

          <div>
            <label
              htmlFor="bulk-scope"
              className="block text-xs font-medium text-zinc-800 mb-1.5"
            >
              Target Products
            </label>
            <select
              id="bulk-scope"
              value={scope}
              onChange={(e) =>
                setScope(e.target.value as 'all_active' | 'category' | 'selected')
              }
              className="w-full h-10 px-3 text-sm bg-white border border-stone-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-rose-900/20"
            >
              <option value="all_active">
                All Active Products ({products.filter((p) => p.status === 'active').length})
              </option>
              <option value="category">By Category</option>
              <option value="selected">
                Selected in Catalog ({preselectedIds.length})
              </option>
            </select>
          </div>

          {scope === 'category' && (
            <div>
              <label
                htmlFor="bulk-category"
                className="block text-xs font-medium text-zinc-800 mb-1.5"
              >
                Category
              </label>
              <select
                id="bulk-category"
                value={selectedCategory}
                onChange={(e) => setSelectedCategory(e.target.value)}
                className="w-full h-10 px-3 text-sm bg-white border border-stone-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-rose-900/20"
              >
                {categories.map((cat) => (
                  <option key={cat} value={cat}>
                    {cat}
                  </option>
                ))}
              </select>
            </div>
          )}

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label
                htmlFor="bulk-mode"
                className="block text-xs font-medium text-zinc-800 mb-1.5"
              >
                Adjustment Type
              </label>
              <select
                id="bulk-mode"
                value={mode}
                onChange={(e) => setMode(e.target.value as BulkPriceMode)}
                className="w-full h-10 px-3 text-sm bg-white border border-stone-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-rose-900/20"
              >
                <option value="percent">Percentage (%)</option>
                <option value="fixed">Fixed Amount (₹)</option>
                <option value="set">Set Exact Price (₹)</option>
              </select>
            </div>
            <div>
              <label
                htmlFor="bulk-direction"
                className="block text-xs font-medium text-zinc-800 mb-1.5"
              >
                Direction
              </label>
              <select
                id="bulk-direction"
                disabled={mode === 'set'}
                value={direction}
                onChange={(e) => setDirection(e.target.value as BulkPriceDirection)}
                className="w-full h-10 px-3 text-sm bg-white border border-stone-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-rose-900/20 disabled:opacity-50"
              >
                <option value="decrease">Decrease (Discount)</option>
                <option value="increase">Increase (Markup)</option>
              </select>
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label
                htmlFor="bulk-value"
                className="block text-xs font-medium text-zinc-800 mb-1.5"
              >
                {mode === 'percent' ? 'Percentage (%)' : 'Amount (₹ INR)'}
              </label>
              <input
                id="bulk-value"
                type="number"
                min={0}
                step="1"
                required
                value={value}
                onChange={(e) => setValue(e.target.value)}
                className="w-full h-10 px-3 text-sm font-mono tabular-nums bg-white border border-stone-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-rose-900/20"
              />
            </div>
            <div>
              <label
                htmlFor="bulk-rounding"
                className="block text-xs font-medium text-zinc-800 mb-1.5"
              >
                INR Rounding
              </label>
              <select
                id="bulk-rounding"
                value={rounding}
                onChange={(e) => setRounding(e.target.value as BulkPriceRounding)}
                className="w-full h-10 px-3 text-sm bg-white border border-stone-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-rose-900/20"
              >
                <option value="ending_99">End in 99 (₹1,299)</option>
                <option value="ending_95">End in 95 (₹1,295)</option>
                <option value="nearest_10">Nearest ₹10</option>
                <option value="none">Exact Rupee</option>
              </select>
            </div>
          </div>

          <div>
            <label
              htmlFor="bulk-note"
              className="block text-xs font-medium text-zinc-800 mb-1.5"
            >
              Audit Log Note
            </label>
            <input
              id="bulk-note"
              type="text"
              value={note}
              onChange={(e) => setNote(e.target.value)}
              placeholder="e.g. Diwali beauty sale 10% markdown"
              className="w-full h-10 px-3 text-sm bg-white border border-stone-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-rose-900/20"
            />
          </div>

          <button
            type="submit"
            disabled={applying || changedCount === 0}
            className="w-full py-2.5 px-4 text-xs font-medium text-white bg-rose-900 hover:bg-rose-950 rounded-lg transition-colors disabled:opacity-50"
          >
            {applying
              ? 'Applying Price Update...'
              : `Apply to ${changedCount} ${changedCount === 1 ? 'Product' : 'Products'}`}
          </button>
        </form>

        {/* Live Preview Table */}
        <div className="xl:col-span-3 bg-white border border-stone-200 rounded-lg overflow-hidden flex flex-col">
          <div className="px-5 py-4 border-b border-stone-200 flex items-center justify-between gap-4">
            <div>
              <h3 className="text-sm font-semibold text-zinc-900">
                Live Price Change Preview
              </h3>
              <p className="text-xs text-stone-500">
                Review calculated prices and margins before pushing to {storeName} ({connectedDomain})
              </p>
            </div>
            <span className="text-xs font-mono tabular-nums text-stone-500 whitespace-nowrap">
              {previewRows.length} SKUs targeted
            </span>
          </div>

          {previewRows.length === 0 ? (
            <div className="p-10 text-center text-xs text-stone-500">
              Select products in the catalog or switch target scope to preview price updates.
            </div>
          ) : (
            <div className="overflow-x-auto flex-1">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-stone-200 bg-stone-50/70 text-[11px] font-semibold uppercase tracking-wider text-stone-500">
                    <th className="py-2.5 px-4">Product</th>
                    <th className="py-2.5 px-3 text-right">Current</th>
                    <th className="py-2.5 px-3 text-right">New Price</th>
                    <th className="py-2.5 px-3 text-right">Change</th>
                    <th className="py-2.5 px-4 text-right">New Margin</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-stone-100 text-sm">
                  {previewRows.map(({ product, nextPrice, diff, marginPct }) => (
                    <tr key={product.id} className="hover:bg-stone-50/70">
                      <td className="py-2.5 px-4">
                        <div className="font-medium text-zinc-900 line-clamp-1">
                          {product.title}
                        </div>
                        <div className="text-xs font-mono text-stone-500">
                          {product.sku}
                        </div>
                      </td>
                      <td className="py-2.5 px-3 text-right font-mono text-xs tabular-nums text-stone-500">
                        {formatINR(product.price)}
                      </td>
                      <td className="py-2.5 px-3 text-right font-mono text-sm font-semibold tabular-nums text-zinc-900">
                        {formatINR(nextPrice)}
                      </td>
                      <td className="py-2.5 px-3 text-right font-mono text-xs tabular-nums whitespace-nowrap">
                        {diff === 0 ? (
                          <span className="text-stone-400">No change</span>
                        ) : diff < 0 ? (
                          <span className="inline-flex items-center gap-0.5 text-rose-800 font-medium">
                            <ArrowDownRight className="w-3.5 h-3.5" />
                            {formatINR(Math.abs(diff))}
                          </span>
                        ) : (
                          <span className="inline-flex items-center gap-0.5 text-emerald-700 font-medium">
                            <ArrowUpRight className="w-3.5 h-3.5" />
                            +{formatINR(diff)}
                          </span>
                        )}
                      </td>
                      <td className="py-2.5 px-4 text-right font-mono text-xs tabular-nums text-zinc-700">
                        {marginPct !== null ? `${marginPct}%` : '—'}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </div>

      {/* Price Audit Log */}
      <div className="bg-white border border-stone-200 rounded-lg overflow-hidden">
        <div className="px-5 py-4 border-b border-stone-200 flex items-center justify-between">
          <div>
            <h3 className="text-sm font-semibold text-zinc-900">
              Price Change Audit Log
            </h3>
            <p className="text-xs text-stone-500">
              Every inline, editor, and bulk price change recorded on the backend
            </p>
          </div>
          <span className="text-xs font-mono tabular-nums text-stone-500">
            {priceLogs.length} entries
          </span>
        </div>

        {priceLogs.length === 0 ? (
          <div className="p-8 text-center text-xs text-stone-500">
            No price adjustments logged yet.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-stone-200 bg-stone-50/70 text-[11px] font-semibold uppercase tracking-wider text-stone-500">
                  <th className="py-2.5 px-4">Product / SKU</th>
                  <th className="py-2.5 px-3">Source</th>
                  <th className="py-2.5 px-3 text-right">Previous Price</th>
                  <th className="py-2.5 px-3 text-right">Updated Price</th>
                  <th className="py-2.5 px-3">Note</th>
                  <th className="py-2.5 px-4 text-right">Timestamp</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-stone-100 text-xs">
                {priceLogs.map((log) => (
                  <tr key={log.id} className="hover:bg-stone-50/60">
                    <td className="py-2.5 px-4">
                      <div className="font-medium text-zinc-900">{log.productTitle}</div>
                      <div className="font-mono text-stone-500">{log.sku}</div>
                    </td>
                    <td className="py-2.5 px-3 capitalize text-stone-600">
                      {log.source}
                    </td>
                    <td className="py-2.5 px-3 text-right font-mono tabular-nums text-stone-500">
                      {formatINR(log.oldPrice)}
                    </td>
                    <td className="py-2.5 px-3 text-right font-mono font-semibold tabular-nums text-zinc-900">
                      {formatINR(log.newPrice)}
                    </td>
                    <td className="py-2.5 px-3 text-stone-600">{log.note}</td>
                    <td className="py-2.5 px-4 text-right font-mono tabular-nums text-stone-500 whitespace-nowrap">
                      {new Date(log.createdAt).toLocaleString('en-IN', {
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
    </div>
  );
};
