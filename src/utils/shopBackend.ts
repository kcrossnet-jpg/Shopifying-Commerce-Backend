import type { OrderRecord, OrderStatus, StoreBootstrapPayload } from '../types/store';

export const ALLOWED_ORDER_TRANSITIONS: Record<OrderStatus, OrderStatus[]> = {
  pending_payment: ['paid', 'cancelled'],
  paid: ['shipped', 'cancelled'],
  shipped: ['delivered'],
  delivered: [],
  cancelled: [],
};

export function inrToPaise(inr: number): number {
  if (!Number.isFinite(inr) || inr < 0) return 0;
  return Math.round(inr * 100);
}

export function paiseToINR(paise: number): number {
  if (!Number.isFinite(paise) || paise < 0) return 0;
  return Math.round(paise) / 100;
}

export function getAllowedOrderTransitions(current: OrderStatus): OrderStatus[] {
  return ALLOWED_ORDER_TRANSITIONS[current] ?? [];
}

export function canTransitionOrderStatus(
  current: OrderStatus,
  next: OrderStatus
): boolean {
  return getAllowedOrderTransitions(current).includes(next);
}

export function formatOrderStatusLabel(status: OrderStatus): string {
  switch (status) {
    case 'pending_payment':
      return 'Pending Payment';
    case 'paid':
      return 'Paid';
    case 'shipped':
      return 'Shipped';
    case 'delivered':
      return 'Delivered';
    case 'cancelled':
      return 'Cancelled';
  }
}

export function normalizeWebsitePaymentMethod(
  raw: unknown
): 'COD' | 'UPI' | 'ONLINE' {
  const val = String(raw || '')
    .trim()
    .toUpperCase();
  if (val === 'COD' || val.includes('CASH')) return 'COD';
  if (val === 'ONLINE' || val.includes('CARD') || val.includes('NETBANKING')) {
    return 'ONLINE';
  }
  return 'UPI';
}

export function mapWebsiteOrderStatus(
  rawStatus: unknown,
  paymentMethod: 'COD' | 'UPI' | 'ONLINE'
): OrderStatus {
  const val = String(rawStatus || '')
    .trim()
    .toLowerCase();
  if (val === 'cancelled' || val === 'canceled') return 'cancelled';
  if (val === 'delivered') return 'delivered';
  if (val === 'shipped' || val === 'dispatched' || val === 'in transit' || val === 'in_transit') {
    return 'shipped';
  }
  if (
    val === 'paid' ||
    val === 'confirmed' ||
    val === 'packed' ||
    val === 'captured' ||
    val === 'completed'
  ) {
    return 'paid';
  }
  if (val === 'pending' || val === 'pending_payment' || val === 'awaiting_payment') {
    return 'pending_payment';
  }
  return paymentMethod === 'ONLINE' ? 'pending_payment' : 'paid';
}

export interface NormalizedWebsiteLineItem {
  productId?: string;
  sku?: string;
  title: string;
  price: number;
  quantity: number;
}

export function parseItemsSummary(
  summary: string,
  fallbackTotal: number
): NormalizedWebsiteLineItem[] {
  const parts = summary
    .split(',')
    .map((p) => p.trim())
    .filter(Boolean);
  if (parts.length === 0) {
    return [
      {
        title: 'Website Order Item',
        sku: 'WEB-ITEM',
        price: Math.max(0, fallbackTotal),
        quantity: 1,
      },
    ];
  }

  const parsed = parts.map((part) => {
    const qtyMatch = part.match(/^(.+?)\s*[×xX*]\s*(\d+)$/);
    if (qtyMatch) {
      return {
        title: qtyMatch[1].trim(),
        quantity: Math.max(1, parseInt(qtyMatch[2], 10)),
      };
    }
    return { title: part, quantity: 1 };
  });

  const totalUnits = parsed.reduce((sum, item) => sum + item.quantity, 0) || 1;
  const perUnit = fallbackTotal > 0 ? Math.round((fallbackTotal / totalUnits) * 100) / 100 : 0;
  let runningTotal = 0;

  return parsed.map((item, idx) => {
    if (idx === parsed.length - 1 && fallbackTotal > 0) {
      const remaining = Math.max(0, Math.round((fallbackTotal - runningTotal) * 100) / 100);
      const unitPrice = Math.round((remaining / item.quantity) * 100) / 100;
      return {
        title: item.title,
        sku: 'WEB-ITEM',
        price: unitPrice,
        quantity: item.quantity,
      };
    }
    runningTotal += perUnit * item.quantity;
    return {
      title: item.title,
      sku: 'WEB-ITEM',
      price: perUnit,
      quantity: item.quantity,
    };
  });
}

