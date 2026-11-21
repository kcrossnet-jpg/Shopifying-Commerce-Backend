import React, { useState } from 'react';
import {
  Check,
  Copy,
  Eye,
  EyeOff,
  Play,
  RefreshCw,
  Send,
} from 'lucide-react';
import type { StoreConnection, WebhookEvent } from '../types/store';

interface StoreConnectionViewProps {
  connection: StoreConnection;
  webhookLogs: WebhookEvent[];
  onSaveConnection: (patch: Partial<StoreConnection>) => Promise<void>;
  onRotateKey: () => Promise<void>;
  onTestWebhook: () => Promise<void>;
}

export const StoreConnectionView: React.FC<StoreConnectionViewProps> = ({
  connection,
  webhookLogs,
  onSaveConnection,
  onRotateKey,
  onTestWebhook,
}) => {
  const [storeName, setStoreName] = useState(connection.storeName);
  const [tagline, setTagline] = useState(connection.tagline || 'India Beauty Commerce');
  const [domain, setDomain] = useState(connection.domain);
  const [webhookUrl, setWebhookUrl] = useState(connection.webhookUrl);
  const [webhookEnabled, setWebhookEnabled] = useState(connection.webhookEnabled);
  const [autoSync, setAutoSync] = useState(connection.autoSyncStorefront);
  const [showKey, setShowKey] = useState(false);
  const [saving, setSaving] = useState(false);
  const [testingApi, setTestingApi] = useState(false);
  const [pingingWebhook, setPingingWebhook] = useState(false);
  const [apiResponsePreview, setApiResponsePreview] = useState<string | null>(null);
  const [copiedField, setCopiedField] = useState<string | null>(null);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);

  const origin = typeof window !== 'undefined' ? window.location.origin : '';
  const storefrontEndpoint = `${origin}/api/storefront/products`;

  const integrationSnippet = `// Connect KCross India Beauty Store website to live images & prices
const response = await fetch("${storefrontEndpoint}", {
  headers: {
    "X-Storefront-Key": "${connection.apiKey}"
  }
});
const { store, products } = await response.json();
// Each product contains: id, title, price, compareAtPrice, primaryImage, images[], inStock`;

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
        webhookUrl,
        webhookEnabled,
        autoSyncStorefront: autoSync,
      });
      setStatusMessage('Connection and brand tagline saved.');
    } finally {
      setSaving(false);
    }
  };

  const handleRunLiveFetch = async () => {
    setTestingApi(true);
    try {
      const res = await fetch('/api/storefront/products', {
        headers: { 'X-Storefront-Key': connection.apiKey },
      });
      const json = await res.json();
      setApiResponsePreview(JSON.stringify(json, null, 2));
    } finally {
      setTestingApi(false);
    }
  };

  const handleTestPing = async () => {
    setPingingWebhook(true);
    try {
      await onTestWebhook();
    } finally {
      setPingingWebhook(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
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
              <span>Automatically sync price and image changes to storefront API</span>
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

        {/* Storefront API Credentials & Code Snippet */}
        <div className="bg-white border border-stone-200 rounded-lg p-5 space-y-4">
          <div>
            <h2 className="text-base font-semibold text-zinc-900">
              Storefront API Credentials
            </h2>
            <p className="text-xs text-stone-500">
              Use this CORS-enabled endpoint to pull live products, images, and prices on your site
            </p>
          </div>

          <div>
            <div className="text-xs font-medium text-zinc-800 mb-1.5">
              Public Catalog Endpoint
            </div>
            <div className="flex items-center gap-2">
              <code className="flex-1 px-3 py-2 text-xs font-mono bg-stone-50 border border-stone-200 rounded-lg text-zinc-800 truncate">
                GET {storefrontEndpoint}
              </code>
              <button
                type="button"
                onClick={() => handleCopy('endpoint', storefrontEndpoint)}
                aria-label="Copy storefront API endpoint"
                className="p-2 text-zinc-600 hover:text-zinc-900 bg-white border border-stone-200 rounded-lg"
              >
                {copiedField === 'endpoint' ? (
                  <Check className="w-4 h-4 text-emerald-700" />
                ) : (
                  <Copy className="w-4 h-4" />
                )}
              </button>
            </div>
          </div>

          <div>
            <div className="text-xs font-medium text-zinc-800 mb-1.5">
              Storefront Access Key
            </div>
            <div className="flex items-center gap-2">
              <code className="flex-1 px-3 py-2 text-xs font-mono bg-stone-50 border border-stone-200 rounded-lg text-zinc-800 truncate">
                {showKey
                  ? connection.apiKey
                  : `${connection.apiKey.slice(0, 9)}••••••••••••`}
              </code>
              <button
                type="button"
                onClick={() => setShowKey((s) => !s)}
                aria-label={showKey ? 'Hide API key' : 'Show API key'}
                className="p-2 text-zinc-600 hover:text-zinc-900 bg-white border border-stone-200 rounded-lg"
              >
                {showKey ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
              </button>
              <button
                type="button"
                onClick={() => handleCopy('apikey', connection.apiKey)}
                aria-label="Copy API key"
                className="p-2 text-zinc-600 hover:text-zinc-900 bg-white border border-stone-200 rounded-lg"
              >
                {copiedField === 'apikey' ? (
                  <Check className="w-4 h-4 text-emerald-700" />
                ) : (
                  <Copy className="w-4 h-4" />
                )}
              </button>
              <button
                type="button"
                onClick={onRotateKey}
                aria-label="Rotate API key"
                title="Generate new key"
                className="p-2 text-zinc-600 hover:text-rose-900 bg-white border border-stone-200 rounded-lg"
              >
                <RefreshCw className="w-4 h-4" />
              </button>
            </div>
          </div>

          <div>
            <div className="flex items-center justify-between mb-1.5">
              <span className="text-xs font-medium text-zinc-800">
                Website Integration Snippet (JavaScript)
              </span>
              <button
                type="button"
                onClick={() => handleCopy('snippet', integrationSnippet)}
                className="inline-flex items-center gap-1 text-xs font-medium text-rose-900 hover:text-rose-950"
              >
                {copiedField === 'snippet' ? (
                  <>
                    <Check className="w-3.5 h-3.5" />
                    <span>Copied</span>
                  </>
                ) : (
                  <>
                    <Copy className="w-3.5 h-3.5" />
                    <span>Copy Code</span>
                  </>
                )}
              </button>
            </div>
            <pre className="p-3 text-[11px] font-mono bg-zinc-900 text-stone-100 rounded-lg overflow-x-auto leading-relaxed">
              {integrationSnippet}
            </pre>
          </div>
        </div>
      </div>

      {/* Live API Tester + Webhook Delivery Log */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <div className="bg-white border border-stone-200 rounded-lg p-5 space-y-4">
          <div className="flex items-center justify-between gap-4">
            <div>
              <h3 className="text-sm font-semibold text-zinc-900">
                Live Storefront API Tester
              </h3>
              <p className="text-xs text-stone-500">
                Verify the exact JSON payload your KCross India Beauty Store site receives
              </p>
            </div>
            <button
              type="button"
              onClick={handleRunLiveFetch}
              disabled={testingApi}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-white bg-zinc-900 hover:bg-zinc-800 rounded-lg transition-colors whitespace-nowrap shrink-0"
            >
              <Play className="w-3.5 h-3.5" />
              <span>{testingApi ? 'Fetching...' : 'Run Live Fetch'}</span>
            </button>
          </div>

          {apiResponsePreview ? (
            <pre className="p-3.5 max-h-72 overflow-auto text-[11px] font-mono bg-stone-50 border border-stone-200 rounded-lg text-zinc-800">
              {apiResponsePreview}
            </pre>
          ) : (
            <div className="py-10 px-4 border border-dashed border-stone-200 rounded-lg text-center text-xs text-stone-500">
              Click "Run Live Fetch" to query{' '}
              <code className="font-mono text-zinc-700">/api/storefront/products</code>{' '}
              and inspect live prices and image URLs.
            </div>
          )}
        </div>

        <div className="bg-white border border-stone-200 rounded-lg overflow-hidden flex flex-col">
          <div className="px-5 py-4 border-b border-stone-200 flex items-center justify-between gap-4">
            <div>
              <h3 className="text-sm font-semibold text-zinc-900">
                Store Sync & Webhook Events
              </h3>
              <p className="text-xs text-stone-500">
                Recent price, image, and order sync events
              </p>
            </div>
            <button
              type="button"
              onClick={handleTestPing}
              disabled={pingingWebhook}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-zinc-700 bg-white border border-stone-200 hover:bg-stone-50 rounded-lg transition-colors whitespace-nowrap shrink-0"
            >
              <Send className="w-3.5 h-3.5" />
              <span>{pingingWebhook ? 'Sending...' : 'Send Test Ping'}</span>
            </button>
          </div>

          <div className="divide-y divide-stone-100 max-h-80 overflow-y-auto">
            {webhookLogs.length === 0 ? (
              <div className="p-8 text-center text-xs text-stone-500">
                No sync events recorded yet.
              </div>
            ) : (
              webhookLogs.map((ev) => (
                <div key={ev.id} className="px-5 py-3 text-xs space-y-1">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-mono font-medium text-zinc-900">
                      {ev.event}
                    </span>
                    <span
                      className={`font-mono tabular-nums font-medium ${
                        ev.status === 'delivered'
                          ? 'text-emerald-700'
                          : ev.status === 'failed'
                            ? 'text-red-700'
                            : 'text-amber-700'
                      }`}
                    >
                      HTTP {ev.statusCode} · {ev.status}
                    </span>
                  </div>
                  <p className="text-stone-600">{ev.payloadSummary}</p>
                  <div className="text-[11px] font-mono text-stone-400 tabular-nums">
                    {new Date(ev.createdAt).toLocaleString('en-IN', {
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
    </div>
  );
};
