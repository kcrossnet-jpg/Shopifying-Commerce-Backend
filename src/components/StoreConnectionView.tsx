import React, { useState } from 'react';
import { Check, Copy, Database, Download, Upload } from 'lucide-react';
import type { StoreBootstrapPayload, StoreConnection } from '../types/store';

interface StoreConnectionViewProps {
  connection: StoreConnection;
  razorpayConfigured?: boolean;
  onSaveConnection: (patch: Partial<StoreConnection>) => Promise<void>;
  onRestoreDb: (db: StoreBootstrapPayload) => void;
}

export const StoreConnectionView: React.FC<StoreConnectionViewProps> = ({
  connection,
  razorpayConfigured = false,
  onSaveConnection,
  onRestoreDb,
}) => {
  const [storeName, setStoreName] = useState(connection.storeName);
  const [tagline, setTagline] = useState(
    connection.tagline || 'India Beauty Commerce'
  );
  const [domain, setDomain] = useState(connection.domain);
  const [backupBackendUrl, setBackupBackendUrl] = useState(
    connection.backupBackendUrl || ''
  );
  const [webhookUrl, setWebhookUrl] = useState(connection.webhookUrl);
  const [webhookEnabled, setWebhookEnabled] = useState(
    connection.webhookEnabled
  );
  const [autoSync, setAutoSync] = useState(connection.autoSyncStorefront);
  const [saving, setSaving] = useState(false);
  const [copiedField, setCopiedField] = useState<string | null>(null);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);

  const [restoring, setRestoring] = useState(false);
  const [backupMessage, setBackupMessage] = useState<string | null>(null);
  const [backupError, setBackupError] = useState<string | null>(null);

  const origin = typeof window !== 'undefined' ? window.location.origin : '';
  const razorpayWebhookEndpoint = `${origin}/api/webhooks/razorpay`;
  const catalogApiEndpoint = `${origin}/api/catalog/products`;

  const handleCopy = async (key: string, text: string) => {
    await navigator.clipboard.writeText(text);
    setCopiedField(key);
    setTimeout(() => setCopiedField(null), 1800);
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setStatusMessage(null);
    try {
      await onSaveConnection({
        storeName,
        tagline,
        domain,
        backupBackendUrl,
        webhookUrl,
        webhookEnabled,
        autoSyncStorefront: autoSync,
      });
      setStatusMessage('Connection, backup URL, and brand tagline saved.');
    } finally {
      setSaving(false);
    }
  };

  const handleDownloadBackup = async (format: 'json' | 'sql') => {
    setBackupError(null);
    setBackupMessage(null);
    try {
      const res = await fetch(`/api/backup/export?format=${format}`);
      if (!res.ok) {
        throw new Error('Failed to generate backup export.');
      }
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      const stamp = new Date().toISOString().slice(0, 10);
      a.href = url;
      a.download = `shopifying-backup-${stamp}.${format}`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
      setBackupMessage(
        format === 'sql'
          ? 'Exported PostgreSQL SQL dump compatible with shop-backend schema.'
          : 'Exported full JSON snapshot backup.'
      );
    } catch (err) {
      setBackupError(
        err instanceof Error ? err.message : 'Backup export failed.'
      );
    }
  };

  const handleRestoreFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setRestoring(true);
    setBackupError(null);
    setBackupMessage(null);
    try {
      const text = await file.text();
      const parsed = JSON.parse(text);
      const res = await fetch('/api/backup/restore', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(parsed),
      });
      const json = await res.json();
      if (!res.ok) {
        throw new Error(json.error || 'Failed to restore backup snapshot.');
      }
      onRestoreDb(json.db);
      setStoreName(json.db.connection.storeName);
      setTagline(json.db.connection.tagline || 'India Beauty Commerce');
      setDomain(json.db.connection.domain);
      setBackupBackendUrl(json.db.connection.backupBackendUrl || '');
      setWebhookUrl(json.db.connection.webhookUrl);
      setBackupMessage(
        `Restored ${json.db.products.length} products, ${json.db.orders.length} orders, and ${json.db.customers.length} customers.`
      );
    } catch (err) {
      setBackupError(
        err instanceof Error ? err.message : 'Invalid JSON backup file.'
      );
    } finally {
      setRestoring(false);
      e.target.value = '';
    }
  };

  return (
    <div className="grid grid-cols-1 lg:grid-cols-2 gap-6 items-start">
      {/* Connected Backup & Restore */}
      <div className="bg-white border border-stone-200 rounded-lg p-5 space-y-4">
        <div className="flex items-start justify-between gap-4">
          <div>
            <h2 className="text-base font-semibold text-zinc-900">
              Connected Backup & Restore
            </h2>
            <p className="text-xs text-stone-500">
              Export full JSON snapshots or PostgreSQL SQL dumps for your shop-backend database
            </p>
          </div>
          <Database className="w-4 h-4 text-stone-400 shrink-0 mt-0.5" />
        </div>

        {backupMessage && (
          <div
            role="status"
            className="p-3 bg-emerald-50 border border-emerald-200 rounded-lg text-xs font-medium text-emerald-800"
          >
            {backupMessage}
          </div>
        )}

        {backupError && (
          <div
            role="alert"
            className="p-3 bg-red-50 border border-red-200 rounded-lg text-xs font-medium text-red-800"
          >
            {backupError}
          </div>
        )}

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <button
            type="button"
            onClick={() => handleDownloadBackup('json')}
            className="inline-flex items-center justify-center gap-2 px-4 py-2.5 text-xs font-medium text-white bg-zinc-900 hover:bg-zinc-800 rounded-lg transition-colors whitespace-nowrap"
          >
            <Download className="w-3.5 h-3.5" />
            <span>Download JSON Backup</span>
          </button>

          <button
            type="button"
            onClick={() => handleDownloadBackup('sql')}
            className="inline-flex items-center justify-center gap-2 px-4 py-2.5 text-xs font-medium text-zinc-800 bg-white border border-stone-200 hover:bg-stone-50 rounded-lg transition-colors whitespace-nowrap"
          >
            <Download className="w-3.5 h-3.5" />
            <span>Download PostgreSQL (.sql)</span>
          </button>
        </div>

        <div className="pt-2 border-t border-stone-100 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
          <div>
            <div className="text-xs font-medium text-zinc-800">
              Restore from JSON Snapshot
            </div>
            <div className="text-[11px] text-stone-500">
              Replaces catalog, inventory, customers, orders, and connection settings
            </div>
          </div>
          <label className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-rose-900 bg-rose-50/70 border border-rose-200 hover:bg-rose-100/70 rounded-lg cursor-pointer transition-colors whitespace-nowrap shrink-0">
            <Upload className="w-3.5 h-3.5" />
            <span>{restoring ? 'Restoring...' : 'Restore JSON'}</span>
            <input
              type="file"
              accept="application/json,.json"
              disabled={restoring}
              onChange={handleRestoreFile}
              className="sr-only"
            />
          </label>
        </div>

        <div className="pt-3 border-t border-stone-100 space-y-2.5 text-xs">
          <div className="flex items-center justify-between">
            <span className="font-medium text-zinc-800">Razorpay Gateway</span>
            <span
              className={`font-medium ${
                razorpayConfigured ? 'text-emerald-700' : 'text-amber-700'
              }`}
            >
              {razorpayConfigured
                ? 'Configured in Secrets'
                : 'Add keys in Secrets for live capture'}
            </span>
          </div>
          <div>
            <div className="text-[11px] text-stone-500 mb-1">
              Razorpay Webhook Receiver (HMAC-SHA256 verified)
            </div>
            <div className="flex items-center gap-2">
              <code className="flex-1 px-2.5 py-1.5 text-[11px] font-mono bg-stone-50 border border-stone-200 rounded-md text-zinc-800 truncate">
                POST {razorpayWebhookEndpoint}
              </code>
              <button
                type="button"
                onClick={() => handleCopy('rzp-hook', razorpayWebhookEndpoint)}
                aria-label="Copy Razorpay webhook URL"
                className="p-1.5 text-zinc-600 hover:text-zinc-900 bg-white border border-stone-200 rounded-md"
              >
                {copiedField === 'rzp-hook' ? (
                  <Check className="w-3.5 h-3.5 text-emerald-700" />
                ) : (
                  <Copy className="w-3.5 h-3.5" />
                )}
              </button>
            </div>
          </div>
          <div>
            <div className="text-[11px] text-stone-500 mb-1">
              shop-backend Compatible Catalog Route
            </div>
            <div className="flex items-center gap-2">
              <code className="flex-1 px-2.5 py-1.5 text-[11px] font-mono bg-stone-50 border border-stone-200 rounded-md text-zinc-800 truncate">
                GET {catalogApiEndpoint}
              </code>
              <button
                type="button"
                onClick={() => handleCopy('catalog-api', catalogApiEndpoint)}
                aria-label="Copy catalog API endpoint"
                className="p-1.5 text-zinc-600 hover:text-zinc-900 bg-white border border-stone-200 rounded-md"
              >
                {copiedField === 'catalog-api' ? (
                  <Check className="w-3.5 h-3.5 text-emerald-700" />
                ) : (
                  <Copy className="w-3.5 h-3.5" />
                )}
              </button>
            </div>
          </div>
        </div>
      </div>

      {/* Store Profile & Webhook Configuration */}
      <form
        onSubmit={handleSave}
        className="bg-white border border-stone-200 rounded-lg p-5 space-y-4"
      >
        <div className="flex items-center justify-between gap-4">
          <div>
            <h2 className="text-base font-semibold text-zinc-900">
              Connected Website Settings
            </h2>
            <p className="text-xs text-stone-500">
              Link your external website to receive real-time image and INR price updates
            </p>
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

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div>
            <label
              htmlFor="conn-store-name"
              className="block text-xs font-medium text-zinc-800 mb-1.5"
            >
              Store Name
            </label>
            <input
              id="conn-store-name"
              type="text"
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
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div>
            <label
              htmlFor="conn-domain"
              className="block text-xs font-medium text-zinc-800 mb-1.5"
            >
              Storefront Website URL
            </label>
            <input
              id="conn-domain"
              type="url"
              value={domain}
              onChange={(e) => setDomain(e.target.value)}
              placeholder="https://kcrossindiabeautystore.com"
              className="w-full h-10 px-3 text-sm font-mono bg-white border border-stone-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-rose-900/20"
            />
          </div>
          <div>
            <label
              htmlFor="conn-backup-url"
              className="block text-xs font-medium text-zinc-800 mb-1.5"
            >
              Backup Backend URL (optional)
            </label>
            <input
              id="conn-backup-url"
              type="url"
              value={backupBackendUrl}
              onChange={(e) => setBackupBackendUrl(e.target.value)}
              placeholder="https://backup-api.kcrossindiabeautystore.com"
              className="w-full h-10 px-3 text-sm font-mono bg-white border border-stone-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-rose-900/20"
            />
          </div>
        </div>

        <div>
          <label
            htmlFor="conn-webhook"
            className="block text-xs font-medium text-zinc-800 mb-1.5"
          >
            Price & Image Sync Webhook URL
          </label>
          <input
            id="conn-webhook"
            type="url"
            value={webhookUrl}
            onChange={(e) => setWebhookUrl(e.target.value)}
            placeholder="https://kcrossindiabeautystore.com/api/webhooks/catalog-sync"
            className="w-full h-10 px-3 text-sm font-mono bg-white border border-stone-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-rose-900/20"
          />
        </div>

        <div className="space-y-2.5 pt-1">
          <label className="flex items-center gap-2.5 text-xs text-zinc-800 cursor-pointer">
            <input
              type="checkbox"
              checked={autoSync}
              onChange={(e) => setAutoSync(e.target.checked)}
              className="rounded border-stone-300 text-rose-900 focus:ring-rose-900"
            />
            <span>
              Automatically sync price and image changes to storefront API
            </span>
          </label>
          <label className="flex items-center gap-2.5 text-xs text-zinc-800 cursor-pointer">
            <input
              type="checkbox"
              checked={webhookEnabled}
              onChange={(e) => setWebhookEnabled(e.target.checked)}
              className="rounded border-stone-300 text-rose-900 focus:ring-rose-900"
            />
            <span>Dispatch webhook notifications when prices update</span>
          </label>
        </div>

        <div className="pt-2 flex flex-wrap items-center justify-between gap-3">
          <button
            type="button"
            onClick={() =>
              onSaveConnection({
                syncStatus:
                  connection.syncStatus === 'connected' ? 'paused' : 'connected',
              })
            }
            className="px-3.5 py-2 text-xs font-medium text-zinc-700 bg-white border border-stone-200 hover:bg-stone-50 rounded-lg transition-colors whitespace-nowrap"
          >
            {connection.syncStatus === 'connected'
              ? 'Pause Live Sync'
              : 'Resume Live Sync'}
          </button>
          <button
            type="submit"
            disabled={saving}
            className="px-4 py-2 text-xs font-medium text-white bg-rose-900 hover:bg-rose-950 rounded-lg transition-colors disabled:opacity-50 whitespace-nowrap"
          >
            {saving ? 'Saving...' : 'Save Connection'}
          </button>
        </div>
      </form>
    </div>
  );
};
