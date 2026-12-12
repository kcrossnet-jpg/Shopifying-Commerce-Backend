import 'dotenv/config';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import express, { type NextFunction, type Request, type Response } from 'express';
import { createServer as createViteServer } from 'vite';
import type {
  AdminUserRecord,
  CustomerRecord,
  InventoryMovement,
  OrderRecord,
  OrderStatus,
  PriceChangeLog,
  Product,
  ProductImage,
  SanitizedAuthStore,
  StoreBootstrapPayload,
  StoreConnection,
  WebhookEvent,
  WebsiteAccountRecord,
} from './src/types/store';
import {
  applyBulkPriceRule,
  calculateDiscountPercent,
  getPrimaryImage,
  slugifyHandle,
  validateProductInput,
  type BulkPriceRule,
} from './src/utils/pricing';
import {
  buildWebsiteSyncWarning,
  canTransitionOrderStatus,
  DEFAULT_FIRESTORE_DATABASE_ID,
  extractPublicFirebaseConfigFromBundle,
  generateSqlBackupDump,
  inrToPaise,
  normalizeWebsiteOrderPayload,
  validateBackupPayload,
  type WebsiteFirebaseConfig,
} from './src/utils/shopBackend';
import {
  runDeclarativePipeline,
  type DeclarativePipelineRequest,
} from './src/utils/pipeline';

const websiteFirebaseCache = new Map<
  string,
  {
    config: WebsiteFirebaseConfig;
    firestoreDatabaseReady: boolean | null;
    storefrontBundleMissingDbId: boolean;
    fetchedAt: number;
  }
>();

async function probeFirestoreDatabaseReady(
  config: WebsiteFirebaseConfig
): Promise<boolean | null> {
  try {
    const dbName = config.firestoreDatabaseId?.trim() || '(default)';
    const url = `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(
      config.projectId
    )}/databases/${encodeURIComponent(dbName)}/documents/test/connection?key=${encodeURIComponent(
      config.apiKey
    )}`;
    const res = await fetch(url, { signal: AbortSignal.timeout(4000) });
    if (res.status === 404) {
      const text = await res.text();
      if (text.toLowerCase().includes('does not exist') || text.toLowerCase().includes('not_found')) {
        return false;
      }
    }
    if (res.ok || res.status === 403 || res.status === 401) {
      return true;
    }
    return null;
  } catch {
    return null;
  }
}