export interface NormalizedWebsiteOrder {
  orderNumber?: string;
  customerName: string;
  customerEmail: string;
  phone: string;
  address: string;
  city?: string;
  state?: string;
  postalCode: string;
  paymentMethod: 'COD' | 'UPI' | 'ONLINE';
  status: OrderStatus;
  paymentRef: string | null;
  sourceWebsite: string;
  totalAmount?: number;
  placedAt?: string;
  items: NormalizedWebsiteLineItem[];
}

export function normalizeWebsiteOrderPayload(
  raw: unknown,
  fallbackDomain: string
): { valid: true; data: NormalizedWebsiteOrder } | { valid: false; error: string } {
  if (!raw || typeof raw !== 'object') {
    return { valid: false, error: 'Order payload must be a JSON object.' };
  }
  const obj = raw as Record<string, unknown>;

  const rawEmail = String(
    obj.customerEmail ?? obj.recipientEmail ?? obj.email ?? ''
  )
    .trim()
    .toLowerCase();
  const rawName = String(obj.customerName ?? obj.name ?? '').trim();
  const rawPhone = String(obj.phone ?? obj.phoneNumber ?? '').trim();

  if (!rawName && !rawEmail) {
    return {
      valid: false,
      error: 'Customer name or email is required to receive a website order.',
    };
  }

  const customerName =
    rawName || rawEmail.split('@')[0] || 'Website Customer';
  const customerEmail =
    rawEmail ||
    `${customerName.toLowerCase().replace(/[^a-z0-9]+/g, '.')}@customer.kcross.in`;

  const paymentMethod = normalizeWebsitePaymentMethod(obj.paymentMethod);
  const status = mapWebsiteOrderStatus(obj.status, paymentMethod);
  const rawTotal = Number(obj.totalAmount ?? obj.total ?? 0);
  const totalAmount = Number.isFinite(rawTotal) && rawTotal >= 0 ? rawTotal : 0;

  let items: NormalizedWebsiteLineItem[] = [];
  if (Array.isArray(obj.items) && obj.items.length > 0) {
    items = obj.items
      .filter((it): it is Record<string, unknown> => Boolean(it && typeof it === 'object'))
      .map((it) => ({
        productId: typeof it.productId === 'string' ? it.productId.trim() : undefined,
        sku: typeof it.sku === 'string' ? it.sku.trim().toUpperCase() : undefined,
        title: String(it.title ?? it.name ?? 'Website Product').trim(),
        price: Math.max(0, Number(it.price ?? 0) || 0),
        quantity: Math.max(1, Math.floor(Number(it.quantity ?? 1) || 1)),
      }));
  } else if (Array.isArray(obj.itemSnapshots) && obj.itemSnapshots.length > 0) {
    items = obj.itemSnapshots
      .filter((it): it is Record<string, unknown> => Boolean(it && typeof it === 'object'))
      .map((it) => {
        const name = String(it.name ?? it.title ?? 'Website Product').trim();
        const variant =
          typeof it.variantLabel === 'string' && it.variantLabel.trim()
            ? ` (${it.variantLabel.trim()})`
            : '';
        return {
          productId: typeof it.productId === 'string' ? it.productId.trim() : undefined,
          sku:
            typeof it.productId === 'string' && it.productId.trim()
              ? it.productId.trim().toUpperCase().slice(0, 24)
              : 'WEB-ITEM',
          title: `${name}${variant}`,
          price: Math.max(0, Number(it.price ?? 0) || 0),
          quantity: Math.max(1, Math.floor(Number(it.quantity ?? 1) || 1)),
        };
      });
  } else if (typeof obj.itemsSummary === 'string' && obj.itemsSummary.trim()) {
    items = parseItemsSummary(obj.itemsSummary, totalAmount);
  } else if (totalAmount > 0) {
    items = [
      {
        title: 'Website Order',
        sku: 'WEB-ITEM',
        price: totalAmount,
        quantity: 1,
      },
    ];
  }

  if (items.length === 0) {
    return {
      valid: false,
      error: 'Order items or itemsSummary with total is required.',
    };
  }

  const sourceWebsite =
    typeof obj.sourceWebsite === 'string' && obj.sourceWebsite.trim()
      ? obj.sourceWebsite.trim()
      : fallbackDomain;

  return {
    valid: true,
    data: {
      orderNumber:
        typeof obj.orderNumber === 'string' && obj.orderNumber.trim()
          ? obj.orderNumber.trim()
          : undefined,
      customerName,
      customerEmail,
      phone: rawPhone || '—',
      address: String(obj.address ?? '').trim() || 'Online Website Order',
      city: typeof obj.city === 'string' && obj.city.trim() ? obj.city.trim() : undefined,
      state: typeof obj.state === 'string' && obj.state.trim() ? obj.state.trim() : undefined,
      postalCode: String(obj.postalCode ?? obj.pinCode ?? '').trim() || '—',
      paymentMethod,
      status,
      paymentRef:
        typeof obj.paymentRef === 'string' && obj.paymentRef.trim()
          ? obj.paymentRef.trim()
          : null,
      sourceWebsite,
      totalAmount: totalAmount > 0 ? totalAmount : undefined,
      placedAt:
        typeof obj.placedAt === 'string' && obj.placedAt.trim()
          ? obj.placedAt.trim()
          : undefined,
      items,
    },
  };
}

