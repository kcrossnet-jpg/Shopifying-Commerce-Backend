import React, { useState } from 'react';
import { Globe } from 'lucide-react';
import type { StoreConnection } from '../types/store';
import { StorefrontView } from './StorefrontView';

interface StoreConnectionViewProps {
  connection: StoreConnection;
  refreshTrigger: number;
  onSaveConnection: (patch: Partial<StoreConnection>) => Promise<void>;
  onOrderCreated: () => Promise<void>;
}

export const StoreConnectionView: React.FC<StoreConnectionViewProps> = ({
  connection,
  refreshTrigger,
  onSaveConnection,
  onOrderCreated,
}) => {
  const [storeName, setStoreName] = useState(connection.storeName);
  const [tagline, setTagline] = useState(
    connection.tagline || 'India Beauty Commerce'
  );
  const [domain, setDomain] = useState(connection.domain);
  const [autoSync, setAutoSync] = useState(connection.autoSyncStorefront);
  const [saving, setSaving] = useState(false);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setStatusMessage(null);
    setError(null);
    try {
      await onSaveConnection({
        storeName,
        tagline,
        domain,
        autoSyncStorefront: autoSync,
      });
      setStatusMessage('Connected website updated.');
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'Failed to update connected website.'
      );
    } finally {
      setSaving(false);
    }
  };

  const handleToggleSync = async () => {
    setError(null);
    setStatusMessage(null);
    try {
      const nextStatus =
        connection.syncStatus === 'connected' ? 'paused' : 'connected';
      await onSaveConnection({ syncStatus: nextStatus });
      setStatusMessage(
        nextStatus === 'connected'
          ? 'Live website sync resumed.'
          : 'Live website sync paused.'
      );
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'Failed to change sync status.'
      );
    }
  };

  return (
    <div className="space-y-8">
      {/* Connected Website Settings */}
      <form
        onSubmit={handleSave}
        className="bg-white border border-stone-200 rounded-lg p-6 space-y-5"
      >
        <div className="flex items-start justify-between gap-4">
          <div className="flex items-start gap-3">
            <div className="w-9 h-9 rounded-lg bg-red-50/80 border border-red-100 flex items-center justify-center shrink-0">
              <Globe className="w-4 h-4 text-red-600" />
            </div>
            <div>
              <h2 className="text-base font-semibold text-zinc-900">
                Connected Website
              </h2>
              <p className="text-xs text-stone-500">
                Manage the storefront connected to your Shopifying catalog, images, and INR pricing
              </p>
            </div>
          </div>
          <span
            className={`text-xs font-medium whitespace-nowrap ${
              connection.syncStatus === 'connected'
                ? 'text-emerald-700'
                : 'text-amber-700'
            }`}
          >
            {connection.syncStatus === 'connected' ? 'Connected' : 'Paused'}
          </span>
        </div>

        {statusMessage && (
          <div
            role="status"
            className="p-3 bg-emerald-50 border border-emerald-200 rounded-lg text-xs font-medium text-emerald-800"
          >
            {statusMessage}
          </div>
        )}

        {error && (
          <div
            role="alert"
            className="p-3 bg-red-50 border border-red-200 rounded-lg text-xs font-medium text-red-800"
          >
            {error}
          </div>
        )}

        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          <div>
            <label
              htmlFor="conn-store-name"
              className="block text-xs font-medium text-zinc-800 mb-1.5"
            >
              Website / Store Name
            </label>
            <input
              id="conn-store-name"
              type="text"
              required
              value={storeName}
              onChange={(e) => setStoreName(e.target.value)}
              className="w-full h-10 px-3 text-sm bg-white border border-stone-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-rose-900/20"
            />
          </div>
          <div>
            <label
              htmlFor="conn-tagline"
              className="block text-xs font-medium text-zinc-800 mb-1.5"
            >
              Brand Tagline
            </label>
            <input
              id="conn-tagline"
              type="text"
              value={tagline}
              onChange={(e) => setTagline(e.target.value)}
              placeholder="India Beauty Commerce"
              className="w-full h-10 px-3 text-sm bg-white border border-stone-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-rose-900/20"
            />
          </div>
          <div>
            <label
              htmlFor="conn-domain"
              className="block text-xs font-medium text-zinc-800 mb-1.5"
            >
              Website URL
            </label>
            <input
              id="conn-domain"
              type="url"
              required
              value={domain}
              onChange={(e) => setDomain(e.target.value)}
              placeholder="https://kcrossindiabeautystore.com"
              className="w-full h-10 px-3 text-sm font-mono bg-white border border-stone-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-rose-900/20"
            />
          </div>
        </div>

        <div className="pt-2 border-t border-stone-100 flex flex-wrap items-center justify-between gap-4">
          <label className="flex items-center gap-2.5 text-xs text-zinc-800 cursor-pointer">
            <input
              type="checkbox"
              checked={autoSync}
              onChange={(e) => setAutoSync(e.target.checked)}
              className="rounded border-stone-300 text-rose-900 focus:ring-rose-900"
            />
            <span>
              Automatically sync product images and INR prices to the connected website
            </span>
          </label>

          <div className="flex items-center gap-2.5">
            <button
              type="button"
              onClick={handleToggleSync}
              className="px-3.5 py-2 text-xs font-medium text-zinc-700 bg-white border border-stone-200 hover:bg-stone-50 rounded-lg transition-colors whitespace-nowrap"
            >
              {connection.syncStatus === 'connected'
                ? 'Pause Sync'
                : 'Resume Sync'}
            </button>
            <button
              type="submit"
              disabled={saving}
              className="px-4 py-2 text-xs font-medium text-white bg-rose-900 hover:bg-rose-950 rounded-lg transition-colors disabled:opacity-50 whitespace-nowrap"
            >
              {saving ? 'Saving...' : 'Save Website'}
            </button>
          </div>
        </div>
      </form>

      {/* Embedded Live Storefront */}
      <section aria-label="Connected Website Live Storefront" className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="text-sm font-semibold text-zinc-900">
              Live Storefront
            </h3>
            <p className="text-xs text-stone-500">
              Live customer storefront connected to {connection.domain}
            </p>
          </div>
          <span className="text-xs font-mono text-stone-500 truncate">
            {connection.domain}
          </span>
        </div>

        <StorefrontView
          refreshTrigger={refreshTrigger}
          onOrderCreated={onOrderCreated}
        />
      </section>
    </div>
  );
};