async function resolveWebsiteFirebaseInfo(
  origin: string,
  forceRefresh = false,
  overrideDatabaseId = ''
): Promise<{
  config: WebsiteFirebaseConfig;
  firestoreDatabaseReady: boolean | null;
  storefrontBundleMissingDbId: boolean;
}> {
  const dbOverride = overrideDatabaseId.trim();
  const cacheKey = `${origin}::${dbOverride}`;
  const cached = websiteFirebaseCache.get(cacheKey);
  if (cached && !forceRefresh && Date.now() - cached.fetchedAt < 10 * 60 * 1000) {
    return {
      config: cached.config,
      firestoreDatabaseReady: cached.firestoreDatabaseReady,
      storefrontBundleMissingDbId: cached.storefrontBundleMissingDbId,
    };
  }

  const htmlRes = await fetch(origin, { signal: AbortSignal.timeout(6000) });
  if (!htmlRes.ok) {
    throw new Error(`Website returned HTTP ${htmlRes.status}.`);
  }
  const html = await htmlRes.text();
  const scriptMatches = Array.from(
    html.matchAll(/<script[^>]+src=["']([^"']+\.js[^"']*)["']/gi)
  ).map((m) => m[1]);
  const bundlePath =
    scriptMatches.find((src) => src.includes('/assets/index')) ||
    scriptMatches.find((src) => src.startsWith('/') || src.startsWith(origin));
  if (!bundlePath) {
    throw new Error('Could not locate frontend bundle on connected website.');
  }

  const bundleUrl = bundlePath.startsWith('http')
    ? bundlePath
    : `${origin}${bundlePath.startsWith('/') ? '' : '/'}${bundlePath}`;
  const jsRes = await fetch(bundleUrl, { signal: AbortSignal.timeout(10000) });
  if (!jsRes.ok) {
    throw new Error(`Bundle returned HTTP ${jsRes.status}.`);
  }
  const bundleText = await jsRes.text();
  const firebaseConfig = extractPublicFirebaseConfigFromBundle(bundleText);
  if (!firebaseConfig) {
    throw new Error('No Firebase web configuration found on the connected website.');
  }

  const storefrontBundleMissingDbId = Boolean(
    dbOverride && !firebaseConfig.firestoreDatabaseId?.trim()
  );

  const effectiveConfig: WebsiteFirebaseConfig = {
    ...firebaseConfig,
    ...(dbOverride ? { firestoreDatabaseId: dbOverride } : {}),
  };

  const firestoreDatabaseReady = await probeFirestoreDatabaseReady(effectiveConfig);
  websiteFirebaseCache.set(cacheKey, {
    config: effectiveConfig,
    firestoreDatabaseReady,
    storefrontBundleMissingDbId,
    fetchedAt: Date.now(),
  });
  return { config: effectiveConfig, firestoreDatabaseReady, storefrontBundleMissingDbId };
}

const PORT = Number(process.env.PORT) || 3000;
const DATA_DIR = path.resolve(process.cwd(), 'data');
const DB_FILE = path.join(DATA_DIR, 'store-db.json');
const AUTH_DB_FILE = path.join(DATA_DIR, 'auth-db.json');
const UPLOADS_DIR = path.resolve(process.cwd(), 'uploads');
const GENERATED_IMAGES_DIR = path.resolve(process.cwd(), 'src/assets/images');

// Ephemeral fallback JWT secret if JWT_SECRET env var is unset (never hardcoded)
const IN_MEMORY_JWT_SECRET = crypto.randomBytes(32).toString('hex');
function getJwtSecret(): string {
  return process.env.JWT_SECRET || IN_MEMORY_JWT_SECRET;
}

interface AuthStore {
  admins: AdminUserRecord[];
  customerHashes: Record<string, string>;
  websiteAccounts: WebsiteAccountRecord[];
}

function ensureDirectories() {
  if (!fs.existsSync(DATA_DIR)) {
    fs.mkdirSync(DATA_DIR, { recursive: true });
  }
  if (!fs.existsSync(UPLOADS_DIR)) {
    fs.mkdirSync(UPLOADS_DIR, { recursive: true });
  }
}

function readAuthStore(): AuthStore {
  ensureDirectories();
  if (!fs.existsSync(AUTH_DB_FILE)) {
    const initial: AuthStore = { admins: [], customerHashes: {}, websiteAccounts: [] };
    fs.writeFileSync(AUTH_DB_FILE, JSON.stringify(initial, null, 2), 'utf-8');
    return initial;
  }
  const parsed = JSON.parse(fs.readFileSync(AUTH_DB_FILE, 'utf-8')) as Partial<AuthStore>;
  return {
    admins: Array.isArray(parsed.admins) ? parsed.admins : [],
    customerHashes:
      parsed.customerHashes && typeof parsed.customerHashes === 'object'
        ? parsed.customerHashes
        : {},
    websiteAccounts: Array.isArray(parsed.websiteAccounts) ? parsed.websiteAccounts : [],
  };
}

function writeAuthStore(authStore: AuthStore) {
  ensureDirectories();
  const tmpFile = `${AUTH_DB_FILE}.tmp`;
  fs.writeFileSync(tmpFile, JSON.stringify(authStore, null, 2), 'utf-8');
  fs.renameSync(tmpFile, AUTH_DB_FILE);
}

function sanitizeAuthStore(auth: AuthStore): SanitizedAuthStore {
  return {
    admins: auth.admins.map((a) => ({
      id: a.id,
      email: a.email,
      name: a.name,
      role: a.role,
      createdAt: a.createdAt,
    })),
    customerAuthCount: Object.keys(auth.customerHashes).length,
    websiteAccounts: auth.websiteAccounts,
  };
}

function upsertWebsiteAuthAccount(auth: AuthStore, entry: WebsiteAccountRecord) {
  const idx = auth.websiteAccounts.findIndex(
    (a) =>
      a.uid === entry.uid ||
      (entry.email && a.email.toLowerCase() === entry.email.toLowerCase())
  );
  if (idx >= 0) {
    auth.websiteAccounts[idx] = {
      ...auth.websiteAccounts[idx],
      ...entry,
    };
  } else {
    auth.websiteAccounts.unshift(entry);
  }
}

function hashPassword(password: string): string {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(password, salt, 64).toString('hex');
  return `${salt}:${derived}`;
}

function verifyPassword(password: string, storedHash: string): boolean {
  const parts = storedHash.split(':');
  if (parts.length !== 2) return false;
  const [salt, hexHash] = parts;
  const derived = crypto.scryptSync(password, salt, 64);
  const expected = Buffer.from(hexHash, 'hex');
  return derived.length === expected.length && crypto.timingSafeEqual(derived, expected);
}

function signJwt(payload: Record<string, unknown>, expiresInSeconds: number): string {
  const header = Buffer.from(JSON.stringify({ alg: 'HS256', typ: 'JWT' })).toString('base64url');
  const now = Math.floor(Date.now() / 1000);
  const body = Buffer.from(
    JSON.stringify({ ...payload, iat: now, exp: now + expiresInSeconds })
  ).toString('base64url');
  const sig = crypto
    .createHmac('sha256', getJwtSecret())
    .update(`${header}.${body}`)
    .digest('base64url');
  return `${header}.${body}.${sig}`;
}

function verifyJwt(token: string): Record<string, unknown> | null {
  const parts = token.split('.');
  if (parts.length !== 3) return null;
  const [header, body, sig] = parts;
  const expected = crypto
    .createHmac('sha256', getJwtSecret())
    .update(`${header}.${body}`)
    .digest('base64url');
  const a = Buffer.from(sig);
  const b = Buffer.from(expected);
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return null;
  const decoded = JSON.parse(Buffer.from(body, 'base64url').toString('utf8')) as {
    exp?: number;
    [key: string]: unknown;
  };
  if (decoded.exp && decoded.exp < Math.floor(Date.now() / 1000)) return null;
  return decoded;
}

function isAllowedOutboundUrl(rawUrl: string): boolean {
  try {
    const parsed = new URL(rawUrl);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return false;
    const host = parsed.hostname.toLowerCase();
    if (
      host === 'localhost' ||
      host === '127.0.0.1' ||
      host === '::1' ||
      host === '169.254.169.254' ||
      host.startsWith('10.') ||
      host.startsWith('192.168.') ||
      /^172\.(1[6-9]|2\d|3[0-1])\./.test(host)
    ) {
      return false;
    }
    return true;
  } catch {
    return false;
  }
}

function createInitialSeed(): StoreBootstrapPayload {
  const now = new Date().toISOString();

  const products: Product[] = [];

  const priceLogs: PriceChangeLog[] = [];

  const customers: CustomerRecord[] = [];

  const orders: OrderRecord[] = [];

  const inventoryMovements: InventoryMovement[] = [];

  const connection: StoreConnection = {
    storeName: 'kcross india store',
    tagline: 'India Beauty Commerce',
    domain: 'https://kcross-india-store.kcross-net.workers.dev',
    backupBackendUrl: '',
    currency: 'INR',
    apiKey:
      process.env.STOREFRONT_API_KEY ||
      `kcb_live_${crypto.randomBytes(10).toString('hex')}`,
    webhookUrl: 'https://kcross-india-store.kcross-net.workers.dev/api/orders/notify',
    firestoreDatabaseId: DEFAULT_FIRESTORE_DATABASE_ID,
    webhookEnabled: true,
    autoSyncStorefront: true,
    lastSyncAt: now,
    syncStatus: 'connected',
  };

  const webhookLogs: WebhookEvent[] = [
    {
      id: 'wh_seed_1',
      event: 'website.connected',
      payloadSummary: 'Connected Shopifying backend to https://kcross-india-store.kcross-net.workers.dev',
      status: 'delivered',
      statusCode: 200,
      createdAt: now,
    },
  ];

  return {
    products,
    priceLogs,
    inventoryMovements,
    customers,
    orders,
    connection,
    webhookLogs,
  };
}

const REMOVED_SEED_PRODUCT_IDS = new Set([
  'prod_kumkumadi_01',
  'prod_rosewater_02',
  'prod_turmeric_03',
  'prod_hibiscus_04',
  'prod_bhringraj_05',
]);

const REMOVED_SEED_ORDER_IDS = new Set(['ord_seed_1', 'ord_seed_2']);

const REMOVED_SEED_CUSTOMER_IDS = new Set(['cust_seed_1', 'cust_seed_2']);

function hydrateLegacyDb(raw: StoreBootstrapPayload): StoreBootstrapPayload {
  const seed = createInitialSeed();
  const products = (raw.products || seed.products)
    .filter((p) => !REMOVED_SEED_PRODUCT_IDS.has(p.id))
    .map((p) => ({
      ...p,
      reorderLevel: typeof p.reorderLevel === 'number' ? p.reorderLevel : 15,
    }));

  const orders = (raw.orders || [])
    .filter((o) => !REMOVED_SEED_ORDER_IDS.has(o.id))
    .map((o) => ({
    ...o,
    status: o.status || 'paid',
    paymentMethod:
      String(o.paymentMethod) === 'RAZORPAY'
        ? ('ONLINE' as const)
        : o.paymentMethod,
    customerId: o.customerId ?? null,
    customerEmail: o.customerEmail ?? null,
    payments: Array.isArray(o.payments) ? o.payments : [],
    totalPaise: typeof o.totalPaise === 'number' ? o.totalPaise : inrToPaise(o.totalAmount),
    updatedAt: o.updatedAt || o.createdAt,
    items: (o.items || []).map((item) => ({
      ...item,
      unitPricePaise:
        typeof item.unitPricePaise === 'number' ? item.unitPricePaise : inrToPaise(item.price),
      lineTotalPaise:
        typeof item.lineTotalPaise === 'number'
          ? item.lineTotalPaise
          : inrToPaise(item.price * item.quantity),
    })),
  }));

  const resolvedDomain =
    !raw.connection?.domain || raw.connection.domain === 'https://kcrossindiabeautystore.com'
      ? 'https://kcross-india-store.kcross-net.workers.dev'
      : raw.connection.domain;

  const resolvedWebhookUrl =
    !raw.connection?.webhookUrl || raw.connection.webhookUrl.includes('kcrossindiabeautystore.com')
      ? 'https://kcross-india-store.kcross-net.workers.dev/api/orders/notify'
      : raw.connection.webhookUrl;

  const resolvedStoreName =
    !raw.connection?.storeName || raw.connection.storeName === 'KCross India Beauty Store'
      ? 'kcross india store'
      : raw.connection.storeName;

  const ordersWithSource = (orders.length > 0 ? orders : seed.orders).map((o) => ({
    ...o,
    sourceWebsite: o.sourceWebsite || resolvedDomain,
  }));

  const customersWithSource = (Array.isArray(raw.customers) ? raw.customers : seed.customers)
    .filter((c) => !REMOVED_SEED_CUSTOMER_IDS.has(c.id))
    .map((c) => ({
      ...c,
      sourceWebsite: c.sourceWebsite || resolvedDomain,
    }));

  const filteredPriceLogs = (Array.isArray(raw.priceLogs) ? raw.priceLogs : seed.priceLogs).filter(
    (log) => !REMOVED_SEED_PRODUCT_IDS.has(log.productId)
  );
  const filteredMovements = (
    Array.isArray(raw.inventoryMovements) ? raw.inventoryMovements : seed.inventoryMovements
  ).filter((mov) => !REMOVED_SEED_PRODUCT_IDS.has(mov.productId));

  return {
    products,
    priceLogs: filteredPriceLogs,
    inventoryMovements: filteredMovements,
    customers: customersWithSource,
    orders: ordersWithSource,
    connection: {
      ...seed.connection,
      ...raw.connection,
      storeName: resolvedStoreName,
      domain: resolvedDomain,
      webhookUrl: resolvedWebhookUrl,
      firestoreDatabaseId:
        raw.connection?.firestoreDatabaseId ?? DEFAULT_FIRESTORE_DATABASE_ID,
      tagline: raw.connection?.tagline || 'India Beauty Commerce',
    },
    webhookLogs: Array.isArray(raw.webhookLogs) ? raw.webhookLogs : seed.webhookLogs,
  };
}

function readDb(): StoreBootstrapPayload {
  ensureDirectories();
  if (!fs.existsSync(DB_FILE)) {
    const seed = createInitialSeed();
    fs.writeFileSync(DB_FILE, JSON.stringify(seed, null, 2), 'utf-8');
    return seed;
  }
  const raw = JSON.parse(fs.readFileSync(DB_FILE, 'utf-8')) as StoreBootstrapPayload;
  return hydrateLegacyDb(raw);
}

function writeDb(data: StoreBootstrapPayload) {
  ensureDirectories();
  const tmpFile = `${DB_FILE}.tmp`;
  fs.writeFileSync(tmpFile, JSON.stringify(data, null, 2), 'utf-8');
  fs.renameSync(tmpFile, DB_FILE);
}

function enrichBootstrap(db: StoreBootstrapPayload): StoreBootstrapPayload {
  const auth = readAuthStore();
  return {
    ...db,
    adminConfigured: auth.admins.length > 0,
  };
}

function recordWebhookEvent(
  db: StoreBootstrapPayload,
  event: string,
  payloadSummary: string,
  statusCode = 200,
  status: WebhookEvent['status'] = 'delivered'
) {
  const entry: WebhookEvent = {
    id: `wh_${crypto.randomUUID().slice(0, 8)}`,
    event,
    payloadSummary,
    status,
    statusCode,
    createdAt: new Date().toISOString(),
  };
  db.webhookLogs.unshift(entry);
  db.webhookLogs = db.webhookLogs.slice(0, 40);
  db.connection.lastSyncAt = entry.createdAt;
  return entry;
}

function normalizeImages(images: ProductImage[]): ProductImage[] {
  if (!images || images.length === 0) return [];
  const hasPrimary = images.some((img) => img.isPrimary);
  return images.map((img, idx) => ({
    id: img.id || `img_${crypto.randomUUID().slice(0, 8)}`,
    url: img.url,
    alt: img.alt || 'Product image',
    isPrimary: hasPrimary ? Boolean(img.isPrimary) : idx === 0,
    position: idx,
  }));
}

function upsertCustomerRecord(
  db: StoreBootstrapPayload,
  input: {
    name: string;
    email: string;
    phone?: string | null;
    address?: string;
    city?: string;
    state?: string;
    postalCode?: string;
    sourceWebsite: string;
    createdAt?: string;
  }
): CustomerRecord {
  const normalizedEmail = input.email.trim().toLowerCase();
  let customer = db.customers.find(
    (c) => c.email.toLowerCase() === normalizedEmail
  );
  if (!customer && input.phone && input.phone !== '—') {
    customer = db.customers.find((c) => c.phone === input.phone?.trim());
  }

  if (!customer) {
    customer = {
      id: `cust_${crypto.randomUUID().slice(0, 8)}`,
      name: input.name.trim(),
      email: normalizedEmail,
      phone: input.phone?.trim() || null,
      address: input.address?.trim() || undefined,
      city: input.city?.trim() || undefined,
      state: input.state?.trim() || undefined,
      postalCode: input.postalCode?.trim() || undefined,
      sourceWebsite: input.sourceWebsite,
      createdAt: input.createdAt || new Date().toISOString(),
    };
    db.customers.unshift(customer);
  } else {
    if (input.name.trim() && customer.name === 'Website Customer') {
      customer.name = input.name.trim();
    }
    if (input.phone && input.phone !== '—') {
      customer.phone = input.phone.trim();
    }
    if (input.address && input.address !== 'Online Website Order') {
      customer.address = input.address.trim();
    }
    if (input.city) customer.city = input.city.trim();
    if (input.state) customer.state = input.state.trim();
    if (input.postalCode && input.postalCode !== '—') {
      customer.postalCode = input.postalCode.trim();
    }
    customer.sourceWebsite = customer.sourceWebsite || input.sourceWebsite;
  }

  return customer;
}

function ingestWebsiteOrder(
  db: StoreBootstrapPayload,
  rawPayload: unknown
):
  | { ok: true; created: boolean; order: OrderRecord; customer: CustomerRecord }
  | { ok: false; error: string } {
  const normalized = normalizeWebsiteOrderPayload(
    rawPayload,
    db.connection.domain
  );
  if (!normalized.valid) {
    return { ok: false, error: normalized.error };
  }

  const data = normalized.data;
  const now = new Date().toISOString();
  const createdAt = data.placedAt || now;

  const customer = upsertCustomerRecord(db, {
    name: data.customerName,
    email: data.customerEmail,
    phone: data.phone,
    address: data.address,
    city: data.city,
    state: data.state,
    postalCode: data.postalCode,
    sourceWebsite: data.sourceWebsite,
    createdAt,
  });

  const existing = data.orderNumber
    ? db.orders.find(
        (o) => o.orderNumber.toLowerCase() === data.orderNumber!.toLowerCase()
      )
    : undefined;

  if (existing) {
    let changed = false;
    if (existing.status !== data.status) {
      existing.status = data.status;
      changed = true;
    }
    if (
      data.paymentRef &&
      !existing.payments.some((p) => p.providerPaymentId === data.paymentRef)
    ) {
      existing.payments.push({
        id: `pay_${crypto.randomUUID().slice(0, 8)}`,
        provider: data.paymentMethod.toLowerCase(),
        providerPaymentId: data.paymentRef,
        amountPaise: existing.totalPaise,
        status: 'captured',
        createdAt: now,
      });
      changed = true;
    }
    if (changed) {
      existing.updatedAt = now;
      recordWebhookEvent(
        db,
        'website.order.updated',
        `Updated website order ${existing.orderNumber} (${existing.status}) from ${data.sourceWebsite}`
      );
    }
    return { ok: true, created: false, order: existing, customer };
  }

  const orderNumber =
    data.orderNumber || `ORD-KCB-${1041 + db.orders.length}`;
  let computedTotal = 0;
  const orderItems: OrderRecord['items'] = [];

  for (const line of data.items) {
    const matched = db.products.find(
      (p) =>
        (line.productId && p.id === line.productId) ||
        (line.sku && p.sku.toLowerCase() === line.sku.toLowerCase()) ||
        p.title.toLowerCase() === line.title.toLowerCase()
    );

    const unitPrice = line.price > 0 ? line.price : matched?.price ?? 0;
    const unitPricePaise = inrToPaise(unitPrice);
    const lineTotalPaise = unitPricePaise * line.quantity;
    computedTotal += unitPrice * line.quantity;

    if (matched) {
      const deducted = Math.min(matched.stock, line.quantity);
      if (deducted > 0) {
        matched.stock -= deducted;
        matched.updatedAt = now;
        db.inventoryMovements.unshift({
          id: `mov_${crypto.randomUUID().slice(0, 8)}`,
          productId: matched.id,
          sku: matched.sku,
          productTitle: matched.title,
          change: -deducted,
          reason: 'sale',
          reference: orderNumber,
          createdAt: now,
        });
      }
    }

    orderItems.push({
      productId: matched?.id || line.productId || `web_${slugifyHandle(line.title) || 'item'}`,
      title: matched?.title || line.title,
      sku: matched?.sku || line.sku || 'WEB-ITEM',
      price: unitPrice,
      unitPricePaise,
      quantity: line.quantity,
      lineTotalPaise,
    });
  }
  db.inventoryMovements = db.inventoryMovements.slice(0, 200);

  const totalAmount =
    data.totalAmount !== undefined && data.totalAmount > 0
      ? data.totalAmount
      : Math.round(computedTotal * 100) / 100;
  const totalPaise = inrToPaise(totalAmount);

  const payments: OrderRecord['payments'] = [];
  if (data.paymentRef) {
    payments.push({
      id: `pay_${crypto.randomUUID().slice(0, 8)}`,
      provider: data.paymentMethod.toLowerCase(),
      providerPaymentId: data.paymentRef,
      amountPaise: totalPaise,
      status: 'captured',
      createdAt: now,
    });
  } else if (data.status === 'paid' && data.paymentMethod !== 'COD') {
    payments.push({
      id: `pay_${crypto.randomUUID().slice(0, 8)}`,
      provider: data.paymentMethod.toLowerCase(),
      providerPaymentId: `${data.paymentMethod.toLowerCase()}_${crypto.randomUUID().slice(0, 8)}`,
      amountPaise: totalPaise,
      status: 'captured',
      createdAt: now,
    });
  }

  const order: OrderRecord = {
    id: `ord_${crypto.randomUUID().slice(0, 8)}`,
    orderNumber,
    customerId: customer.id,
    customerName: customer.name,
    customerEmail: customer.email,
    phone: data.phone,
    address: data.address,
    city: data.city,
    state: data.state,
    postalCode: data.postalCode,
    status: data.status,
    paymentMethod: data.paymentMethod,
    sourceWebsite: data.sourceWebsite,
    items: orderItems,
    payments,
    totalAmount,
    totalPaise,
    createdAt,
    updatedAt: now,
  };

  db.orders.unshift(order);
  recordWebhookEvent(
    db,
    'website.order.received',
    `Received order ${order.orderNumber} (₹${order.totalAmount}) & customer ${customer.name} from ${data.sourceWebsite}`
  );
  return { ok: true, created: true, order, customer };
}

interface AuthRequest extends Request {
  auth?: { sub: string; type: string; role?: string };
}

function requireJwtType(type: 'admin' | 'customer') {
  return (req: AuthRequest, res: Response, next: NextFunction) => {
    const header = req.headers.authorization || '';
    const token = header.startsWith('Bearer ') ? header.slice(7) : null;
    if (!token) {
      res.status(401).json({ error: 'Missing access token' });
      return;
    }
    const payload = verifyJwt(token);
    if (!payload || payload.type !== type) {
      res.status(payload ? 403 : 401).json({ error: payload ? 'Forbidden' : 'Invalid or expired token' });
      return;
    }
    req.auth = {
      sub: String(payload.sub),
      type: String(payload.type),
      role: payload.role ? String(payload.role) : undefined,
    };
    next();
  };
}

async function startServer() {
  ensureDirectories();
  readDb();
  readAuthStore();

  const app = express();
  app.disable('x-powered-by');

  app.use(express.json({ limit: '20mb' }));

  app.use('/uploads', express.static(UPLOADS_DIR));
  app.use('/src/assets/images', express.static(GENERATED_IMAGES_DIR));

  // Public CORS for unauthenticated storefront, catalog, and inbound website receiver routes
  app.use(
    [
      '/api/storefront',
      '/api/catalog',
      '/api/orders',
      '/api/orders/notify',
      '/api/webhooks/website-order',
      '/api/pipeline',
    ],
    (req, res, next) => {
      res.setHeader('Access-Control-Allow-Origin', '*');
      res.setHeader('Access-Control-Allow-Methods', 'GET, POST, PATCH, OPTIONS');
      res.setHeader(
        'Access-Control-Allow-Headers',
        'Content-Type, Authorization, X-Storefront-Key, X-KCross-Store-Key'
      );
      if (req.method === 'OPTIONS') {
        res.status(204).end();
        return;
      }
      next();
    }
  );

  app.get('/api/health', (_req, res) => {
    res.json({ ok: true, service: 'shopifying-kcross-backend' });
  });

  app.get('/api/bootstrap', (_req, res) => {
    res.json(enrichBootstrap(readDb()));
  });

  // --- Auth Routes (compatible with shop-backend backup) ---
  app.post('/api/auth/admin/setup', (req, res) => {
    const auth = readAuthStore();
    if (auth.admins.length > 0) {
      res.status(409).json({ error: 'Admin account already configured.' });
      return;
    }
    const { email, password, name } = req.body as {
      email?: string;
      password?: string;
      name?: string;
    };
    if (!email?.trim() || !password || password.length < 8 || !name?.trim()) {
      res.status(400).json({
        error: 'Name, valid email, and a password of at least 8 characters are required.',
      });
      return;
    }
    const admin: AdminUserRecord = {
      id: `adm_${crypto.randomUUID().slice(0, 8)}`,
      email: email.trim().toLowerCase(),
      name: name.trim(),
      role: 'admin',
      passwordHash: hashPassword(password),
      createdAt: new Date().toISOString(),
    };
    auth.admins.push(admin);
    writeAuthStore(auth);
    const token = signJwt({ sub: admin.id, type: 'admin', role: admin.role }, 60 * 60 * 12);
    res.status(201).json({
      token,
      admin: { id: admin.id, email: admin.email, name: admin.name, role: admin.role },
    });
  });

  app.post('/api/auth/admin/login', (req, res) => {
    const { email, password } = req.body as { email?: string; password?: string };
    if (!email?.trim() || !password) {
      res.status(400).json({ error: 'Email and password are required.' });
      return;
    }
    const auth = readAuthStore();
    const user = auth.admins.find((a) => a.email === email.trim().toLowerCase());
    if (!user || !verifyPassword(password, user.passwordHash)) {
      res.status(401).json({ error: 'Invalid email or password.' });
      return;
    }
    const token = signJwt({ sub: user.id, type: 'admin', role: user.role }, 60 * 60 * 12);
    res.json({
      token,
      admin: { id: user.id, email: user.email, name: user.name, role: user.role },
    });
  });

  app.post('/api/auth/customers/register', (req, res) => {
    const { email, password, name, phone } = req.body as {
      email?: string;
      password?: string;
      name?: string;
      phone?: string;
    };
    if (!email?.trim() || !password || password.length < 8 || !name?.trim()) {
      res.status(400).json({
        error: 'Name, email, and a password of at least 8 characters are required.',
      });
      return;
    }
    const normalizedEmail = email.trim().toLowerCase();
    const db = readDb();
    if (db.customers.some((c) => c.email === normalizedEmail)) {
      res.status(409).json({ error: 'An account with this email already exists.' });
      return;
    }
    const customer: CustomerRecord = {
      id: `cust_${crypto.randomUUID().slice(0, 8)}`,
      name: name.trim(),
      email: normalizedEmail,
      phone: phone?.trim() || null,
      createdAt: new Date().toISOString(),
    };
    db.customers.unshift(customer);
    writeDb(db);

    const auth = readAuthStore();
    auth.customerHashes[customer.id] = hashPassword(password);
    writeAuthStore(auth);

    const token = signJwt({ sub: customer.id, type: 'customer' }, 60 * 60 * 24 * 30);
    res.status(201).json({ token, customer });
  });

  app.post('/api/auth/customers/login', (req, res) => {
    const { email, password } = req.body as { email?: string; password?: string };
    if (!email?.trim() || !password) {
      res.status(400).json({ error: 'Email and password are required.' });
      return;
    }
    const db = readDb();
    const customer = db.customers.find((c) => c.email === email.trim().toLowerCase());
    const auth = readAuthStore();
    const storedHash = customer ? auth.customerHashes[customer.id] : undefined;
    if (!customer || !storedHash || !verifyPassword(password, storedHash)) {
      res.status(401).json({ error: 'Invalid email or password.' });
      return;
    }
    const token = signJwt({ sub: customer.id, type: 'customer' }, 60 * 60 * 24 * 30);
    res.json({ token, customer });
  });

  // --- Image Upload & Media Library ---
  app.post('/api/uploads', (req, res) => {
    try {
      const { dataUrl, filename } = req.body as { dataUrl?: string; filename?: string };
      if (!dataUrl || typeof dataUrl !== 'string') {
        res.status(400).json({ error: 'Image dataUrl is required.' });
        return;
      }

      const match = dataUrl.match(/^data:image\/(png|jpeg|jpg|webp|gif);base64,(.+)$/i);
      if (!match) {
        res.status(400).json({ error: 'Only PNG, JPG, WEBP, or GIF image uploads are supported.' });
        return;
      }

      const ext = match[1].toLowerCase() === 'jpeg' ? 'jpg' : match[1].toLowerCase();
      const buffer = Buffer.from(match[2], 'base64');
      const safeBase = (filename || 'product-image')
        .toLowerCase()
        .replace(/\.[^/.]+$/, '')
        .replace(/[^a-z0-9-_]/g, '-')
        .slice(0, 32);
      const outName = `${safeBase || 'asset'}-${crypto.randomUUID().slice(0, 8)}.${ext}`;
      const outPath = path.resolve(UPLOADS_DIR, outName);
      if (!outPath.startsWith(UPLOADS_DIR + path.sep)) {
        res.status(400).json({ error: 'Invalid upload destination.' });
        return;
      }

      fs.writeFileSync(outPath, buffer);
      res.status(201).json({
        url: `/uploads/${outName}`,
        filename: outName,
        size: buffer.length,
      });
    } catch (err) {
      res.status(500).json({
        error: err instanceof Error ? err.message : 'Failed to save uploaded image.',
      });
    }
  });

  app.get('/api/media', (_req, res) => {
    const db = readDb();
    const seenUrls = new Set<string>();
    const mediaItems: Array<{
      id: string;
      url: string;
      alt: string;
      productId: string | null;
      productTitle: string | null;
      source: 'upload' | 'catalog' | 'external';
    }> = [];

    for (const product of db.products) {
      for (const img of product.images) {
        seenUrls.add(img.url);
        mediaItems.push({
          id: img.id,
          url: img.url,
          alt: img.alt || product.title,
          productId: product.id,
          productTitle: product.title,
          source: img.url.startsWith('/uploads/')
            ? 'upload'
            : img.url.startsWith('/src/assets/images/')
              ? 'catalog'
              : 'external',
        });
      }
    }

    if (fs.existsSync(UPLOADS_DIR)) {
      const files = fs.readdirSync(UPLOADS_DIR);
      for (const file of files) {
        const url = `/uploads/${file}`;
        if (!seenUrls.has(url)) {
          mediaItems.push({
            id: `file_${file}`,
            url,
            alt: file,
            productId: null,
            productTitle: null,
            source: 'upload',
          });
        }
      }
    }

    res.json({ media: mediaItems });
  });

  // --- Products & Bulk Price Control ---
  app.post('/api/products', (req, res) => {
    const payload = req.body as Partial<Product>;
    const errors = validateProductInput(payload);
    if (errors.length > 0) {
      res.status(400).json({ error: errors[0], errors });
      return;
    }

    const db = readDb();
    const now = new Date().toISOString();
    const openingStock = Math.max(0, Math.floor(Number(payload.stock ?? 0)));
    const newProduct: Product = {
      id: `prod_${crypto.randomUUID().slice(0, 8)}`,
      title: payload.title!.trim(),
      handle: payload.handle?.trim() || slugifyHandle(payload.title!),
      sku: payload.sku!.trim().toUpperCase(),
      category: payload.category!.trim(),
      description: (payload.description || '').trim(),
      status: payload.status || 'active',
      price: Number(payload.price),
      compareAtPrice:
        payload.compareAtPrice !== null && payload.compareAtPrice !== undefined
          ? Number(payload.compareAtPrice)
          : null,
      costPerItem:
        payload.costPerItem !== null && payload.costPerItem !== undefined
          ? Number(payload.costPerItem)
          : null,
      gstRate: Number(payload.gstRate ?? 18),
      stock: openingStock,
      reorderLevel: Math.max(0, Math.floor(Number(payload.reorderLevel ?? 10))),
      images: normalizeImages(payload.images || []),
      updatedAt: now,
    };

    db.products.unshift(newProduct);
    db.priceLogs.unshift({
      id: `plog_${crypto.randomUUID().slice(0, 8)}`,
      productId: newProduct.id,
      productTitle: newProduct.title,
      sku: newProduct.sku,
      oldPrice: newProduct.price,
      newPrice: newProduct.price,
      oldCompareAtPrice: newProduct.compareAtPrice,
      newCompareAtPrice: newProduct.compareAtPrice,
      source: 'editor',
      note: 'Initial product creation',
      createdAt: now,
    });
    db.priceLogs = db.priceLogs.slice(0, 100);

    if (openingStock > 0) {
      db.inventoryMovements.unshift({
        id: `mov_${crypto.randomUUID().slice(0, 8)}`,
        productId: newProduct.id,
        sku: newProduct.sku,
        productTitle: newProduct.title,
        change: openingStock,
        reason: 'initial',
        reference: null,
        createdAt: now,
      });
      db.inventoryMovements = db.inventoryMovements.slice(0, 200);
    }

    if (db.connection.autoSyncStorefront) {
      recordWebhookEvent(
        db,
        'product.created',
        `Published "${newProduct.title}" (₹${newProduct.price}) to ${db.connection.domain}`
      );
    }

    writeDb(db);
    res.status(201).json({ product: newProduct, db: enrichBootstrap(db) });
  });

  app.patch('/api/products/:id', (req, res) => {
    const db = readDb();
    const idx = db.products.findIndex((p) => p.id === req.params.id);
    if (idx === -1) {
      res.status(404).json({ error: 'Product not found.' });
      return;
    }

    const existing = db.products[idx];
    const incoming = req.body as Partial<Product> & {
      priceSource?: 'inline' | 'editor';
      priceNote?: string;
    };

    const nextStock =
      incoming.stock !== undefined ? Number(incoming.stock) : existing.stock;
    const merged: Product = {
      ...existing,
      title: incoming.title !== undefined ? incoming.title.trim() : existing.title,
      handle:
        incoming.handle !== undefined
          ? incoming.handle.trim() || slugifyHandle(incoming.title || existing.title)
          : existing.handle,
      sku: incoming.sku !== undefined ? incoming.sku.trim().toUpperCase() : existing.sku,
      category: incoming.category !== undefined ? incoming.category.trim() : existing.category,
      description:
        incoming.description !== undefined ? incoming.description.trim() : existing.description,
      status: incoming.status !== undefined ? incoming.status : existing.status,
      price: incoming.price !== undefined ? Number(incoming.price) : existing.price,
      compareAtPrice:
        incoming.compareAtPrice !== undefined
          ? incoming.compareAtPrice === null
            ? null
            : Number(incoming.compareAtPrice)
          : existing.compareAtPrice,
      costPerItem:
        incoming.costPerItem !== undefined
          ? incoming.costPerItem === null
            ? null
            : Number(incoming.costPerItem)
          : existing.costPerItem,
      gstRate: incoming.gstRate !== undefined ? Number(incoming.gstRate) : existing.gstRate,
      stock: nextStock,
      reorderLevel:
        incoming.reorderLevel !== undefined
          ? Math.max(0, Math.floor(Number(incoming.reorderLevel)))
          : existing.reorderLevel,
      images:
        incoming.images !== undefined ? normalizeImages(incoming.images) : existing.images,
      updatedAt: new Date().toISOString(),
    };

    const errors = validateProductInput(merged);
    if (errors.length > 0) {
      res.status(400).json({ error: errors[0], errors });
      return;
    }

    const priceChanged =
      merged.price !== existing.price || merged.compareAtPrice !== existing.compareAtPrice;
    const imagesChanged =
      JSON.stringify(merged.images) !== JSON.stringify(existing.images);

    if (nextStock !== existing.stock) {
      db.inventoryMovements.unshift({
        id: `mov_${crypto.randomUUID().slice(0, 8)}`,
        productId: merged.id,
        sku: merged.sku,
        productTitle: merged.title,
        change: nextStock - existing.stock,
        reason: 'editor_adjustment',
        reference: null,
        createdAt: merged.updatedAt,
      });
      db.inventoryMovements = db.inventoryMovements.slice(0, 200);
    }

    db.products[idx] = merged;

    if (priceChanged) {
      db.priceLogs.unshift({
        id: `plog_${crypto.randomUUID().slice(0, 8)}`,
        productId: merged.id,
        productTitle: merged.title,
        sku: merged.sku,
        oldPrice: existing.price,
        newPrice: merged.price,
        oldCompareAtPrice: existing.compareAtPrice,
        newCompareAtPrice: merged.compareAtPrice,
        source: incoming.priceSource || 'editor',
        note: incoming.priceNote?.trim() || 'Catalog price update',
        createdAt: merged.updatedAt,
      });
      db.priceLogs = db.priceLogs.slice(0, 100);
    }

    if (db.connection.autoSyncStorefront && (priceChanged || imagesChanged || incoming.status)) {
      const eventName = priceChanged
        ? 'catalog.price.updated'
        : imagesChanged
          ? 'catalog.media.updated'
          : 'product.updated';
      recordWebhookEvent(
        db,
        eventName,
        `Synced "${merged.title}" (₹${merged.price}, ${merged.images.length} images) to ${db.connection.domain}`
      );
    }

    writeDb(db);
    res.json({ product: merged, db: enrichBootstrap(db) });
  });

  app.delete('/api/products/:id', (req, res) => {
    const db = readDb();
    const existing = db.products.find((p) => p.id === req.params.id);
    if (!existing) {
      res.status(404).json({ error: 'Product not found.' });
      return;
    }

    db.products = db.products.filter((p) => p.id !== req.params.id);
    if (db.connection.autoSyncStorefront) {
      recordWebhookEvent(
        db,
        'product.deleted',
        `Removed "${existing.title}" (${existing.sku}) from ${db.connection.storeName}`
      );
    }

    writeDb(db);
    res.json({ deletedId: req.params.id, db: enrichBootstrap(db) });
  });

  app.post('/api/products/bulk-price', (req, res) => {
    const { productIds, rule, note } = req.body as {
      productIds?: string[];
      rule?: BulkPriceRule;
      note?: string;
    };

    if (!Array.isArray(productIds) || productIds.length === 0) {
      res.status(400).json({ error: 'Select at least one product for bulk price control.' });
      return;
    }
    if (!rule || !Number.isFinite(rule.value) || rule.value < 0) {
      res.status(400).json({ error: 'Enter a valid non-negative adjustment value.' });
      return;
    }

    const db = readDb();
    const now = new Date().toISOString();
    let updatedCount = 0;

    db.products = db.products.map((product) => {
      if (!productIds.includes(product.id)) return product;
      const nextPrice = applyBulkPriceRule(product.price, rule);
      if (nextPrice === product.price) return product;

      updatedCount += 1;
      db.priceLogs.unshift({
        id: `plog_${crypto.randomUUID().slice(0, 8)}`,
        productId: product.id,
        productTitle: product.title,
        sku: product.sku,
        oldPrice: product.price,
        newPrice: nextPrice,
        oldCompareAtPrice: product.compareAtPrice,
        newCompareAtPrice: product.compareAtPrice,
        source: 'bulk',
        note:
          note?.trim() ||
          `Bulk ${rule.direction} (${rule.mode === 'percent' ? `${rule.value}%` : `₹${rule.value}`})`,
        createdAt: now,
      });

      return {
        ...product,
        price: nextPrice,
        updatedAt: now,
      };
    });

    db.priceLogs = db.priceLogs.slice(0, 100);

    if (updatedCount > 0 && db.connection.autoSyncStorefront) {
      recordWebhookEvent(
        db,
        'catalog.bulk_price.updated',
        `Bulk updated ${updatedCount} SKU prices for ${db.connection.domain}`
      );
    }

    writeDb(db);
    res.json({ updatedCount, db: enrichBootstrap(db) });
  });

  // --- Inventory & Stock Movements (from shop-backend) ---
  app.get('/api/inventory', (req, res) => {
    const db = readDb();
    const lowOnly = req.query.lowStock === 'true';
    const items = db.products
      .map((p) => ({
        productId: p.id,
        sku: p.sku,
        name: p.title,
        quantity: p.stock,
        reorderLevel: p.reorderLevel,
        lowStock: p.stock <= p.reorderLevel,
        updatedAt: p.updatedAt,
      }))
      .filter((item) => !lowOnly || item.lowStock)
      .sort((a, b) => a.quantity - b.quantity);
    res.json({ items, movements: db.inventoryMovements });
  });

  app.post('/api/inventory/:productId/adjust', (req, res) => {
    const { change, reason, reference } = req.body as {
      change?: number;
      reason?: string;
      reference?: string;
    };
    const delta = Number(change);
    if (!Number.isInteger(delta) || delta === 0) {
      res.status(400).json({ error: 'Adjustment change must be a non-zero integer.' });
      return;
    }
    if (!reason?.trim()) {
      res.status(400).json({ error: 'A reason is required for stock adjustments.' });
      return;
    }

    const db = readDb();
    const product = db.products.find((p) => p.id === req.params.productId);
    if (!product) {
      res.status(404).json({ error: 'Product not found.' });
      return;
    }
    if (product.stock + delta < 0) {
      res.status(409).json({
        error: 'Adjustment would make stock negative.',
      });
      return;
    }

    const now = new Date().toISOString();
    product.stock += delta;
    product.updatedAt = now;

    db.inventoryMovements.unshift({
      id: `mov_${crypto.randomUUID().slice(0, 8)}`,
      productId: product.id,
      sku: product.sku,
      productTitle: product.title,
      change: delta,
      reason: reason.trim(),
      reference: reference?.trim() || null,
      createdAt: now,
    });
    db.inventoryMovements = db.inventoryMovements.slice(0, 200);

    if (db.connection.autoSyncStorefront) {
      recordWebhookEvent(
        db,
        'inventory.adjusted',
        `${product.sku} stock ${delta > 0 ? `+${delta}` : delta} (${reason.trim()}) → ${product.stock} left on ${db.connection.domain}`
      );
    }

    writeDb(db);
    res.json({ product, db: enrichBootstrap(db) });
  });

  app.patch('/api/inventory/:productId', (req, res) => {
    const reorderLevel = Number((req.body as { reorderLevel?: number }).reorderLevel);
    if (!Number.isInteger(reorderLevel) || reorderLevel < 0) {
      res.status(400).json({ error: 'Reorder level must be a non-negative integer.' });
      return;
    }
    const db = readDb();
    const product = db.products.find((p) => p.id === req.params.productId);
    if (!product) {
      res.status(404).json({ error: 'Product not found.' });
      return;
    }
    product.reorderLevel = reorderLevel;
    product.updatedAt = new Date().toISOString();
    writeDb(db);
    res.json({ product, db: enrichBootstrap(db) });
  });

  // --- Orders & Lifecycle Management (from shop-backend) ---
  app.get('/api/orders', (req, res) => {
    const authHeader = req.headers.authorization || '';
    if (authHeader.startsWith('Bearer ')) {
      const token = authHeader.slice(7).trim();
      if (token && token !== 'null' && token !== 'undefined') {
        const verified = verifyJwt(token);
        if (!verified || verified.type !== 'admin') {
          res.status(verified ? 403 : 401).json({
            error: verified ? 'Forbidden' : 'Invalid or expired admin token.',
          });
          return;
        }
      } else if (req.query.strictAuth === '1') {
        res.status(401).json({ error: 'Missing admin token.' });
        return;
      }
    } else if (req.query.strictAuth === '1') {
      res.status(401).json({ error: 'Missing Authorization Bearer header.' });
      return;
    }

    const db = readDb();
    const status = typeof req.query.status === 'string' ? req.query.status.trim() : '';
    const paymentMethod =
      typeof req.query.paymentMethod === 'string'
        ? req.query.paymentMethod.trim().toUpperCase()
        : '';
    const search =
      typeof req.query.search === 'string'
        ? req.query.search.trim().toLowerCase()
        : '';
    const sortParam = typeof req.query.sort === 'string' ? req.query.sort : '';
    const limitParam = Number(req.query.limit);

    let filtered = db.orders.filter((o) => {
      if (status && status !== 'all' && o.status !== status) return false;
      if (paymentMethod && o.paymentMethod !== paymentMethod) return false;
      if (
        search &&
        !o.orderNumber.toLowerCase().includes(search) &&
        !o.customerName.toLowerCase().includes(search) &&
        !(o.customerEmail || '').toLowerCase().includes(search) &&
        !o.phone.toLowerCase().includes(search)
      ) {
        return false;
      }
      return true;
    });

    if (sortParam === 'total_desc') {
      filtered = [...filtered].sort((a, b) => b.totalAmount - a.totalAmount);
    } else if (sortParam === 'total_asc') {
      filtered = [...filtered].sort((a, b) => a.totalAmount - b.totalAmount);
    }

    if (Number.isFinite(limitParam) && limitParam > 0) {
      filtered = filtered.slice(0, Math.floor(limitParam));
    }

    const enriched = filtered.map((o) => ({
      ...o,
      customer_name: o.customerName,
      total: o.totalAmount,
    }));

    if (req.query.format === 'array') {
      res.json(enriched);
      return;
    }

    res.json({ orders: enriched, total: enriched.length });
  });

  app.post('/api/pipeline/execute', (req, res) => {
    const body = (req.body || {}) as DeclarativePipelineRequest;
    const db = readDb();
    const result = runDeclarativePipeline(
      {
        orders: db.orders as unknown as Array<Record<string, unknown>>,
        products: db.products as unknown as Array<Record<string, unknown>>,
        customers: db.customers as unknown as Array<Record<string, unknown>>,
        inventoryMovements: db.inventoryMovements as unknown as Array<Record<string, unknown>>,
        priceLogs: db.priceLogs as unknown as Array<Record<string, unknown>>,
        webhookLogs: db.webhookLogs as unknown as Array<Record<string, unknown>>,
      },
      body
    );
    res.json(result);
  });

  app.patch('/api/orders/:id/status', (req, res) => {
    const { status: nextStatus } = req.body as { status?: OrderStatus };
    if (!nextStatus) {
      res.status(400).json({ error: 'Target order status is required.' });
      return;
    }

    const db = readDb();
    const order = db.orders.find((o) => o.id === req.params.id);
    if (!order) {
      res.status(404).json({ error: 'Order not found.' });
      return;
    }

    if (!canTransitionOrderStatus(order.status, nextStatus)) {
      res.status(409).json({
        error: `Cannot change status from ${order.status} to ${nextStatus}.`,
      });
      return;
    }

    const now = new Date().toISOString();
    const previousStatus = order.status;

    if (nextStatus === 'cancelled') {
      for (const item of order.items) {
        const product = db.products.find((p) => p.id === item.productId);
        if (product) {
          product.stock += item.quantity;
          product.updatedAt = now;
          db.inventoryMovements.unshift({
            id: `mov_${crypto.randomUUID().slice(0, 8)}`,
            productId: product.id,
            sku: product.sku,
            productTitle: product.title,
            change: item.quantity,
            reason: 'order_cancelled',
            reference: order.orderNumber,
            createdAt: now,
          });
        }
      }
      db.inventoryMovements = db.inventoryMovements.slice(0, 200);
      if (previousStatus === 'paid') {
        order.refundRequired = true;
      }
    }

    if (nextStatus === 'paid' && order.payments.length === 0) {
      order.payments.push({
        id: `pay_${crypto.randomUUID().slice(0, 8)}`,
        provider: order.paymentMethod.toLowerCase(),
        providerPaymentId: `pay_manual_${crypto.randomUUID().slice(0, 8)}`,
        amountPaise: order.totalPaise,
        status: 'captured',
        createdAt: now,
      });
    }

    order.status = nextStatus;
    order.updatedAt = now;

    recordWebhookEvent(
      db,
      `order.${nextStatus}`,
      `Order ${order.orderNumber} moved from ${previousStatus} to ${nextStatus}`
    );

    writeDb(db);
    res.json({ order, db: enrichBootstrap(db) });
  });

  app.post('/api/orders', (req, res) => {
    const {
      customerName,
      customerEmail,
      phone,
      address,
      city,
      state,
      postalCode,
      paymentMethod,
      status: requestedStatus,
      sourceWebsite,
      items,
    } = req.body as {
      customerName?: string;
      customerEmail?: string;
      phone?: string;
      address?: string;
      city?: string;
      state?: string;
      postalCode?: string;
      paymentMethod?: 'COD' | 'UPI' | 'ONLINE';
      status?: OrderStatus;
      sourceWebsite?: string;
      items?: Array<{
        productId?: string;
        title?: string;
        sku?: string;
        price?: number;
        quantity: number;
      }>;
    };

    if (!customerName?.trim() || !phone?.trim() || !address?.trim() || !postalCode?.trim()) {
      res.status(400).json({ error: 'Customer name, phone, address, and PIN code are required.' });
      return;
    }
    if (!Array.isArray(items) || items.length === 0) {
      res.status(400).json({ error: 'Select or enter at least one product for the order.' });
      return;
    }

    const db = readDb();
    const now = new Date().toISOString();
    const orderNumber = `ORD-KCB-${1041 + db.orders.length}`;
    let totalAmount = 0;
    const orderItems: OrderRecord['items'] = [];

    for (const item of items) {
      const qty = Math.max(1, Math.floor(Number(item.quantity) || 1));
      const product = item.productId
        ? db.products.find((p) => p.id === item.productId)
        : undefined;

      if (product) {
        if (product.stock < qty) {
          res.status(409).json({ error: `Insufficient stock for ${product.title}.` });
          return;
        }
        product.stock -= qty;
        product.updatedAt = now;
        const unitPricePaise = inrToPaise(product.price);
        totalAmount += product.price * qty;
        orderItems.push({
          productId: product.id,
          title: product.title,
          sku: product.sku,
          price: product.price,
          unitPricePaise,
          quantity: qty,
          lineTotalPaise: unitPricePaise * qty,
        });
        db.inventoryMovements.unshift({
          id: `mov_${crypto.randomUUID().slice(0, 8)}`,
          productId: product.id,
          sku: product.sku,
          productTitle: product.title,
          change: -qty,
          reason: 'sale',
          reference: orderNumber,
          createdAt: now,
        });
      } else if (item.title?.trim() && Number(item.price) >= 0) {
        const unitPrice = Number(item.price) || 0;
        const unitPricePaise = inrToPaise(unitPrice);
        totalAmount += unitPrice * qty;
        orderItems.push({
          productId: `web_${slugifyHandle(item.title) || 'item'}`,
          title: item.title.trim(),
          sku: item.sku?.trim().toUpperCase() || 'WEB-ITEM',
          price: unitPrice,
          unitPricePaise,
          quantity: qty,
          lineTotalPaise: unitPricePaise * qty,
        });
      } else {
        res.status(400).json({ error: 'Selected product not found in catalog.' });
        return;
      }
    }
    db.inventoryMovements = db.inventoryMovements.slice(0, 200);

    const linkedWebsite = sourceWebsite?.trim() || db.connection.domain;
    const normalizedEmail =
      customerEmail?.trim().toLowerCase() ||
      `${customerName.trim().toLowerCase().replace(/[^a-z0-9]+/g, '.')}@customer.kcross.in`;

    let customer = db.customers.find((c) => c.email === normalizedEmail);
    if (!customer) {
      customer = {
        id: `cust_${crypto.randomUUID().slice(0, 8)}`,
        name: customerName.trim(),
        email: normalizedEmail,
        phone: phone.trim(),
        address: address.trim(),
        city: city?.trim() || undefined,
        state: state?.trim() || undefined,
        postalCode: postalCode.trim(),
        sourceWebsite: linkedWebsite,
        createdAt: now,
      };
      db.customers.unshift(customer);
    } else {
      customer.phone = phone.trim() || customer.phone;
      customer.address = address.trim() || customer.address;
      customer.city = city?.trim() || customer.city;
      customer.state = state?.trim() || customer.state;
      customer.postalCode = postalCode.trim() || customer.postalCode;
      customer.sourceWebsite = customer.sourceWebsite || linkedWebsite;
    }

    const totalPaise = inrToPaise(totalAmount);
    const chosenMethod: OrderRecord['paymentMethod'] =
      paymentMethod === 'ONLINE' ? 'ONLINE' : paymentMethod === 'UPI' ? 'UPI' : 'COD';
    const initialStatus: OrderStatus =
      requestedStatus && ['pending_payment', 'paid', 'shipped', 'delivered'].includes(requestedStatus)
        ? requestedStatus
        : chosenMethod === 'ONLINE'
          ? 'pending_payment'
          : 'paid';

    const order: OrderRecord = {
      id: `ord_${crypto.randomUUID().slice(0, 8)}`,
      orderNumber,
      customerId: customer.id,
      customerName: customer.name,
      customerEmail: customer.email,
      phone: phone.trim(),
      address: address.trim(),
      city: city?.trim() || undefined,
      state: state?.trim() || undefined,
      postalCode: postalCode.trim(),
      status: initialStatus,
      paymentMethod: chosenMethod,
      sourceWebsite: linkedWebsite,
      items: orderItems,
      payments:
        initialStatus === 'paid' && chosenMethod !== 'COD'
          ? [
              {
                id: `pay_${crypto.randomUUID().slice(0, 8)}`,
                provider: chosenMethod.toLowerCase(),
                providerPaymentId: `${chosenMethod.toLowerCase()}_${crypto.randomUUID().slice(0, 8)}`,
                amountPaise: totalPaise,
                status: 'captured',
                createdAt: now,
              },
            ]
          : [],
      totalAmount,
      totalPaise,
      createdAt: now,
      updatedAt: now,
    };

    db.orders.unshift(order);
    recordWebhookEvent(
      db,
      'order.created',
      `Order ${order.orderNumber} (₹${order.totalAmount}) linked to ${linkedWebsite}`
    );
    writeDb(db);
    res.status(201).json({ order, db: enrichBootstrap(db) });
  });

  // --- Inbound Website Order & Customer Receiver Routes ---
  app.post('/api/orders/notify', (req, res) => {
    const db = readDb();
    if (Array.isArray(req.body)) {
      let created = 0;
      let updated = 0;
      let skipped = 0;
      for (const row of req.body) {
        const result = ingestWebsiteOrder(db, row);
        if (result.ok) {
          if (result.created) created += 1;
          else updated += 1;
        } else {
          skipped += 1;
        }
      }
      if (created === 0 && updated === 0) {
        res.status(400).json({ ok: false, error: 'No valid orders found in payload array.' });
        return;
      }
      writeDb(db);
      res.status(created > 0 ? 201 : 200).json({
        ok: true,
        processed: created + updated,
        created,
        updated,
        skipped,
        db: enrichBootstrap(db),
      });
      return;
    }

    const result = ingestWebsiteOrder(db, req.body);
    if (!result.ok) {
      res.status(400).json({ ok: false, error: result.error });
      return;
    }
    writeDb(db);
    res.status(result.created ? 201 : 200).json({
      ok: true,
      notification: {
        id: `notif_${result.order.id}`,
        orderNumber: result.order.orderNumber,
        status: result.order.status,
        recipientEmail: result.customer.email,
        sentAt: new Date().toISOString(),
      },
      order: result.order,
      customer: result.customer,
      db: enrichBootstrap(db),
    });
  });

  app.post('/api/orders/import-website', (req, res) => {
    const db = readDb();
    const body = req.body as { orders?: unknown[]; sourceWebsite?: string } | unknown[];
    const rows = Array.isArray(body)
      ? body
      : body && typeof body === 'object' && Array.isArray(body.orders)
        ? body.orders
        : body && typeof body === 'object'
          ? [body]
          : [];
    const fallbackWebsite =
      !Array.isArray(body) &&
      body &&
      typeof body === 'object' &&
      typeof body.sourceWebsite === 'string' &&
      body.sourceWebsite.trim()
        ? body.sourceWebsite.trim()
        : db.connection.domain;

    let created = 0;
    let updated = 0;
    const errors: string[] = [];

    for (const row of rows) {
      if (!row || typeof row !== 'object') {
        errors.push('Skipped non-object entry.');
        continue;
      }
      const merged = {
        ...(row as Record<string, unknown>),
        sourceWebsite:
          typeof (row as Record<string, unknown>).sourceWebsite === 'string' &&
          String((row as Record<string, unknown>).sourceWebsite).trim()
            ? String((row as Record<string, unknown>).sourceWebsite).trim()
            : fallbackWebsite,
      };
      const result = ingestWebsiteOrder(db, merged);
      if (result.ok) {
        if (result.created) created += 1;
        else updated += 1;
      } else {
        errors.push(result.error);
      }
    }

    if (created === 0 && updated === 0) {
      res.status(400).json({
        ok: false,
        error: errors[0] || 'No valid website orders found to import.',
      });
      return;
    }

    recordWebhookEvent(
      db,
      'website.orders.imported',
      `Imported ${created + updated} website order(s) (${created} new, ${updated} updated) from ${fallbackWebsite}`
    );
    writeDb(db);
    res.status(created > 0 ? 201 : 200).json({
      ok: true,
      processed: created + updated,
      created,
      updated,
      skipped: errors.length,
      db: enrichBootstrap(db),
    });
  });

  app.post('/api/webhooks/website-order', (req, res) => {
    const db = readDb();
    const result = ingestWebsiteOrder(db, req.body);
    if (!result.ok) {
      res.status(400).json({ received: false, error: result.error });
      return;
    }
    writeDb(db);
    res.status(result.created ? 201 : 200).json({
      received: true,
      created: result.created,
      order: result.order,
      customer: result.customer,
      db: enrichBootstrap(db),
    });
  });

  app.post('/api/storefront/customers', (req, res) => {
    const {
      name,
      email,
      phone,
      address,
      city,
      state,
      postalCode,
      pinCode,
      sourceWebsite,
    } = req.body as Partial<CustomerRecord> & { pinCode?: string };

    if (!name?.trim() || !email?.trim() || !email.includes('@')) {
      res.status(400).json({ error: 'Customer name and valid email are required.' });
      return;
    }

    const db = readDb();
    const customer = upsertCustomerRecord(db, {
      name,
      email,
      phone,
      address,
      city,
      state,
      postalCode: postalCode || pinCode,
      sourceWebsite: sourceWebsite?.trim() || db.connection.domain,
    });
    recordWebhookEvent(
      db,
      'website.customer.received',
      `Captured website customer ${customer.name} (${customer.email}) from ${customer.sourceWebsite}`
    );
    writeDb(db);
    res.status(201).json({ ok: true, customer, db: enrichBootstrap(db) });
  });

  // --- Customers Directory ---
  app.get('/api/customers', (req, res) => {
    const db = readDb();
    const q = typeof req.query.q === 'string' ? req.query.q.trim().toLowerCase() : '';
    const customers = db.customers
      .filter(
        (c) =>
          !q ||
          c.name.toLowerCase().includes(q) ||
          c.email.toLowerCase().includes(q) ||
          (c.phone || '').includes(q)
      )
      .map((c) => ({
        ...c,
        orderCount: db.orders.filter((o) => o.customerId === c.id).length,
      }));
    res.json({ customers });
  });

  app.post('/api/customers', (req, res) => {
    const { name, email, phone, address, city, state, postalCode, sourceWebsite } =
      req.body as Partial<CustomerRecord>;

    if (!name?.trim() || !email?.trim() || !email.includes('@')) {
      res.status(400).json({ error: 'Customer name and a valid email address are required.' });
      return;
    }

    const db = readDb();
    const normalizedEmail = email.trim().toLowerCase();
    if (db.customers.some((c) => c.email.toLowerCase() === normalizedEmail)) {
      res.status(409).json({ error: 'A customer with this email already exists.' });
      return;
    }

    const customer: CustomerRecord = {
      id: `cust_${crypto.randomUUID().slice(0, 8)}`,
      name: name.trim(),
      email: normalizedEmail,
      phone: phone?.trim() || null,
      address: address?.trim() || undefined,
      city: city?.trim() || undefined,
      state: state?.trim() || undefined,
      postalCode: postalCode?.trim() || undefined,
      sourceWebsite: sourceWebsite?.trim() || db.connection.domain,
      createdAt: new Date().toISOString(),
    };

    db.customers.unshift(customer);
    writeDb(db);
    res.status(201).json({ customer, db: enrichBootstrap(db) });
  });

  app.patch('/api/customers/:id', (req, res) => {
    const db = readDb();
    const customer = db.customers.find((c) => c.id === req.params.id);
    if (!customer) {
      res.status(404).json({ error: 'Customer not found.' });
      return;
    }
    const { name, phone, address, city, state, postalCode } =
      req.body as Partial<CustomerRecord>;
    if (name !== undefined && name.trim()) customer.name = name.trim();
    if (phone !== undefined) customer.phone = phone?.trim() || null;
    if (address !== undefined) customer.address = address?.trim() || undefined;
    if (city !== undefined) customer.city = city?.trim() || undefined;
    if (state !== undefined) customer.state = state?.trim() || undefined;
    if (postalCode !== undefined) customer.postalCode = postalCode?.trim() || undefined;
    writeDb(db);
    res.json({ customer, db: enrichBootstrap(db) });
  });

  // --- JSON File Database Status & Export / Restore ---
  app.get('/api/database/status', (_req, res) => {
    const db = readDb();
    const auth = readAuthStore();
    let fileSizeBytes = 0;
    let lastModifiedAt = new Date().toISOString();
    let authFileSizeBytes = 0;
    let authLastModifiedAt = new Date().toISOString();
    try {
      const stats = fs.statSync(DB_FILE);
      fileSizeBytes = stats.size;
      lastModifiedAt = stats.mtime.toISOString();
    } catch {
      // File created on readDb
    }
    try {
      const authStats = fs.statSync(AUTH_DB_FILE);
      authFileSizeBytes = authStats.size;
      authLastModifiedAt = authStats.mtime.toISOString();
    } catch {
      // File created on readAuthStore
    }
    res.json({
      engine: 'JSON File Store',
      framework: 'Vite + React + Express',
      storeFilePath: 'data/store-db.json',
      authFilePath: 'data/auth-db.json',
      fileSizeBytes,
      lastModifiedAt,
      authFileSizeBytes,
      authLastModifiedAt,
      websiteAccountCount: auth.websiteAccounts.length,
      counts: {
        products: db.products.length,
        orders: db.orders.length,
        customers: db.customers.length,
        priceLogs: db.priceLogs.length,
        inventoryMovements: db.inventoryMovements.length,
        webhookLogs: db.webhookLogs.length,
      },
    });
  });

  app.get('/api/database/auth', (_req, res) => {
    const auth = readAuthStore();
    res.json(sanitizeAuthStore(auth));
  });

  app.get('/api/backup/export', (req, res) => {
    const stamp = new Date().toISOString().slice(0, 10);
    if (req.query.file === 'auth') {
      const sanitized = sanitizeAuthStore(readAuthStore());
      res.setHeader('Content-Type', 'application/json; charset=utf-8');
      res.setHeader(
        'Content-Disposition',
        `attachment; filename="auth-db-${stamp}.json"`
      );
      res.send(JSON.stringify(sanitized, null, 2));
      return;
    }

    const db = readDb();
    const format = req.query.format === 'sql' ? 'sql' : 'json';

    if (format === 'sql') {
      const sql = generateSqlBackupDump(db);
      res.setHeader('Content-Type', 'application/sql; charset=utf-8');
      res.setHeader(
        'Content-Disposition',
        `attachment; filename="shopifying-backup-${stamp}.sql"`
      );
      res.send(sql);
      return;
    }

    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    res.setHeader(
      'Content-Disposition',
      `attachment; filename="shopifying-backup-${stamp}.json"`
    );
    res.send(JSON.stringify(db, null, 2));
  });

  app.post('/api/backup/restore', (req, res) => {
    const validation = validateBackupPayload(req.body);
    if (!validation.valid) {
      res.status(400).json({ error: validation.error });
      return;
    }

    const restored = hydrateLegacyDb(validation.data);
    recordWebhookEvent(
      restored,
      'backup.restored',
      `Restored backup snapshot (${restored.products.length} products, ${restored.orders.length} orders, ${restored.customers.length} customers)`
    );
    writeDb(restored);
    res.json({ restored: true, db: enrichBootstrap(restored) });
  });

  // --- Store Connection & Webhooks ---
  app.patch('/api/connection', (req, res) => {
    const db = readDb();
    const body = req.body as Partial<StoreConnection>;
    const prevDomain = db.connection.domain;
    const prevDbId = db.connection.firestoreDatabaseId || '';
    db.connection = {
      ...db.connection,
      storeName:
        body.storeName !== undefined
          ? body.storeName.trim() || db.connection.storeName
          : db.connection.storeName,
      tagline:
        body.tagline !== undefined
          ? body.tagline.trim() || 'India Beauty Commerce'
          : db.connection.tagline,
      domain: body.domain !== undefined ? body.domain.trim() : db.connection.domain,
      backupBackendUrl:
        body.backupBackendUrl !== undefined
          ? body.backupBackendUrl.trim()
          : db.connection.backupBackendUrl,
      webhookUrl:
        body.webhookUrl !== undefined ? body.webhookUrl.trim() : db.connection.webhookUrl,
      firestoreDatabaseId:
        body.firestoreDatabaseId !== undefined
          ? body.firestoreDatabaseId.trim()
          : db.connection.firestoreDatabaseId || '',
      webhookEnabled:
        body.webhookEnabled !== undefined
          ? Boolean(body.webhookEnabled)
          : db.connection.webhookEnabled,
      autoSyncStorefront:
        body.autoSyncStorefront !== undefined
          ? Boolean(body.autoSyncStorefront)
          : db.connection.autoSyncStorefront,
      syncStatus: body.syncStatus !== undefined ? body.syncStatus : db.connection.syncStatus,
      lastSyncAt: new Date().toISOString(),
    };
    if (
      db.connection.domain !== prevDomain ||
      (db.connection.firestoreDatabaseId || '') !== prevDbId
    ) {
      websiteFirebaseCache.clear();
    }
    writeDb(db);
    res.json({ connection: db.connection, db: enrichBootstrap(db) });
  });

  app.get('/api/connection/website-firebase-config', async (req, res) => {
    const db = readDb();
    const rawDomain =
      typeof req.query.domain === 'string' && req.query.domain.trim()
        ? req.query.domain.trim()
        : db.connection.domain;
    const dbId =
      typeof req.query.databaseId === 'string' && req.query.databaseId.trim()
        ? req.query.databaseId.trim()
        : db.connection.firestoreDatabaseId ?? DEFAULT_FIRESTORE_DATABASE_ID;
    const forceRefresh = req.query.refresh === '1';

    if (!isAllowedOutboundUrl(rawDomain)) {
      res.status(400).json({ error: 'Connected website URL is invalid or private.' });
      return;
    }

    const origin = new URL(rawDomain).origin;
    try {
      const info = await resolveWebsiteFirebaseInfo(origin, forceRefresh, dbId);
      res.json({
        domain: origin,
        firebaseConfig: info.config,
        firestoreProjectId: info.config.projectId,
        firestoreDatabaseId: info.config.firestoreDatabaseId || '',
        firestoreDatabaseReady: info.firestoreDatabaseReady,
        storefrontBundleMissingDbId: info.storefrontBundleMissingDbId,
      });
    } catch (err) {
      res.status(502).json({
        error:
          err instanceof Error
            ? err.message
            : `Unable to read Firebase configuration from ${origin}.`,
      });
    }
  });

  app.post('/api/storefront/sync-website-account', (req, res) => {
    const db = readDb();
    const body = req.body as {
      uid?: string;
      displayName?: string;
      email?: string;
      phoneNumber?: string;
      provider?: string;
      defaultAddress?: string;
      defaultCity?: string;
      defaultPinCode?: string;
      sourceWebsite?: string;
      orders?: unknown[];
    };

    const sourceWebsite =
      typeof body.sourceWebsite === 'string' && body.sourceWebsite.trim()
        ? body.sourceWebsite.trim()
        : db.connection.domain;

    const email = String(body.email || '')
      .trim()
      .toLowerCase();
    const displayName = String(body.displayName || '').trim();

    let customer: CustomerRecord | null = null;
    if (email && email.includes('@')) {
      customer = upsertCustomerRecord(db, {
        name: displayName || email.split('@')[0] || 'Website Customer',
        email,
        phone: body.phoneNumber?.trim() || null,
        address: body.defaultAddress?.trim() || undefined,
        city: body.defaultCity?.trim() || undefined,
        postalCode: body.defaultPinCode?.trim() || undefined,
        sourceWebsite,
      });
    }

    const rawOrders = Array.isArray(body.orders) ? body.orders : [];
    let syncedOrders = 0;
    let createdOrders = 0;

    for (const rawOrder of rawOrders) {
      if (!rawOrder || typeof rawOrder !== 'object') continue;
      const mergedOrder = {
        ...(rawOrder as Record<string, unknown>),
        sourceWebsite,
        ...((rawOrder as Record<string, unknown>).phoneNumber
          ? {}
          : body.phoneNumber
            ? { phoneNumber: body.phoneNumber }
            : {}),
      };
      const result = ingestWebsiteOrder(db, mergedOrder);
      if (result.ok) {
        syncedOrders += 1;
        if (result.created) createdOrders += 1;
      }
    }

    if (body.uid?.trim() || (email && email.includes('@'))) {
      const auth = readAuthStore();
      upsertWebsiteAuthAccount(auth, {
        uid: body.uid?.trim() || customer?.id || email,
        customerId: customer?.id || null,
        email,
        displayName: displayName || customer?.name || email || 'Website User',
        ...(body.phoneNumber?.trim() ? { phoneNumber: body.phoneNumber.trim() } : {}),
        provider: body.provider?.trim() || 'firebase',
        sourceWebsite,
        orderCount: syncedOrders,
        lastSyncedAt: new Date().toISOString(),
      });
      writeAuthStore(auth);
    }

    if (customer || createdOrders > 0) {
      recordWebhookEvent(
        db,
        'website.account.synced',
        `Synced website account ${customer?.email || body.uid || 'user'} (${syncedOrders} orders, ${createdOrders} new) from ${sourceWebsite}`
      );
    }

    writeDb(db);
    res.json({
      synced: true,
      syncedOrders,
      createdOrders,
      customer,
      db: enrichBootstrap(db),
    });
  });

  app.post('/api/connection/verify', async (req, res) => {
    const db = readDb();
    const candidate =
      typeof (req.body as { domain?: string })?.domain === 'string' &&
      (req.body as { domain?: string }).domain!.trim()
        ? (req.body as { domain?: string }).domain!.trim()
        : db.connection.domain;

    if (!isAllowedOutboundUrl(candidate)) {
      res.status(400).json({ error: 'Invalid or private website URL.' });
      return;
    }

    const started = Date.now();
    try {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 5000);
      const response = await fetch(candidate, {
        method: 'GET',
        signal: controller.signal,
      });
      clearTimeout(timer);
      const html = await response.text();
      const titleMatch = html.match(/<title[^>]*>([^<]+)<\/title>/i);
      const rawTitle = titleMatch ? titleMatch[1].trim() : db.connection.storeName;
      const title = rawTitle
        .replace(/&amp;/g, '&')
        .replace(/&quot;/g, '"')
        .replace(/&#39;|&apos;/g, "'")
        .replace(/&lt;/g, '<')
        .replace(/&gt;/g, '>');
      const latencyMs = Date.now() - started;

      db.connection.domain = candidate;
      db.connection.lastSyncAt = new Date().toISOString();
      db.connection.syncStatus = response.ok ? 'connected' : 'paused';
      recordWebhookEvent(
        db,
        'website.verified',
        `Verified live website ${candidate} (HTTP ${response.status} in ${latencyMs}ms)`,
        response.status,
        response.ok ? 'delivered' : 'failed'
      );
      writeDb(db);
      res.json({
        reachable: response.ok,
        statusCode: response.status,
        latencyMs,
        title,
        domain: candidate,
        db: enrichBootstrap(db),
      });
    } catch {
      res.status(502).json({
        reachable: false,
        error: `Could not reach ${candidate} right now.`,
      });
    }
  });

  app.post('/api/connection/sync', async (req, res) => {
    const db = readDb();
    const rawScope = (req.body as { scope?: string })?.scope;
    const scope =
      rawScope === 'inventory' ||
      rawScope === 'pricing' ||
      rawScope === 'products' ||
      rawScope === 'orders' ||
      rawScope === 'customers'
        ? rawScope
        : 'products';
    const targetDomain = db.connection.domain;

    if (!isAllowedOutboundUrl(targetDomain)) {
      res.status(400).json({ error: 'Connected website URL is invalid or private.' });
      return;
    }

    const activeProducts = db.products.filter((p) => p.status === 'active').length;
    const inStockSkus = db.products.filter((p) => p.stock > 0).length;
    const totalUnits = db.products.reduce((sum, p) => sum + p.stock, 0);

    const started = Date.now();
    let statusCode = 200;
    let reachable = true;
    try {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 5000);
      const response = await fetch(targetDomain, {
        method: 'GET',
        signal: controller.signal,
      });
      clearTimeout(timer);
      statusCode = response.status;
      reachable = response.ok;
    } catch {
      res.status(502).json({
        synced: false,
        error: `Could not reach ${targetDomain} to sync ${scope}.`,
      });
      return;
    }

    let importedOrders = 0;
    let importedCustomers = 0;
    let apiEndpointAvailable = true;
    let firestoreDatabaseReady: boolean | null = null;
    let firestoreProjectId: string | undefined;
    let firestoreDatabaseId: string | undefined =
      (db.connection.firestoreDatabaseId ?? DEFAULT_FIRESTORE_DATABASE_ID).trim() || undefined;
    let storefrontBundleMissingDbId = false;

    if (reachable && (scope === 'orders' || scope === 'customers')) {
      const origin = new URL(targetDomain).origin;
      try {
        const fbInfo = await resolveWebsiteFirebaseInfo(
          origin,
          false,
          db.connection.firestoreDatabaseId ?? DEFAULT_FIRESTORE_DATABASE_ID
        );
        firestoreDatabaseReady = fbInfo.firestoreDatabaseReady;
        firestoreProjectId = fbInfo.config.projectId;
        firestoreDatabaseId = fbInfo.config.firestoreDatabaseId || firestoreDatabaseId;
        storefrontBundleMissingDbId = fbInfo.storefrontBundleMissingDbId;
      } catch {
        // Optional Firebase probe
      }

      if (scope === 'orders') {
        apiEndpointAvailable = false;
        try {
          const ordRes = await fetch(`${origin}/api/orders`, {
            signal: AbortSignal.timeout(3000),
          });
          const ct = ordRes.headers.get('content-type') || '';
          if (ordRes.ok && ct.includes('application/json')) {
            apiEndpointAvailable = true;
            const payload = (await ordRes.json()) as
              | unknown[]
              | { orders?: unknown[]; items?: unknown[] };
            const rows = Array.isArray(payload)
              ? payload
              : Array.isArray(payload.orders)
                ? payload.orders
                : Array.isArray(payload.items)
                  ? payload.items
                  : [];
            for (const row of rows) {
              const ingested = ingestWebsiteOrder(db, row);
              if (ingested.ok && ingested.created) importedOrders += 1;
            }
          }
        } catch {
          // Website uses push notifications (/api/orders/notify) or SPA routes
        }
      }
      if (scope === 'customers') {
        apiEndpointAvailable = false;
        try {
          const custRes = await fetch(`${origin}/api/customers`, {
            signal: AbortSignal.timeout(3000),
          });
          const ct = custRes.headers.get('content-type') || '';
          if (custRes.ok && ct.includes('application/json')) {
            apiEndpointAvailable = true;
            const payload = (await custRes.json()) as
              | unknown[]
              | { customers?: unknown[]; items?: unknown[] };
            const rows = Array.isArray(payload)
              ? payload
              : Array.isArray(payload.customers)
                ? payload.customers
                : Array.isArray(payload.items)
                  ? payload.items
                  : [];
            const prevCount = db.customers.length;
            for (const row of rows) {
              if (row && typeof row === 'object') {
                const c = row as Record<string, unknown>;
                const email = String(c.email || '').trim();
                const name = String(c.name || '').trim();
                if (email && email.includes('@') && name) {
                  upsertCustomerRecord(db, {
                    name,
                    email,
                    phone: typeof c.phone === 'string' ? c.phone : null,
                    address: typeof c.address === 'string' ? c.address : undefined,
                    city: typeof c.city === 'string' ? c.city : undefined,
                    state: typeof c.state === 'string' ? c.state : undefined,
                    postalCode:
                      typeof c.postalCode === 'string'
                        ? c.postalCode
                        : typeof c.pinCode === 'string'
                          ? c.pinCode
                          : undefined,
                    sourceWebsite: targetDomain,
                  });
                }
              }
            }
            importedCustomers = Math.max(0, db.customers.length - prevCount);
          }
        } catch {
          // Website uses push notifications or order capture
        }
      }
    }

    const latencyMs = Date.now() - started;
    db.connection.syncStatus = reachable ? 'connected' : 'paused';
    const orderCount = db.orders.length;
    const customerCount = db.customers.length;
    const warning = buildWebsiteSyncWarning({
      domain: targetDomain,
      scope,
      importedCount: scope === 'orders' ? importedOrders : importedCustomers,
      apiEndpointAvailable,
      firestoreDatabaseReady,
      firestoreProjectId,
      firestoreDatabaseId,
      storefrontBundleMissingDbId,
    });

    const eventName =
      scope === 'inventory'
        ? 'inventory.synced'
        : scope === 'pricing'
          ? 'pricing.synced'
          : scope === 'orders'
            ? 'orders.synced'
            : scope === 'customers'
              ? 'customers.synced'
              : 'catalog.synced';

    const summaryText = warning
      ? warning
      : scope === 'inventory'
        ? `Synced ${inStockSkus} in-stock SKUs (${totalUnits} units) with ${targetDomain} (HTTP ${statusCode})`
        : scope === 'pricing'
          ? `Synced ${activeProducts} active INR prices with ${targetDomain} (HTTP ${statusCode})`
          : scope === 'orders'
            ? `Synced ${orderCount} orders (${importedOrders} new) with ${targetDomain} (HTTP ${statusCode})`
            : scope === 'customers'
              ? `Synced ${customerCount} customers (${importedCustomers} new) with ${targetDomain} (HTTP ${statusCode})`
              : `Synced ${activeProducts} active products & images with ${targetDomain} (HTTP ${statusCode})`;

    recordWebhookEvent(
      db,
      eventName,
      summaryText,
      statusCode,
      reachable ? 'delivered' : 'failed'
    );
    writeDb(db);

    res.json({
      synced: reachable,
      scope,
      activeProducts,
      inStockSkus,
      totalUnits,
      orderCount,
      customerCount,
      importedOrders,
      importedCustomers,
      apiEndpointAvailable,
      firestoreDatabaseReady,
      firestoreProjectId,
      firestoreDatabaseId: firestoreDatabaseId || '',
      storefrontBundleMissingDbId,
      warning,
      statusCode,
      latencyMs,
      domain: targetDomain,
      db: enrichBootstrap(db),
    });
  });

  app.post('/api/connection/rotate-key', (_req, res) => {
    const db = readDb();
    db.connection.apiKey = `kcb_live_${crypto.randomBytes(10).toString('hex')}`;
    db.connection.lastSyncAt = new Date().toISOString();
    recordWebhookEvent(
      db,
      'storefront.key.rotated',
      `Rotated Storefront API Key for ${db.connection.storeName}`
    );
    writeDb(db);
    res.json({ connection: db.connection, db: enrichBootstrap(db) });
  });

  app.post('/api/connection/test-webhook', async (_req, res) => {
    const db = readDb();
    const targetUrl = db.connection.webhookUrl;
    let statusCode = 200;
    let status: WebhookEvent['status'] = 'delivered';
    let summary = `Test sync ping sent to ${db.connection.storeName} (${db.products.filter((p) => p.status === 'active').length} active products)`;

    if (
      targetUrl &&
      /^https?:\/\//i.test(targetUrl) &&
      !targetUrl.includes('kcrossindiabeautystore.com')
    ) {
      if (!isAllowedOutboundUrl(targetUrl)) {
        statusCode = 400;
        status = 'failed';
        summary = 'Blocked private or local webhook target URL';
      } else {
        try {
          const controller = new AbortController();
          const timer = setTimeout(() => controller.abort(), 3500);
          const response = await fetch(targetUrl, {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              'X-KCross-Store-Key': db.connection.apiKey,
            },
            body: JSON.stringify({
              event: 'storefront.sync.ping',
              store: db.connection.storeName,
              activeProducts: db.products.filter((p) => p.status === 'active').length,
              timestamp: new Date().toISOString(),
            }),
            signal: controller.signal,
          });
          clearTimeout(timer);
          statusCode = response.status;
          status = response.ok ? 'delivered' : 'failed';
          summary = `HTTP POST to ${targetUrl} returned ${response.status}`;
        } catch {
          statusCode = 502;
          status = 'failed';
          summary = `Endpoint ${targetUrl} unreachable from container (recorded failed delivery)`;
        }
      }
    }

    const event = recordWebhookEvent(db, 'storefront.sync.ping', summary, statusCode, status);
    writeDb(db);
    res.json({ event, db: enrichBootstrap(db) });
  });

  // --- shop-backend Compatible Public Catalog API (/api/catalog/*) ---
  app.get('/api/catalog/categories', (_req, res) => {
    const db = readDb();
    const categories = Array.from(new Set(db.products.map((p) => p.category)))
      .sort()
      .map((name, idx) => ({
        id: idx + 1,
        name,
        slug: slugifyHandle(name),
      }));
    res.json(categories);
  });

  app.get('/api/catalog/products', (req, res) => {
    const db = readDb();
    const category = typeof req.query.category === 'string' ? req.query.category.trim() : '';
    const q = typeof req.query.q === 'string' ? req.query.q.trim().toLowerCase() : '';
    const items = db.products
      .filter((p) => p.status === 'active')
      .filter((p) => {
        if (category && slugifyHandle(p.category) !== category && p.category !== category) {
          return false;
        }
        if (q && !p.title.toLowerCase().includes(q) && !p.sku.toLowerCase().includes(q)) {
          return false;
        }
        return true;
      })
      .map((p) => ({
        id: p.id,
        sku: p.sku,
        name: p.title,
        slug: p.handle,
        description: p.description,
        price_paise: inrToPaise(p.price),
        category: slugifyHandle(p.category),
        in_stock: p.stock > 0,
        primaryImage: getPrimaryImage(p.images)?.url ?? null,
      }));
    res.json({ page: 1, limit: items.length || 20, total: items.length, items });
  });

  app.get('/api/catalog/products/:slug', (req, res) => {
    const db = readDb();
    const found = db.products.find(
      (p) => p.status === 'active' && (p.handle === req.params.slug || p.id === req.params.slug)
    );
    if (!found) {
      res.status(404).json({ error: 'Product not found' });
      return;
    }
    res.json({
      id: found.id,
      sku: found.sku,
      name: found.title,
      slug: found.handle,
      description: found.description,
      price_paise: inrToPaise(found.price),
      category: slugifyHandle(found.category),
      in_stock: found.stock > 0,
      images: found.images,
    });
  });

  // --- shop-backend Compatible JWT-Protected Admin API (/api/admin/*) ---
  app.get('/api/admin/products', requireJwtType('admin'), (_req, res) => {
    const db = readDb();
    res.json(
      db.products.map((p) => ({
        id: p.id,
        sku: p.sku,
        name: p.title,
        slug: p.handle,
        price_paise: inrToPaise(p.price),
        category_name: p.category,
        stock: p.stock,
        reorder_level: p.reorderLevel,
        is_active: p.status === 'active',
      }))
    );
  });

  app.get('/api/admin/inventory', requireJwtType('admin'), (req, res) => {
    const db = readDb();
    const lowOnly = req.query.lowStock === 'true';
    res.json(
      db.products
        .map((p) => ({
          product_id: p.id,
          sku: p.sku,
          name: p.title,
          quantity: p.stock,
          reorder_level: p.reorderLevel,
          low_stock: p.stock <= p.reorderLevel,
        }))
        .filter((row) => !lowOnly || row.low_stock)
    );
  });

  app.get('/api/admin/orders', requireJwtType('admin'), (_req, res) => {
    const db = readDb();
    res.json({ total: db.orders.length, items: db.orders });
  });

  app.get('/api/admin/customers', requireJwtType('admin'), (_req, res) => {
    const db = readDb();
    res.json({ total: db.customers.length, items: db.customers });
  });

  // --- Storefront Customer API (KCross India Beauty Store Live Preview & Website) ---
  app.get('/api/storefront/products', (req, res) => {
    const db = readDb();
    if (db.connection.syncStatus === 'paused') {
      res.status(503).json({
        error: 'Storefront sync is currently paused in the backend.',
        store: db.connection.storeName,
      });
      return;
    }

    const categoryFilter = typeof req.query.category === 'string' ? req.query.category.trim() : '';
    const queryFilter = typeof req.query.q === 'string' ? req.query.q.trim().toLowerCase() : '';

    const activeProducts = db.products
      .filter((p) => p.status === 'active')
      .filter((p) => {
        if (categoryFilter && categoryFilter !== 'All' && p.category !== categoryFilter) {
          return false;
        }
        if (
          queryFilter &&
          !p.title.toLowerCase().includes(queryFilter) &&
          !p.sku.toLowerCase().includes(queryFilter) &&
          !p.category.toLowerCase().includes(queryFilter)
        ) {
          return false;
        }
        return true;
      })
      .map((p) => {
        const primaryImage = getPrimaryImage(p.images);
        return {
          id: p.id,
          title: p.title,
          handle: p.handle,
          sku: p.sku,
          category: p.category,
          description: p.description,
          currency: db.connection.currency,
          price: p.price,
          pricePaise: inrToPaise(p.price),
          compareAtPrice: p.compareAtPrice,
          discountPercent: calculateDiscountPercent(p.price, p.compareAtPrice),
          gstRate: p.gstRate,
          inStock: p.stock > 0,
          stock: p.stock,
          primaryImage: primaryImage ? primaryImage.url : null,
          images: p.images,
          updatedAt: p.updatedAt,
        };
      });

    res.json({
      store: {
        name: db.connection.storeName,
        domain: db.connection.domain,
        currency: db.connection.currency,
        lastSyncAt: db.connection.lastSyncAt,
      },
      count: activeProducts.length,
      products: activeProducts,
    });
  });

  app.get('/api/storefront/products/:handleOrId', (req, res) => {
    const db = readDb();
    const target = req.params.handleOrId;
    const found = db.products.find(
      (p) => p.status === 'active' && (p.id === target || p.handle === target)
    );
    if (!found) {
      res.status(404).json({ error: 'Product not found on connected storefront.' });
      return;
    }
    res.json({
      store: db.connection.storeName,
      currency: db.connection.currency,
      product: {
        ...found,
        pricePaise: inrToPaise(found.price),
        discountPercent: calculateDiscountPercent(found.price, found.compareAtPrice),
        primaryImage: getPrimaryImage(found.images)?.url ?? null,
      },
    });
  });

  app.post('/api/storefront/orders', async (req, res) => {
    const { customerName, customerEmail, phone, address, postalCode, paymentMethod, items } =
      req.body as {
        customerName?: string;
        customerEmail?: string;
        phone?: string;
        address?: string;
        postalCode?: string;
        paymentMethod?: 'COD' | 'UPI' | 'ONLINE';
        items?: Array<{ productId: string; quantity: number }>;
      };

    if (!customerName?.trim() || !phone?.trim() || !address?.trim() || !postalCode?.trim()) {
      res.status(400).json({ error: 'Name, phone, address, and postal code are required.' });
      return;
    }
    if (!Array.isArray(items) || items.length === 0) {
      res.status(400).json({ error: 'Your shopping bag is empty.' });
      return;
    }

    const db = readDb();
    const now = new Date().toISOString();
    let totalAmount = 0;
    const orderItems: OrderRecord['items'] = [];
    const orderNumber = `ORD-KCB-${1041 + db.orders.length}`;

    // Merge duplicate lines just like shop-backend orders service
    const qtyByProduct = new Map<string, number>();
    for (const item of items) {
      const qty = Math.max(1, Math.floor(Number(item.quantity) || 1));
      qtyByProduct.set(item.productId, (qtyByProduct.get(item.productId) || 0) + qty);
    }

    for (const [productId, qty] of qtyByProduct.entries()) {
      const product = db.products.find((p) => p.id === productId && p.status === 'active');
      if (!product) {
        res.status(400).json({ error: 'One or more products in your bag are unavailable.' });
        return;
      }
      if (product.stock < qty) {
        res.status(409).json({ error: `Insufficient stock for ${product.title}.` });
        return;
      }
      product.stock -= qty;
      product.updatedAt = now;
      const unitPricePaise = inrToPaise(product.price);
      totalAmount += product.price * qty;
      orderItems.push({
        productId: product.id,
        title: product.title,
        sku: product.sku,
        price: product.price,
        unitPricePaise,
        quantity: qty,
        lineTotalPaise: unitPricePaise * qty,
      });
      db.inventoryMovements.unshift({
        id: `mov_${crypto.randomUUID().slice(0, 8)}`,
        productId: product.id,
        sku: product.sku,
        productTitle: product.title,
        change: -qty,
        reason: 'sale',
        reference: orderNumber,
        createdAt: now,
      });
    }
    db.inventoryMovements = db.inventoryMovements.slice(0, 200);

    // Upsert customer record
    const normalizedEmail =
      customerEmail?.trim().toLowerCase() ||
      `${customerName.trim().toLowerCase().replace(/[^a-z0-9]+/g, '.')}@customer.kcross.in`;
    let customer = db.customers.find((c) => c.email === normalizedEmail);
    if (!customer) {
      customer = {
        id: `cust_${crypto.randomUUID().slice(0, 8)}`,
        name: customerName.trim(),
        email: normalizedEmail,
        phone: phone.trim(),
        address: address.trim(),
        postalCode: postalCode.trim(),
        sourceWebsite: db.connection.domain,
        createdAt: now,
      };
      db.customers.unshift(customer);
    }

    const totalPaise = inrToPaise(totalAmount);
    const chosenMethod: OrderRecord['paymentMethod'] =
      paymentMethod === 'ONLINE' ? 'ONLINE' : paymentMethod === 'UPI' ? 'UPI' : 'COD';

    const order: OrderRecord = {
      id: `ord_${crypto.randomUUID().slice(0, 8)}`,
      orderNumber,
      customerId: customer.id,
      customerName: customerName.trim(),
      customerEmail: customer.email,
      phone: phone.trim(),
      address: address.trim(),
      postalCode: postalCode.trim(),
      status: chosenMethod === 'ONLINE' ? 'pending_payment' : 'paid',
      paymentMethod: chosenMethod,
      sourceWebsite: db.connection.domain,
      items: orderItems,
      payments:
        chosenMethod === 'COD'
          ? []
          : chosenMethod === 'UPI'
            ? [
                {
                  id: `pay_${crypto.randomUUID().slice(0, 8)}`,
                  provider: 'upi',
                  providerPaymentId: `upi_${crypto.randomUUID().slice(0, 8)}`,
                  amountPaise: totalPaise,
                  status: 'captured',
                  createdAt: now,
                },
              ]
            : [],
      totalAmount,
      totalPaise,
      createdAt: now,
      updatedAt: now,
    };

    db.orders.unshift(order);
    recordWebhookEvent(
      db,
      'order.created',
      `Order ${order.orderNumber} (₹${order.totalAmount}) placed on ${db.connection.storeName}`
    );
    writeDb(db);

    res.status(201).json({ order, db: enrichBootstrap(db) });
  });

  if (process.env.NODE_ENV !== 'production') {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`Shopifying backend listening on http://0.0.0.0:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
