import React, { useCallback, useEffect, useState } from 'react';
import {
  Check,
  CheckCircle2,
  Copy,
  Database,
  Download,
  FileJson,
  FileSpreadsheet,
  RefreshCw,
  Upload,
} from 'lucide-react';
import type {
  DatabaseStatus,
  SanitizedAuthStore,
  StoreBootstrapPayload,
} from '../types/store';
import {
  extractCollectionJson,
  formatFileSize,
  parseAndValidateJsonText,
  type JsonCollectionFilter,
} from '../utils/shopBackend';

interface JsonDatabaseViewProps {
  data: StoreBootstrapPayload;
  onRestoreDatabase: (payload: StoreBootstrapPayload) => Promise<void>;
  onRefreshStore: () => Promise<void>;
}

type InspectorTab = JsonCollectionFilter | 'auth';

const FILTER_OPTIONS: Array<{ id: InspectorTab; label: string }> = [
  { id: 'all', label: 'All Store JSON' },
  { id: 'products', label: 'Products' },
  { id: 'orders', label: 'Orders' },
  { id: 'customers', label: 'Customers' },
  { id: 'connection', label: 'Connection' },
  { id: 'auth', label: 'auth-db.json' },
];

export const JsonDatabaseView: React.FC<JsonDatabaseViewProps> = ({
  data,
  onRestoreDatabase,
  onRefreshStore,
}) => {
  const [status, setStatus] = useState<DatabaseStatus | null>(null);
  const [authData, setAuthData] = useState<SanitizedAuthStore | null>(null);
  const [filter, setFilter] = useState<InspectorTab>('all');
  const [importText, setImportText] = useState('');
  const [importOpen, setImportOpen] = useState(false);
  const [restoring, setRestoring] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [copied, setCopied] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const loadStatus = useCallback(async () => {
    try {
      const [statusRes, authRes] = await Promise.all([
        fetch('/api/database/status'),
        fetch('/api/database/auth'),
      ]);
      if (statusRes.ok) {
        const json = (await statusRes.json()) as DatabaseStatus;
        setStatus(json);
      }
      if (authRes.ok) {
        const authJson = (await authRes.json()) as SanitizedAuthStore;
        setAuthData(authJson);
      }
    } catch {
      // Status panel shows fallback counts from bootstrap data
    }
  }, []);

  useEffect(() => {
    loadStatus();
  }, [loadStatus, data]);

  const jsonPreview =
    filter === 'auth'
      ? JSON.stringify(
          authData || { admins: [], customerAuthCount: 0, websiteAccounts: [] },
          null,
          2
        )
      : extractCollectionJson(data, filter);

  const handleRefresh = async () => {
    setRefreshing(true);
    setError(null);
    setMessage(null);
    try {
      await onRefreshStore();
      await loadStatus();
      setMessage('Reloaded store-db.json from disk.');
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'Failed to reload JSON file.'
      );
    } finally {
      setRefreshing(false);
    }
  };

  const handleCopyJson = async () => {
    try {
      await navigator.clipboard.writeText(jsonPreview);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      // Clipboard blocked in restricted context
    }
  };

  const handleFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setError(null);
    setMessage(null);
    try {
      const text = await file.text();
      setImportText(text);
      setImportOpen(true);
      const parsed = parseAndValidateJsonText(text);
      if (!parsed.valid) {
        setError(parsed.error);
        return;
      }
      setRestoring(true);
      await onRestoreDatabase(parsed.data);
      await loadStatus();
      setMessage(`Restored database from ${file.name}.`);
      setImportOpen(false);
      setImportText('');
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'Failed to import JSON file.'
      );
    } finally {
      setRestoring(false);
    }
  };

  const handleRestoreFromText = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setMessage(null);
    const parsed = parseAndValidateJsonText(importText);
    if (!parsed.valid) {
      setError(parsed.error);
      return;
    }
    setRestoring(true);
    try {
      await onRestoreDatabase(parsed.data);
      await loadStatus();
      setMessage('Saved and restored JSON database snapshot.');
      setImportOpen(false);
      setImportText('');
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'Failed to restore JSON payload.'
      );
    } finally {
      setRestoring(false);
    }
  };

  const handleLoadCurrentIntoEditor = () => {
    setImportText(JSON.stringify(data, null, 2));
    setImportOpen(true);
    setError(null);
    setMessage(null);
  };

  return (
    <div className="space-y-6">
      {/* Storage Summary */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-white border border-stone-200 rounded-lg p-4">
          <div className="text-xs font-medium text-stone-500">Store JSON</div>
          <div className="mt-1 text-sm font-semibold font-mono text-zinc-900">
            {status?.storeFilePath || 'data/store-db.json'}
          </div>
          <div className="mt-1 text-xs text-stone-500">
            {formatFileSize(status?.fileSizeBytes ?? jsonPreview.length)} ·{' '}
            {status?.engine || 'JSON File Store'}
          </div>
        </div>

        <div className="bg-white border border-stone-200 rounded-lg p-4">
          <div className="text-xs font-medium text-stone-500">Auth JSON</div>
          <div className="mt-1 text-sm font-semibold font-mono text-zinc-900">
            {status?.authFilePath || 'data/auth-db.json'}
          </div>
          <div className="mt-1 text-xs text-stone-500">
            {formatFileSize(status?.authFileSizeBytes ?? 0)} ·{' '}
            {status?.websiteAccountCount ?? authData?.websiteAccounts.length ?? 0}{' '}
            synced account
            {(status?.websiteAccountCount ?? authData?.websiteAccounts.length ?? 0) === 1
              ? ''
              : 's'}
          </div>
        </div>

        <div className="bg-white border border-stone-200 rounded-lg p-4">
          <div className="text-xs font-medium text-stone-500">
            Catalog &amp; Commerce
          </div>
          <div className="mt-1 text-lg font-semibold font-mono tabular-nums text-zinc-900">
            {data.products.length} / {data.orders.length} /{' '}
            {data.customers.length}
          </div>
          <div className="mt-1 text-xs text-stone-500">
            Products · Orders · Customers
          </div>
        </div>

        <div className="bg-white border border-stone-200 rounded-lg p-4">
          <div className="text-xs font-medium text-stone-500">
            Audit &amp; Sync Logs
          </div>
          <div className="mt-1 text-lg font-semibold font-mono tabular-nums text-zinc-900">
            {data.priceLogs.length +
              data.inventoryMovements.length +
              data.webhookLogs.length}
          </div>
          <div className="mt-1 text-xs text-stone-500">
            Price, stock &amp; website log entries
          </div>
        </div>
      </div>

      {/* File Actions */}
      <section
        aria-label="JSON File Database Controls"
        className="bg-white border border-stone-200 rounded-lg p-6 space-y-4"
      >
        <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4">
          <div className="flex items-start gap-3">
            <div className="w-9 h-9 rounded-lg bg-red-50/80 border border-red-100 flex items-center justify-center shrink-0">
              <Database className="w-4 h-4 text-red-600" />
            </div>
            <div>
              <h2 className="text-base font-semibold text-zinc-900">
                JSON File Database
              </h2>
              <p className="text-xs text-stone-500">
                Store records write atomically to{' '}
                <code className="font-mono text-zinc-800">
                  data/store-db.json
                </code>{' '}
                and synced user accounts save to{' '}
                <code className="font-mono text-zinc-800">
                  data/auth-db.json
                </code>
                .
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={handleRefresh}
              disabled={refreshing}
              className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-zinc-700 bg-white border border-stone-200 hover:bg-stone-50 rounded-lg transition-colors whitespace-nowrap"
            >
              <RefreshCw
                className={`w-3.5 h-3.5 ${refreshing ? 'animate-spin' : ''}`}
              />
              <span>Reload Disk</span>
            </button>

            <a
              href="/api/backup/export?format=json"
              download="store-db.json"
              className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-zinc-700 bg-white border border-stone-200 hover:bg-stone-50 rounded-lg transition-colors whitespace-nowrap"
            >
              <Download className="w-3.5 h-3.5" />
              <span>Download Store JSON</span>
            </a>

            <a
              href="/api/backup/export?file=auth"
              download="auth-db.json"
              className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-zinc-700 bg-white border border-stone-200 hover:bg-stone-50 rounded-lg transition-colors whitespace-nowrap"
            >
              <Download className="w-3.5 h-3.5" />
              <span>Download Auth JSON</span>
            </a>

            <a
              href="/api/backup/export?format=sql"
              download="shopifying-backup.sql"
              className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-zinc-700 bg-white border border-stone-200 hover:bg-stone-50 rounded-lg transition-colors whitespace-nowrap"
            >
              <FileSpreadsheet className="w-3.5 h-3.5" />
              <span>Export SQL</span>
            </a>

            <label className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-white bg-zinc-900 hover:bg-rose-900 rounded-lg transition-colors cursor-pointer whitespace-nowrap">
              <Upload className="w-3.5 h-3.5" />
              <span>{restoring ? 'Importing...' : 'Import JSON File'}</span>
              <input
                type="file"
                accept=".json,application/json"
                disabled={restoring}
                onChange={handleFileUpload}
                className="sr-only"
              />
            </label>

            <button
              type="button"
              onClick={() =>
                importOpen ? setImportOpen(false) : handleLoadCurrentIntoEditor()
              }
              className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-zinc-700 bg-white border border-stone-200 hover:bg-stone-50 rounded-lg transition-colors whitespace-nowrap"
            >
              <FileJson className="w-3.5 h-3.5" />
              <span>{importOpen ? 'Close JSON Editor' : 'Edit / Paste JSON'}</span>
            </button>
          </div>
        </div>

        {message && (
          <div
            role="status"
            className="p-3 bg-emerald-50 border border-emerald-200 rounded-lg text-xs font-medium text-emerald-800 flex items-center gap-2"
          >
            <CheckCircle2 className="w-4 h-4 shrink-0" />
            <span>{message}</span>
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

        {importOpen && (
          <form
            onSubmit={handleRestoreFromText}
            className="pt-3 border-t border-stone-200 space-y-3"
          >
            <div>
              <label
                htmlFor="json-db-editor"
                className="block text-xs font-medium text-zinc-800 mb-1.5"
              >
                JSON Snapshot Payload (`data/store-db.json` schema)
              </label>
              <textarea
                id="json-db-editor"
                rows={12}
                value={importText}
                onChange={(e) => setImportText(e.target.value)}
                placeholder='{"products": [], "orders": [], "customers": [], "connection": { ... }}'
                className="w-full p-3 text-xs font-mono bg-stone-50 border border-stone-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-rose-900/20"
              />
            </div>
            <div className="flex items-center justify-end gap-2">
              <button
                type="button"
                onClick={() => setImportOpen(false)}
                className="px-3.5 py-2 text-xs font-medium text-zinc-700 bg-white border border-stone-200 hover:bg-stone-50 rounded-lg"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={restoring}
                className="px-4 py-2 text-xs font-medium text-white bg-rose-900 hover:bg-rose-950 rounded-lg disabled:opacity-50"
              >
                {restoring ? 'Saving...' : 'Save to JSON Database'}
              </button>
            </div>
          </form>
        )}
      </section>

      {/* Live JSON File Inspector */}
      <section
        aria-label="Live JSON File Contents"
        className="bg-white border border-stone-200 rounded-lg overflow-hidden"
      >
        <div className="px-4 py-3 border-b border-stone-200 flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-1.5">
            {FILTER_OPTIONS.map((item) => {
              const active = filter === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  aria-pressed={active}
                  onClick={() => setFilter(item.id)}
                  className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors ${
                    active
                      ? 'bg-zinc-900 text-white'
                      : 'bg-stone-100 text-stone-700 hover:bg-stone-200'
                  }`}
                >
                  {item.label}
                </button>
              );
            })}
          </div>

          <button
            type="button"
            onClick={handleCopyJson}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-zinc-700 bg-white border border-stone-200 hover:bg-stone-50 rounded-md transition-colors"
          >
            {copied ? (
              <>
                <Check className="w-3.5 h-3.5 text-emerald-700" />
                <span>Copied</span>
              </>
            ) : (
              <>
                <Copy className="w-3.5 h-3.5" />
                <span>Copy JSON</span>
              </>
            )}
          </button>
        </div>

        <pre className="p-4 bg-zinc-950 text-stone-100 text-xs font-mono leading-relaxed overflow-auto max-h-[500px]">
          {jsonPreview}
        </pre>
      </section>
    </div>
  );
};
