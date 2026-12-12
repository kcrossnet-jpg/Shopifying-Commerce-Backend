import React, { useEffect, useState } from 'react';
import {
  AlertTriangle,
  Check,
  CheckCircle2,
  Cloud,
  Copy,
  ExternalLink,
  Globe,
  KeyRound,
  LogOut,
  Monitor,
  RefreshCw,
  Smartphone,
  UploadCloud,
  UserCheck,
} from 'lucide-react';
import type { User } from 'firebase/auth';
import type { StoreConnection } from '../types/store';
import { FIREBASE_PROJECT_ID, FIRESTORE_DATABASE_ID } from '../firebase';
import {
  buildFirestoreSetupUrl,
  buildStorefrontExtractorScript,
  type WebsiteFirebaseConfig,
} from '../utils/shopBackend';

interface VerifyResult {
  reachable: boolean;
  statusCode: number;
  latencyMs: number;
  title: string;
  domain: string;
}

interface StoreConnectionViewProps {
  connection: StoreConnection;
  websiteFirebaseConfig: WebsiteFirebaseConfig | null;
  websiteFirebaseError: string | null;
  firestoreDatabaseReady: boolean | null;
  websiteUser: User | null;
  websiteSyncing: boolean;
  websiteSyncStatus: string | null;
  websiteSyncWarning: string | null;
  firebaseUser?: User | null;
  firebaseSyncing?: boolean;
  onFirebaseGoogleSignIn?: () => Promise<void>;
  onFirebaseSignOut?: () => Promise<void>;
  onFirebaseSyncStore?: () => Promise<void>;
  onRotateWebhookKey?: () => Promise<void>;
  onTestWebhook?: () => Promise<void>;
  onSaveConnection: (patch: Partial<StoreConnection>) => Promise<void>;
  onVerifyConnection: (domain?: string) => Promise<VerifyResult>;
  onDetectWebsiteFirebase: (forceRefresh?: boolean) => Promise<void>;
  onWebsiteEmailSignIn: (email: string, password: string) => Promise<void>;
  onWebsiteGoogleSignIn: () => Promise<void>;
  onWebsiteSyncNow: () => Promise<void>;
  onWebsiteSignOut: () => Promise<void>;
}