export const DEFAULT_FIRESTORE_DATABASE_ID =
  'ai-studio-kcrossindiastore-38a9aa78-ebf4-46d3-97b9-77d621ff37a0';

export interface WebsiteFirebaseConfig {
  apiKey: string;
  authDomain: string;
  projectId: string;
  storageBucket?: string;
  messagingSenderId?: string;
  appId: string;
  firestoreDatabaseId?: string;
}

export function extractPublicFirebaseConfigFromBundle(
  bundleText: string
): WebsiteFirebaseConfig | null {
  const match = bundleText.match(
    /apiKey:[`"']([^`"']+)[`"'],\s*authDomain:[`"']([^`"']+)[`"'],\s*projectId:[`"']([^`"']+)[`"'],\s*storageBucket:[`"']([^`"']*)[`"'],\s*messagingSenderId:[`"']([^`"']*)[`"'],\s*appId:[`"']([^`"']+)[`"'](?:,\s*firestoreDatabaseId:[`"']([^`"']*)[`"'])?/
  );
  if (!match) return null;
  const [, apiKey, authDomain, projectId, storageBucket, messagingSenderId, appId, firestoreDatabaseId] = match;
  if (!apiKey || !projectId || !appId) return null;
  return {
    apiKey,
    authDomain: authDomain || `${projectId}.firebaseapp.com`,
    projectId,
    ...(storageBucket ? { storageBucket } : {}),
    ...(messagingSenderId ? { messagingSenderId } : {}),
    appId,
    ...(firestoreDatabaseId ? { firestoreDatabaseId } : {}),
  };
}

export function validateBackupPayload(
  input: unknown
): { valid: true; data: StoreBootstrapPayload } | { valid: false; error: string } {
  if (!input || typeof input !== 'object') {
    return { valid: false, error: 'Backup file must be a JSON object.' };
  }
  const obj = input as Partial<StoreBootstrapPayload>;
  if (!Array.isArray(obj.products)) {
    return { valid: false, error: 'Backup is missing a valid products array.' };
  }
  if (!obj.connection || typeof obj.connection !== 'object') {
    return { valid: false, error: 'Backup is missing store connection metadata.' };
  }

  const normalized: StoreBootstrapPayload = {
    products: obj.products,
    priceLogs: Array.isArray(obj.priceLogs) ? obj.priceLogs : [],
    inventoryMovements: Array.isArray(obj.inventoryMovements)
      ? obj.inventoryMovements
      : [],
    customers: Array.isArray(obj.customers) ? obj.customers : [],
    orders: Array.isArray(obj.orders) ? obj.orders : [],
    connection: obj.connection,
    webhookLogs: Array.isArray(obj.webhookLogs) ? obj.webhookLogs : [],
  };

  return { valid: true, data: normalized };
}

export function parseAndValidateJsonText(
  rawText: string
): { valid: true; data: StoreBootstrapPayload } | { valid: false; error: string } {
  const trimmed = rawText.trim();
  if (!trimmed) {
    return { valid: false, error: 'JSON content cannot be empty.' };
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(trimmed);
  } catch (err) {
    return {
      valid: false,
      error: err instanceof Error ? `Invalid JSON syntax: ${err.message}` : 'Invalid JSON syntax.',
    };
  }
  return validateBackupPayload(parsed);
}

export function formatFileSize(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 B';
  if (bytes < 1024) return `${Math.round(bytes)} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export type JsonCollectionFilter =
  | 'all'
  | 'products'
  | 'orders'
  | 'customers'
  | 'connection';

export function extractCollectionJson(
  db: StoreBootstrapPayload,
  filter: JsonCollectionFilter
): string {
  if (filter === 'all') {
    return JSON.stringify(db, null, 2);
  }
  return JSON.stringify(db[filter], null, 2);
}

function sqlEscape(value: string | null | undefined): string {
  if (value === null || value === undefined) return 'NULL';
  return `'${String(value).replace(/'/g, "''")}'`;
}

export function generateSqlBackupDump(db: StoreBootstrapPayload): string {
  const lines: string[] = [
    '-- Shopifying / KCross India Beauty Store PostgreSQL Backup',
    `-- Exported at: ${new Date().toISOString()}`,
    'BEGIN;',
    '',
  ];

  const categories = Array.from(new Set(db.products.map((p) => p.category)));
  for (const cat of categories) {
    const slug = cat.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
    lines.push(
      `INSERT INTO categories (name, slug) VALUES (${sqlEscape(cat)}, ${sqlEscape(slug)}) ON CONFLICT (slug) DO NOTHING;`
    );
  }
  lines.push('');

  for (const p of db.products) {
    const pricePaise = inrToPaise(p.price);
    const active = p.status === 'active' ? 'true' : 'false';
    lines.push(
      `INSERT INTO products (sku, name, slug, description, price_paise, is_active) VALUES (${sqlEscape(p.sku)}, ${sqlEscape(p.title)}, ${sqlEscape(p.handle)}, ${sqlEscape(p.description)}, ${pricePaise}, ${active}) ON CONFLICT (sku) DO UPDATE SET name = EXCLUDED.name, price_paise = EXCLUDED.price_paise, is_active = EXCLUDED.is_active;`
    );
    lines.push(
      `INSERT INTO inventory (product_id, quantity, reorder_level) SELECT id, ${Math.max(0, Math.floor(p.stock))}, ${Math.max(0, Math.floor(p.reorderLevel ?? 5))} FROM products WHERE sku = ${sqlEscape(p.sku)} ON CONFLICT (product_id) DO UPDATE SET quantity = EXCLUDED.quantity, reorder_level = EXCLUDED.reorder_level;`
    );
  }
  lines.push('');

  for (const c of db.customers) {
    lines.push(
      `INSERT INTO customers (email, password_hash, name, phone) VALUES (${sqlEscape(c.email)}, ${sqlEscape('__BACKUP_IMPORTED__')}, ${sqlEscape(c.name)}, ${sqlEscape(c.phone)}) ON CONFLICT (email) DO NOTHING;`
    );
  }
  lines.push('');
  lines.push('COMMIT;');
  return lines.join('\n');
}

export function escapeCsvField(value: unknown): string {
  if (value === null || value === undefined) return '';
  const str = String(value);
  if (/[",\r\n]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

export function generateOrdersCsv(orders: OrderRecord[]): string {
  const headers = [
    'Order Number',
    'Placed At',
    'Customer Name',
    'Customer Email',
    'Phone',
    'Address',
    'City',
    'State',
    'PIN Code',
    'Items',
    'Total Units',
    'Payment Method',
    'Status',
    'Refund Required',
    'Total (INR)',
    'Source Website',
  ];

  const rows = orders.map((order) => {
    const itemsSummary = order.items
      .map((item) => `${item.title} × ${item.quantity}`)
      .join('; ');
    const totalUnits = order.items.reduce((sum, item) => sum + item.quantity, 0);

    return [
      order.orderNumber,
      order.createdAt,
      order.customerName,
      order.customerEmail || '',
      order.phone,
      order.address,
      order.city || '',
      order.state || '',
      order.postalCode,
      itemsSummary,
      totalUnits,
      order.paymentMethod,
      formatOrderStatusLabel(order.status),
      order.refundRequired ? 'Yes' : 'No',
      Number.isFinite(order.totalAmount) ? order.totalAmount.toFixed(2) : '0.00',
      order.sourceWebsite || '',
    ]
      .map(escapeCsvField)
      .join(',');
  });

  return [headers.map(escapeCsvField).join(','), ...rows].join('\r\n');
}

export function classifyWebsiteFirestoreError(error: unknown): {
  kind: 'missing_database' | 'permission_denied' | 'offline' | 'unknown';
  userMessage: string;
} {
  const raw = error instanceof Error ? error.message : String(error ?? '');
  const lower = raw.toLowerCase();

  if (
    lower.includes('not_found') ||
    lower.includes('not-found') ||
    lower.includes('does not exist') ||
    (lower.includes('database') && lower.includes('not found'))
  ) {
    return {
      kind: 'missing_database',
      userMessage:
        'Cloud Firestore (default) database is not provisioned on the website Firebase project yet, so cloud orders cannot be pulled automatically.',
    };
  }

  if (
    lower.includes('permission-denied') ||
    lower.includes('permission_denied') ||
    lower.includes('insufficient permissions')
  ) {
    return {
      kind: 'permission_denied',
      userMessage:
        'Firestore security rules blocked reading this account path. Sign in with the customer account owner or send orders to the Receiver webhook.',
    };
  }

  if (
    lower.includes('unavailable') ||
    lower.includes('client is offline') ||
    lower.includes('network')
  ) {
    return {
      kind: 'offline',
      userMessage:
        'Could not reach Cloud Firestore right now (database missing or offline).',
    };
  }

  return {
    kind: 'unknown',
    userMessage: raw || 'Unable to read website Firestore orders.',
  };
}

export function parseWebsiteOrdersImport(
  rawText: string
): { valid: true; orders: Array<Record<string, unknown>> } | { valid: false; error: string } {
  const trimmed = rawText.trim();
  if (!trimmed) {
    return { valid: false, error: 'Paste website order JSON before importing.' };
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(trimmed);
  } catch (err) {
    return {
      valid: false,
      error:
        err instanceof Error
          ? `Invalid JSON: ${err.message}`
          : 'Invalid JSON format.',
    };
  }

  if (Array.isArray(parsed)) {
    const rows = parsed.filter(
      (item): item is Record<string, unknown> =>
        Boolean(item && typeof item === 'object' && !Array.isArray(item))
    );
    if (rows.length === 0) {
      return { valid: false, error: 'Order array contains no valid order objects.' };
    }
    return { valid: true, orders: rows };
  }

  if (parsed && typeof parsed === 'object') {
    const obj = parsed as Record<string, unknown>;
    if (Array.isArray(obj.orders)) {
      const rows = obj.orders.filter(
        (item): item is Record<string, unknown> =>
          Boolean(item && typeof item === 'object' && !Array.isArray(item))
      );
      if (rows.length === 0) {
        return { valid: false, error: 'The orders array is empty.' };
      }
      return { valid: true, orders: rows };
    }
    return { valid: true, orders: [obj] };
  }

  return { valid: false, error: 'Expected a JSON order object or an array of orders.' };
}

export function buildFirestoreSetupUrl(projectId?: string | null): string {
  const clean = projectId?.trim();
  if (!clean) return 'https://console.cloud.google.com/datastore/setup';
  return `https://console.cloud.google.com/datastore/setup?project=${encodeURIComponent(clean)}`;
}

export function buildStorefrontExtractorScript(importUrl: string): string {
  const safeUrl = JSON.stringify(importUrl);
  return `(() => { const orders = []; for (let i = 0; i < localStorage.length; i++) { const k = localStorage.key(i); if (k && (k === 'bf_orders' || k.startsWith('bf_orders::'))) { try { const parsed = JSON.parse(localStorage.getItem(k) || '[]'); if (Array.isArray(parsed)) orders.push(...parsed); else if (parsed && Array.isArray(parsed.orders)) orders.push(...parsed.orders); } catch {} } } if (!orders.length) { console.warn('No storefront orders found in localStorage (bf_orders::*).'); return; } fetch(${safeUrl}, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ orders, sourceWebsite: location.origin }) }).then(r => r.json()).then(d => console.log('Synced orders to Shopifying:', d)).catch(e => console.error('Sync failed:', e)); })()`;
}

export function buildWebsiteSyncWarning(opts: {
  domain: string;
  scope: 'products' | 'pricing' | 'inventory' | 'orders' | 'customers';
  importedCount: number;
  apiEndpointAvailable: boolean;
  firestoreDatabaseReady: boolean | null;
  firestoreProjectId?: string;
  firestoreDatabaseId?: string;
  storefrontBundleMissingDbId?: boolean;
}): string | null {
  if (opts.scope !== 'orders' && opts.scope !== 'customers') {
    return null;
  }
  if (opts.importedCount > 0 || opts.apiEndpointAvailable) {
    return null;
  }
  const host = opts.domain.replace(/^https?:\/\//, '');
  const dbLabel = opts.firestoreDatabaseId?.trim() || '(default)';
  if (opts.firestoreDatabaseReady === false) {
    return `${host} is a static storefront (no /api/${opts.scope} JSON API) and Firebase project ${opts.firestoreProjectId || 'configured'} has no Cloud Firestore (${dbLabel}) database provisioned yet. Create Firestore or sync orders via Browser Sync Script / Import Website Orders.`;
  }
  if (opts.firestoreDatabaseReady === true && opts.storefrontBundleMissingDbId) {
    return `Firestore database ${dbLabel} is active on ${opts.firestoreProjectId || 'configured'}, but ${host} is currently built with an empty firestoreDatabaseId ("") so placed storefront orders remain in browser localStorage (0 rows in Firestore). Use the Browser Sync Script or Import Website Orders to pull them here.`;
  }
  return `${host} does not expose a public /api/${opts.scope} JSON feed (returned HTML). Sign in under Connected Website → Website User Account Order Sync, use Webhook Receiver, or Import Website Orders.`;
}