export const StoreConnectionView: React.FC<StoreConnectionViewProps> = ({
  connection,
  websiteFirebaseConfig,
  websiteFirebaseError,
  firestoreDatabaseReady,
  websiteUser,
  websiteSyncing,
  websiteSyncStatus,
  websiteSyncWarning,
  firebaseUser = null,
  firebaseSyncing = false,
  onFirebaseGoogleSignIn,
  onFirebaseSignOut,
  onFirebaseSyncStore,
  onRotateWebhookKey,
  onTestWebhook,
  onSaveConnection,
  onVerifyConnection,
  onDetectWebsiteFirebase,
  onWebsiteEmailSignIn,
  onWebsiteGoogleSignIn,
  onWebsiteSyncNow,
  onWebsiteSignOut,
}) => {
  const [storeName, setStoreName] = useState(connection.storeName);
  const [tagline, setTagline] = useState(
    connection.tagline || 'India Beauty Commerce'
  );
  const [domain, setDomain] = useState(connection.domain);
  const [firestoreDatabaseId, setFirestoreDatabaseId] = useState(
    connection.firestoreDatabaseId || ''
  );
  const [autoSync, setAutoSync] = useState(connection.autoSyncStorefront);
  const [saving, setSaving] = useState(false);
  const [verifying, setVerifying] = useState(false);
  const [checkingFirestore, setCheckingFirestore] = useState(false);
  const [verifyInfo, setVerifyInfo] = useState<VerifyResult | null>(null);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const [viewportMode, setViewportMode] = useState<'desktop' | 'mobile'>(
    'desktop'
  );
  const [frameKey, setFrameKey] = useState(0);
  const [copiedEndpoint, setCopiedEndpoint] = useState(false);
  const [copiedSyncScript, setCopiedSyncScript] = useState(false);
  const [copiedStoreKey, setCopiedStoreKey] = useState(false);
  const [rotatingKey, setRotatingKey] = useState(false);
  const [testingWebhook, setTestingWebhook] = useState(false);

  const [accountEmail, setAccountEmail] = useState('');
  const [accountPassword, setAccountPassword] = useState('');
  const [authSubmitting, setAuthSubmitting] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);
  const [workspaceError, setWorkspaceError] = useState<string | null>(null);

  const receiverEndpoint =
    typeof window !== 'undefined'
      ? `${window.location.origin}/api/orders/notify`
      : '/api/orders/notify';
  const importOrdersEndpoint =
    typeof window !== 'undefined'
      ? `${window.location.origin}/api/orders/import-website`
      : '/api/orders/import-website';
  const webhookConsoleUrl = `https://console.firebase.google.com/project/${FIREBASE_PROJECT_ID}/firestore/databases/${encodeURIComponent(
    FIRESTORE_DATABASE_ID
  )}/data`;
  const extractorScript = buildStorefrontExtractorScript(importOrdersEndpoint);

  const handleCopyReceiver = async () => {
    try {
      await navigator.clipboard.writeText(receiverEndpoint);
      setCopiedEndpoint(true);
      setTimeout(() => setCopiedEndpoint(false), 2000);
    } catch {
      // Clipboard blocked in restricted context
    }
  };

  const handleCopySyncScript = async () => {
    try {
      await navigator.clipboard.writeText(extractorScript);
      setCopiedSyncScript(true);
      setTimeout(() => setCopiedSyncScript(false), 2000);
    } catch {
      // Clipboard blocked in restricted context
    }
  };

  const handleRecheckFirestore = async () => {
    setCheckingFirestore(true);
    try {
      await onDetectWebsiteFirebase(true);
    } finally {
      setCheckingFirestore(false);
    }
  };

  useEffect(() => {
    setStoreName(connection.storeName);
    setTagline(connection.tagline || 'India Beauty Commerce');
    setDomain(connection.domain);
    setFirestoreDatabaseId(connection.firestoreDatabaseId || '');
    setAutoSync(connection.autoSyncStorefront);
  }, [connection]);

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
        firestoreDatabaseId,
        autoSyncStorefront: autoSync,
      });
      setFrameKey((k) => k + 1);
      setStatusMessage('Connected website updated and linked.');
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : 'Failed to update connected website.'
      );
    } finally {
      setSaving(false);
    }
  };

  const handleVerify = async () => {
    setVerifying(true);
    setError(null);
    setStatusMessage(null);
    try {
      const result = await onVerifyConnection(domain);
      setVerifyInfo(result);
      setFrameKey((k) => k + 1);
      setStatusMessage(
        `Linked to ${result.title} (HTTP ${result.statusCode} · ${result.latencyMs}ms).`
      );
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'Unable to reach connected website.'
      );
    } finally {
      setVerifying(false);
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

  const handleAccountEmailSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setAuthError(null);
    setAuthSubmitting(true);
    try {
      await onWebsiteEmailSignIn(accountEmail, accountPassword);
      setAccountPassword('');
    } catch (err) {
      setAuthError(
        err instanceof Error ? err.message : 'Failed to sign in with website account.'
      );
    } finally {
      setAuthSubmitting(false);
    }
  };

  const handleAccountGoogle = async () => {
    setAuthError(null);
    setAuthSubmitting(true);
    try {
      await onWebsiteGoogleSignIn();
    } catch (err) {
      setAuthError(
        err instanceof Error ? err.message : 'Google sign-in for website account failed.'
      );
    } finally {
      setAuthSubmitting(false);
    }
  };

  return (
    <div className="space-y-8">
      {/* Connected Website Settings */}
      <form
        onSubmit={handleSave}
        className="bg-white border border-stone-200 rounded-lg p-6 space-y-5"
      >
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="flex items-start gap-3">
            <div className="w-9 h-9 rounded-lg bg-red-50/80 border border-red-100 flex items-center justify-center shrink-0">
              <Globe className="w-4 h-4 text-red-600" />
            </div>
            <div>
              <h2 className="text-base font-semibold text-zinc-900">
                Connected Website
              </h2>
              <p className="text-xs text-stone-500">
                Linked to your live storefront, orders, and customer directory
              </p>
            </div>
          </div>
          <div className="flex items-center gap-3">
            <span
              className={`text-xs font-medium whitespace-nowrap ${
                connection.syncStatus === 'connected'
                  ? 'text-emerald-700'
                  : 'text-amber-700'
              }`}
            >
              {connection.syncStatus === 'connected' ? 'Connected' : 'Paused'}
            </span>
            <a
              href={connection.domain}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-zinc-700 bg-white border border-stone-200 hover:bg-stone-50 rounded-lg transition-colors whitespace-nowrap"
            >
              <span>Open Website</span>
              <ExternalLink className="w-3.5 h-3.5" />
            </a>
          </div>
        </div>

        {statusMessage && (
          <div
            role="status"
            className="p-3 bg-emerald-50 border border-emerald-200 rounded-lg text-xs font-medium text-emerald-800 flex items-center gap-2"
          >
            <CheckCircle2 className="w-4 h-4 shrink-0" />
            <span>{statusMessage}</span>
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

        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4">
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
              placeholder="https://kcross-india-store.kcross-net.workers.dev"
              className="w-full h-10 px-3 text-sm font-mono bg-white border border-stone-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-rose-900/20"
            />
          </div>
          <div>
            <label
              htmlFor="conn-firestore-db"
              className="block text-xs font-medium text-zinc-800 mb-1.5"
            >
              Firestore Database ID (optional)
            </label>
            <input
              id="conn-firestore-db"
              type="text"
              value={firestoreDatabaseId}
              onChange={(e) => setFirestoreDatabaseId(e.target.value)}
              placeholder="(default) or custom DB ID"
              className="w-full h-10 px-3 text-sm font-mono bg-white border border-stone-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-rose-900/20"
            />
          </div>
        </div>

        {verifyInfo && (
          <div className="text-xs text-stone-600 flex flex-wrap items-center gap-x-4 gap-y-1 bg-stone-50 border border-stone-200 rounded-lg px-3.5 py-2.5">
            <span>
              <strong className="text-zinc-900">Title:</strong> {verifyInfo.title}
            </span>
            <span className="font-mono tabular-nums">
              HTTP {verifyInfo.statusCode} · {verifyInfo.latencyMs}ms
            </span>
          </div>
        )}

        <div className="bg-stone-50 border border-stone-200 rounded-lg px-3.5 py-2.5 space-y-2 text-xs">
          <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
            <div className="min-w-0">
              <span className="font-medium text-zinc-800">
                Website Orders &amp; Customers Receiver:
              </span>{' '}
              <code className="font-mono text-rose-900 break-all">
                {receiverEndpoint}
              </code>
            </div>
            <div className="flex flex-wrap items-center gap-2 shrink-0 self-start sm:self-auto">
              <button
                type="button"
                onClick={handleCopyReceiver}
                className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium text-zinc-700 bg-white border border-stone-200 hover:bg-stone-100 rounded-md transition-colors whitespace-nowrap"
              >
                {copiedEndpoint ? (
                  <>
                    <Check className="w-3.5 h-3.5 text-emerald-700" />
                    <span>Copied</span>
                  </>
                ) : (
                  <>
                    <Copy className="w-3.5 h-3.5" />
                    <span>Copy URL</span>
                  </>
                )}
              </button>
              {onTestWebhook && (
                <button
                  type="button"
                  disabled={testingWebhook}
                  onClick={async () => {
                    setTestingWebhook(true);
                    setError(null);
                    try {
                      await onTestWebhook();
                      setStatusMessage('Sent storefront webhook sync ping.');
                    } catch (err) {
                      setError(
                        err instanceof Error ? err.message : 'Failed to test webhook link.'
                      );
                    } finally {
                      setTestingWebhook(false);
                    }
                  }}
                  className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium text-zinc-700 bg-white border border-stone-200 hover:bg-stone-100 rounded-md transition-colors disabled:opacity-50 whitespace-nowrap"
                >
                  <span>{testingWebhook ? 'Pinging...' : 'Test Webhook Link'}</span>
                </button>
              )}
            </div>
          </div>

          <div className="pt-2 border-t border-stone-200/80 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
            <div className="min-w-0 flex items-center gap-2">
              <KeyRound className="w-3.5 h-3.5 text-stone-500 shrink-0" />
              <span className="font-medium text-zinc-800">Storefront Webhook Key:</span>
              <code className="font-mono text-stone-600">
                {connection.apiKey
                  ? `${connection.apiKey.slice(0, 10)}••••${connection.apiKey.slice(-4)}`
                  : 'Configured on server'}
              </code>
            </div>
            <div className="flex flex-wrap items-center gap-2 shrink-0 self-start sm:self-auto">
              <button
                type="button"
                onClick={async () => {
                  try {
                    await navigator.clipboard.writeText(connection.apiKey);
                    setCopiedStoreKey(true);
                    setTimeout(() => setCopiedStoreKey(false), 2000);
                  } catch {
                    // Clipboard restricted
                  }
                }}
                className="inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-medium text-zinc-700 bg-white border border-stone-200 hover:bg-stone-100 rounded-md whitespace-nowrap"
              >
                {copiedStoreKey ? (
                  <>
                    <Check className="w-3 h-3 text-emerald-700" />
                    <span>Copied Key</span>
                  </>
                ) : (
                  <>
                    <Copy className="w-3 h-3" />
                    <span>Copy Key</span>
                  </>
                )}
              </button>
              {onRotateWebhookKey && (
                <button
                  type="button"
                  disabled={rotatingKey}
                  onClick={async () => {
                    setRotatingKey(true);
                    setError(null);
                    try {
                      await onRotateWebhookKey();
                      setStatusMessage('Rotated storefront webhook key.');
                    } catch (err) {
                      setError(
                        err instanceof Error ? err.message : 'Failed to rotate key.'
                      );
                    } finally {
                      setRotatingKey(false);
                    }
                  }}
                  className="inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-medium text-zinc-700 bg-white border border-stone-200 hover:bg-stone-100 rounded-md disabled:opacity-50 whitespace-nowrap"
                >
                  <RefreshCw className={`w-3 h-3 ${rotatingKey ? 'animate-spin' : ''}`} />
                  <span>{rotatingKey ? 'Rotating...' : 'Rotate Key'}</span>
                </button>
              )}
            </div>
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
              Automatically sync product images, INR prices, orders, and customers
            </span>
          </label>

          <div className="flex flex-wrap items-center gap-2.5">
            <button
              type="button"
              disabled={verifying}
              onClick={handleVerify}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-zinc-700 bg-white border border-stone-200 hover:bg-stone-50 rounded-lg transition-colors disabled:opacity-50 whitespace-nowrap"
            >
              <RefreshCw
                className={`w-3.5 h-3.5 ${verifying ? 'animate-spin' : ''}`}
              />
              <span>{verifying ? 'Verifying...' : 'Verify Live Link'}</span>
            </button>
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

      {/* App Cloud Firestore & Google Workspace Sync */}
      <section
        aria-label="Cloud Firestore Workspace Sync"
        className="bg-white border border-stone-200 rounded-lg p-6 space-y-4"
      >
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="flex items-start gap-3">
            <div className="w-9 h-9 rounded-lg bg-red-50/80 border border-red-100 flex items-center justify-center shrink-0">
              <Cloud className="w-4 h-4 text-red-600" />
            </div>
            <div>
              <h3 className="text-base font-semibold text-zinc-900">
                Cloud Firestore &amp; Pipeline Workspace
              </h3>
              <p className="text-xs text-stone-500">
                Project <span className="font-mono text-zinc-700">{FIREBASE_PROJECT_ID}</span> · DB{' '}
                <span className="font-mono text-zinc-700">{FIRESTORE_DATABASE_ID}</span>
              </p>
            </div>
          </div>

          <a
            href={webhookConsoleUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-zinc-700 bg-white border border-stone-200 hover:bg-stone-50 rounded-lg transition-colors whitespace-nowrap"
          >
            <span>Open Firestore Console</span>
            <ExternalLink className="w-3.5 h-3.5" />
          </a>
        </div>

        {workspaceError && (
          <div
            role="alert"
            className="p-3 bg-red-50 border border-red-200 rounded-lg text-xs font-medium text-red-800"
          >
            {workspaceError}
          </div>
        )}

        {firebaseUser ? (
          <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4 bg-stone-50 border border-stone-200 rounded-lg p-4">
            <div className="space-y-0.5 min-w-0">
              <div className="text-sm font-medium text-zinc-900 truncate">
                {firebaseUser.displayName || firebaseUser.email}
              </div>
              <div className="text-xs font-mono text-stone-500 truncate">
                {firebaseUser.email} · UID: {firebaseUser.uid}
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2 shrink-0">
              {onFirebaseSyncStore && (
                <button
                  type="button"
                  disabled={firebaseSyncing}
                  onClick={async () => {
                    setWorkspaceError(null);
                    try {
                      await onFirebaseSyncStore();
                    } catch (err) {
                      setWorkspaceError(
                        err instanceof Error
                          ? err.message
                          : 'Failed to sync store to Cloud Firestore.'
                      );
                    }
                  }}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-white bg-rose-900 hover:bg-rose-950 rounded-lg transition-colors disabled:opacity-50 whitespace-nowrap"
                >
                  <UploadCloud className="w-3.5 h-3.5" />
                  <span>{firebaseSyncing ? 'Syncing Firestore...' : 'Sync Store to Firestore'}</span>
                </button>
              )}
              {onFirebaseSignOut && (
                <button
                  type="button"
                  onClick={onFirebaseSignOut}
                  className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-zinc-700 bg-white border border-stone-200 hover:bg-stone-100 rounded-lg transition-colors whitespace-nowrap"
                >
                  <LogOut className="w-3.5 h-3.5" />
                  <span>Sign Out</span>
                </button>
              )}
            </div>
          </div>
        ) : (
          <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 bg-stone-50 border border-stone-200 rounded-lg p-4">
            <p className="text-xs text-stone-600">
              Sign in with Google to persist products, orders, and customers to Cloud Firestore and run live Firestore Pipelines.
            </p>
            {onFirebaseGoogleSignIn && (
              <button
                type="button"
                onClick={async () => {
                  setWorkspaceError(null);
                  try {
                    await onFirebaseGoogleSignIn();
                  } catch (err) {
                    setWorkspaceError(
                      err instanceof Error ? err.message : 'Google sign-in failed.'
                    );
                  }
                }}
                className="px-4 py-2 text-xs font-medium text-white bg-zinc-900 hover:bg-rose-900 rounded-lg transition-colors whitespace-nowrap shrink-0"
              >
                Continue with Google
              </button>
            )}
          </div>
        )}
      </section>

      {/* Website User Account & Live Order Sync */}
      <section
        aria-label="Website User Account Order Receiver"
        className="bg-white border border-stone-200 rounded-lg p-6 space-y-4"
      >
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="flex items-start gap-3">
            <div className="w-9 h-9 rounded-lg bg-red-50/80 border border-red-100 flex items-center justify-center shrink-0">
              <UserCheck className="w-4 h-4 text-red-600" />
            </div>
            <div>
              <h3 className="text-base font-semibold text-zinc-900">
                Website User Account Order Sync
              </h3>
              <p className="text-xs text-stone-500">
                Sign in with your{' '}
                <span className="font-mono text-zinc-700">
                  {connection.domain.replace(/^https?:\/\//, '')}
                </span>{' '}
                account to receive all placed orders and customer details in real time
              </p>
            </div>
          </div>

          {websiteFirebaseConfig ? (
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-xs font-mono text-stone-600">
                Project: {websiteFirebaseConfig.projectId}
                {websiteFirebaseConfig.firestoreDatabaseId
                  ? ` · DB: ${websiteFirebaseConfig.firestoreDatabaseId}`
                  : ' · DB: (default)'}
              </span>
              {firestoreDatabaseReady === true && (
                <span className="inline-flex items-center gap-1 text-xs font-medium text-emerald-700 whitespace-nowrap">
                  <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
                  <span>Firestore Active</span>
                </span>
              )}
              {firestoreDatabaseReady === false && (
                <span className="text-xs font-medium text-amber-700 whitespace-nowrap">
                  · DB Missing
                </span>
              )}
              <button
                type="button"
                disabled={checkingFirestore}
                onClick={handleRecheckFirestore}
                className="inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-medium text-zinc-700 bg-white border border-stone-200 hover:bg-stone-50 rounded-md transition-colors disabled:opacity-50"
              >
                <RefreshCw
                  className={`w-3 h-3 ${checkingFirestore ? 'animate-spin' : ''}`}
                />
                <span>{checkingFirestore ? 'Checking...' : 'Re-check Firestore'}</span>
              </button>
            </div>
          ) : (
            <button
              type="button"
              onClick={() => onDetectWebsiteFirebase(true)}
              className="px-3 py-1.5 text-xs font-medium text-zinc-700 bg-white border border-stone-200 hover:bg-stone-50 rounded-lg transition-colors"
            >
              Detect Website Auth
            </button>
          )}
        </div>

        {(authError || websiteFirebaseError) && (
          <div
            role="alert"
            className="p-3 bg-red-50 border border-red-200 rounded-lg text-xs font-medium text-red-800"
          >
            {authError || websiteFirebaseError}
          </div>
        )}

        {(websiteSyncWarning || firestoreDatabaseReady === false) && (
          <div
            role="status"
            className="p-3.5 bg-amber-50 border border-amber-200 rounded-lg flex flex-col lg:flex-row lg:items-center lg:justify-between gap-3 text-xs text-amber-900"
          >
            <div className="flex items-start gap-2">
              <AlertTriangle className="w-4 h-4 text-amber-700 shrink-0 mt-0.5" />
              <span>
                {websiteSyncWarning ||
                  `Firebase project ${websiteFirebaseConfig?.projectId || 'protean-glyph-35v9p'} does not have a Cloud Firestore (${connection.firestoreDatabaseId?.trim() || '(default)'}) database provisioned yet, so orders placed on the website cannot be fetched from Firestore. Create Firestore or sync website localStorage orders directly with the 1-Click Sync Script.`}
              </span>
            </div>
            <div className="flex flex-wrap items-center gap-2 shrink-0 self-start lg:self-auto">
              {firestoreDatabaseReady === false && (
                <a
                  href={buildFirestoreSetupUrl(
                    websiteFirebaseConfig?.projectId || 'protean-glyph-35v9p'
                  )}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-amber-950 bg-white border border-amber-300 hover:bg-amber-100/60 rounded-md whitespace-nowrap"
                >
                  <span>Create Firestore DB</span>
                  <ExternalLink className="w-3 h-3" />
                </a>
              )}
              <button
                type="button"
                onClick={handleCopySyncScript}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-white bg-rose-900 hover:bg-rose-950 rounded-md whitespace-nowrap"
              >
                {copiedSyncScript ? (
                  <>
                    <Check className="w-3.5 h-3.5" />
                    <span>Copied Sync Script</span>
                  </>
                ) : (
                  <>
                    <Copy className="w-3.5 h-3.5" />
                    <span>Copy Browser Sync Script</span>
                  </>
                )}
              </button>
            </div>
          </div>
        )}

        {websiteSyncStatus && (
          <div
            role="status"
            className="p-3 bg-emerald-50 border border-emerald-200 rounded-lg text-xs font-medium text-emerald-800 flex items-center gap-2"
          >
            <CheckCircle2 className="w-4 h-4 shrink-0" />
            <span>{websiteSyncStatus}</span>
          </div>
        )}

        {websiteUser ? (
          <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4 bg-stone-50 border border-stone-200 rounded-lg p-4">
            <div className="space-y-0.5 min-w-0">
              <div className="text-sm font-medium text-zinc-900 truncate">
                {websiteUser.displayName || websiteUser.email || 'Connected Website Account'}
              </div>
              <div className="text-xs font-mono text-stone-500 truncate">
                {websiteUser.email} · UID: {websiteUser.uid}
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2 shrink-0">
              <button
                type="button"
                disabled={websiteSyncing}
                onClick={onWebsiteSyncNow}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-white bg-rose-900 hover:bg-rose-950 rounded-lg transition-colors disabled:opacity-50 whitespace-nowrap"
              >
                <RefreshCw
                  className={`w-3.5 h-3.5 ${websiteSyncing ? 'animate-spin' : ''}`}
                />
                <span>{websiteSyncing ? 'Syncing...' : 'Sync Account Orders'}</span>
              </button>
              <button
                type="button"
                onClick={onWebsiteSignOut}
                className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-zinc-700 bg-white border border-stone-200 hover:bg-stone-100 rounded-lg transition-colors whitespace-nowrap"
              >
                <LogOut className="w-3.5 h-3.5" />
                <span>Sign Out</span>
              </button>
            </div>
          </div>
        ) : (
          <form
            onSubmit={handleAccountEmailSubmit}
            className="grid grid-cols-1 md:grid-cols-[1fr_1fr_auto_auto] gap-3 items-end"
          >
            <div>
              <label
                htmlFor="website-acct-email"
                className="block text-xs font-medium text-zinc-800 mb-1.5"
              >
                Website Account Email
              </label>
              <input
                id="website-acct-email"
                type="email"
                required
                value={accountEmail}
                onChange={(e) => setAccountEmail(e.target.value)}
                placeholder="you@example.com"
                className="w-full h-10 px-3 text-sm bg-white border border-stone-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-rose-900/20"
              />
            </div>

            <div>
              <label
                htmlFor="website-acct-password"
                className="block text-xs font-medium text-zinc-800 mb-1.5"
              >
                Password
              </label>
              <input
                id="website-acct-password"
                type="password"
                required
                value={accountPassword}
                onChange={(e) => setAccountPassword(e.target.value)}
                placeholder="Website account password"
                className="w-full h-10 px-3 text-sm bg-white border border-stone-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-rose-900/20"
              />
            </div>

            <button
              type="submit"
              disabled={authSubmitting || !websiteFirebaseConfig}
              className="h-10 px-4 text-xs font-medium text-white bg-zinc-900 hover:bg-rose-900 rounded-lg transition-colors disabled:opacity-50 whitespace-nowrap"
            >
              {authSubmitting ? 'Signing In...' : 'Connect Account'}
            </button>

            <button
              type="button"
              disabled={authSubmitting || !websiteFirebaseConfig}
              onClick={handleAccountGoogle}
              className="h-10 px-4 text-xs font-medium text-zinc-800 bg-white border border-stone-200 hover:bg-stone-50 rounded-lg transition-colors disabled:opacity-50 whitespace-nowrap"
            >
              Continue with Google
            </button>
          </form>
        )}
      </section>

      {/* Embedded Live Storefront */}
      <section
        aria-label="Connected Website Live Storefront"
        className="space-y-3"
      >
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
          <div>
            <h3 className="text-sm font-semibold text-zinc-900">
              Live Storefront
            </h3>
            <p className="text-xs text-stone-500">
              Connected to{' '}
              <a
                href={connection.domain}
                target="_blank"
                rel="noopener noreferrer"
                className="font-mono text-rose-900 hover:underline"
              >
                {connection.domain}
              </a>
            </p>
          </div>

          <div className="flex items-center gap-1">
            <button
              type="button"
              onClick={() => setViewportMode('desktop')}
              aria-label="Desktop preview"
              className={`p-2 rounded-lg border transition-colors ${
                viewportMode === 'desktop'
                  ? 'bg-zinc-900 text-white border-zinc-900'
                  : 'bg-white text-zinc-600 border-stone-200 hover:bg-stone-50'
              }`}
            >
              <Monitor className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              onClick={() => setViewportMode('mobile')}
              aria-label="Mobile preview"
              className={`p-2 rounded-lg border transition-colors ${
                viewportMode === 'mobile'
                  ? 'bg-zinc-900 text-white border-zinc-900'
                  : 'bg-white text-zinc-600 border-stone-200 hover:bg-stone-50'
              }`}
            >
              <Smartphone className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              onClick={() => setFrameKey((k) => k + 1)}
              aria-label="Reload live website"
              className="p-2 rounded-lg bg-white text-zinc-600 border border-stone-200 hover:bg-stone-50 transition-colors"
            >
              <RefreshCw className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>

        <div className="bg-stone-100 border border-stone-200 rounded-xl overflow-hidden">
          <div className="bg-white border-b border-stone-200 px-4 py-2 flex items-center justify-between gap-3 text-xs">
            <span className="font-mono text-stone-600 truncate">
              {connection.domain}
            </span>
            <a
              href={connection.domain}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1 font-medium text-rose-900 hover:underline whitespace-nowrap shrink-0"
            >
              <span>Open in new tab</span>
              <ExternalLink className="w-3 h-3" />
            </a>
          </div>
          <div className="flex justify-center bg-stone-200/50">
            <iframe
              key={`${connection.domain}-${frameKey}`}
              src={connection.domain}
              title={`Live storefront for ${connection.storeName}`}
              className={`bg-white border-0 transition-all duration-200 ${
                viewportMode === 'mobile'
                  ? 'w-[390px] h-[700px] border-x border-stone-300 shadow-sm'
                  : 'w-full h-[700px]'
              }`}
            />
          </div>
        </div>
      </section>
    </div>
  );
};
