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
  StoreBootstrapPayload,
  StoreConnection,
  WebhookEvent,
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
  canTransitionOrderStatus,
  generateSqlBackupDump,
  inrToPaise,
  validateBackupPayload,
} from './src/utils/shopBackend';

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
    const initial: AuthStore = { admins: [], customerHashes: {} };
    fs.writeFileSync(AUTH_DB_FILE, JSON.stringify(initial, null, 2), 'utf-8');
    return initial;
  }
  return JSON.parse(fs.readFileSync(AUTH_DB_FILE, 'utf-8')) as AuthStore;
}

function writeAuthStore(authStore: AuthStore) {
  ensureDirectories();
  const tmpFile = `${AUTH_DB_FILE}.tmp`;
  fs.writeFileSync(tmpFile, JSON.stringify(authStore, null, 2), 'utf-8');
  fs.renameSync(tmpFile, AUTH_DB_FILE);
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

function safeEqualHex(a: string, b: string): boolean {
  const ba = Buffer.from(a || '');
  const bb = Buffer.from(b || '');
  return ba.length === bb.length && crypto.timingSafeEqual(ba, bb);
}

function verifyRazorpayPaymentSignature(
  orderId: string,
  paymentId: string,
  signature: string
): boolean {
  const secret = process.env.RAZORPAY_KEY_SECRET;
  if (!secret) return false;
  const expected = crypto
    .createHmac('sha256', secret)
    .update(`${orderId}|${paymentId}`)
    .digest('hex');
  return safeEqualHex(expected, signature);
}

function verifyRazorpayWebhookSignature(rawBody: Buffer, signature: string | undefined): boolean {
  const secret = process.env.RAZORPAY_WEBHOOK_SECRET;
  if (!secret || !signature) return false;
  const expected = crypto.createHmac('sha256', secret).update(rawBody).digest('hex');
  return safeEqualHex(expected, signature);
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
  const earlier = new Date(Date.now() - 1000 * 60 * 60 * 18).toISOString();
  const yesterday = new Date(Date.now() - 1000 * 60 * 60 * 32).toISOString();

  const products: Product[] = [
    {
      id: 'prod_kumkumadi_01',
      title: 'Kashmiri Saffron Kumkumadi Radiance Elixir',
      handle: 'kashmiri-saffron-kumkumadi-radiance-elixir',
      sku: 'KCB-SER-001',
      category: 'Serums & Elixirs',
      description:
        'Cold-infused Pampore saffron, red sandalwood, and 16 Ayurvedic botanicals in a lightweight facial oil serum designed to restore overnight luminosity.',
      status: 'active',
      price: 1899,
      compareAtPrice: 2299,
      costPerItem: 640,
      gstRate: 18,
      stock: 48,
      reorderLevel: 12,
      updatedAt: now,
      images: [
        {
          id: 'img_kumkumadi_1',
          url: '/src/assets/images/product_kumkumadi_serum_1794656497046.jpg',
          alt: 'Kashmiri Saffron Kumkumadi Radiance Elixir amber dropper bottle',
          isPrimary: true,
          position: 0,
        },
        {
          id: 'img_kumkumadi_2',
          url: '/src/assets/images/hero_kcross_beauty_1794656496755.jpg',
          alt: 'KCross India Beauty Store botanical apothecary flatlay',
          isPrimary: false,
          position: 1,
        },
      ],
    },
    {
      id: 'prod_rosewater_02',
      title: 'Kannauj Damask Rosewater Toning Mist',
      handle: 'kannauj-damask-rosewater-toning-mist',
      sku: 'KCB-MST-002',
      category: 'Tonics & Mists',
      description:
        'Single-origin steam-distilled Rosa damascena hydrosol harvested in Kannauj. Calms reactive skin and preps moisture barriers prior to serums.',
      status: 'active',
      price: 899,
      compareAtPrice: 1099,
      costPerItem: 285,
      gstRate: 18,
      stock: 86,
      reorderLevel: 20,
      updatedAt: now,
      images: [
        {
          id: 'img_rose_1',
          url: '/src/assets/images/product_rosewater_mist_1794656496647.jpg',
          alt: 'Kannauj Damask Rosewater Toning Mist frosted spray bottle',
          isPrimary: true,
          position: 0,
        },
      ],
    },
    {
      id: 'prod_turmeric_03',
      title: 'Kasturi Turmeric & Wild Honey Gel Cleanser',
      handle: 'kasturi-turmeric-wild-honey-gel-cleanser',
      sku: 'KCB-CLN-003',
      category: 'Cleansers',
      description:
        'Non-stripping sulphate-free botanical gel cleanser formulated with non-staining Kasturi Manjal turmeric, raw forest honey, and licorice root.',
      status: 'active',
      price: 1149,
      compareAtPrice: 1399,
      costPerItem: 390,
      gstRate: 18,
      stock: 64,
      reorderLevel: 15,
      updatedAt: now,
      images: [
        {
          id: 'img_cleanser_1',
          url: '/src/assets/images/product_turmeric_cleanser_1794656498183.jpg',
          alt: 'Kasturi Turmeric and Wild Honey Gel Cleanser pump bottle',
          isPrimary: true,
          position: 0,
        },
      ],
    },
    {
      id: 'prod_hibiscus_04',
      title: 'Pressed Hibiscus & Desi Ghee Lip & Cheek Balm',
      handle: 'pressed-hibiscus-desi-ghee-lip-cheek-balm',
      sku: 'KCB-LIP-004',
      category: 'Lip & Cheek',
      description:
        'Buildable crimson botanical tint whipped with washed A2 cow ghee, kokum butter, and cold-pressed hibiscus petal extract.',
      status: 'active',
      price: 699,
      compareAtPrice: 849,
      costPerItem: 210,
      gstRate: 12,
      stock: 112,
      reorderLevel: 25,
      updatedAt: now,
      images: [
        {
          id: 'img_hibiscus_1',
          url: '/src/assets/images/product_hibiscus_lip_tint_1794656498009.jpg',
          alt: 'Pressed Hibiscus and Desi Ghee Lip and Cheek Balm glass jar',
          isPrimary: true,
          position: 0,
        },
      ],
    },
    {
      id: 'prod_bhringraj_05',
      title: 'Bhringraj & Black Sesame Root Hair Oil',
      handle: 'bhringraj-black-sesame-root-hair-oil',
      sku: 'KCB-HAR-005',
      category: 'Hair Care',
      description:
        'Slow-simmered iron-vessel infusion of Bhringraj leaves, wild amla, brahmi, and cold-pressed black sesame oil for scalp vitality.',
      status: 'active',
      price: 1299,
      compareAtPrice: 1549,
      costPerItem: 420,
      gstRate: 12,
      stock: 14,
      reorderLevel: 15,
      updatedAt: now,
      images: [
        {
          id: 'img_bhringraj_1',
          url: '/src/assets/images/product_bhringraj_hair_oil_1794656498111.jpg',
          alt: 'Bhringraj and Black Sesame Root Hair Oil apothecary bottle',
          isPrimary: true,
          position: 0,
        },
      ],
    },
  ];

  const priceLogs: PriceChangeLog[] = [
    {
      id: 'plog_seed_1',
      productId: 'prod_kumkumadi_01',
      productTitle: 'Kashmiri Saffron Kumkumadi Radiance Elixir',
      sku: 'KCB-SER-001',
      oldPrice: 2199,
      newPrice: 1899,
      oldCompareAtPrice: 2299,
      newCompareAtPrice: 2299,
      source: 'inline',
      note: 'Festive seasonal price calibration',
      createdAt: new Date(Date.now() - 1000 * 60 * 60 * 6).toISOString(),
    },
    {
      id: 'plog_seed_2',
      productId: 'prod_hibiscus_04',
      productTitle: 'Pressed Hibiscus & Desi Ghee Lip & Cheek Balm',
      sku: 'KCB-LIP-004',
      oldPrice: 749,
      newPrice: 699,
      oldCompareAtPrice: 849,
      newCompareAtPrice: 849,
      source: 'bulk',
      note: 'End-in-99 psychological price alignment',
      createdAt: new Date(Date.now() - 1000 * 60 * 60 * 2).toISOString(),
    },
  ];

  const customers: CustomerRecord[] = [
    {
      id: 'cust_seed_1',
      name: 'Ananya Verma',
      email: 'ananya.verma@example.in',
      phone: '+919820144510',
      createdAt: yesterday,
    },
    {
      id: 'cust_seed_2',
      name: 'Meera Nair',
      email: 'meera.nair@example.in',
      phone: '+919845098211',
      createdAt: earlier,
    },
  ];

  const orders: OrderRecord[] = [
    {
      id: 'ord_seed_1',
      orderNumber: 'ORD-KCB-1041',
      customerId: 'cust_seed_1',
      customerName: 'Ananya Verma',
      customerEmail: 'ananya.verma@example.in',
      phone: '+919820144510',
      address: '42 Bandra West, Pali Hill',
      city: 'Mumbai',
      state: 'Maharashtra',
      postalCode: '400050',
      status: 'paid',
      paymentMethod: 'RAZORPAY',
      razorpayOrderId: 'order_KCB1041RZP',
      items: [
        {
          productId: 'prod_kumkumadi_01',
          title: 'Kashmiri Saffron Kumkumadi Radiance Elixir',
          sku: 'KCB-SER-001',
          price: 1899,
          unitPricePaise: 189900,
          quantity: 1,
          lineTotalPaise: 189900,
        },
        {
          productId: 'prod_rosewater_02',
          title: 'Kannauj Damask Rosewater Toning Mist',
          sku: 'KCB-MST-002',
          price: 899,
          unitPricePaise: 89900,
          quantity: 1,
          lineTotalPaise: 89900,
        },
      ],
      payments: [
        {
          id: 'pay_seed_1',
          provider: 'razorpay',
          providerPaymentId: 'pay_KCB1041CAP',
          amountPaise: 279800,
          status: 'captured',
          createdAt: yesterday,
        },
      ],
      totalAmount: 2798,
      totalPaise: 279800,
      createdAt: yesterday,
      updatedAt: yesterday,
    },
    {
      id: 'ord_seed_2',
      orderNumber: 'ORD-KCB-1042',
      customerId: 'cust_seed_2',
      customerName: 'Meera Nair',
      customerEmail: 'meera.nair@example.in',
      phone: '+919845098211',
      address: '18 Indiranagar 100 Feet Road',
      city: 'Bengaluru',
      state: 'Karnataka',
      postalCode: '560038',
      status: 'shipped',
      paymentMethod: 'COD',
      razorpayOrderId: null,
      items: [
        {
          productId: 'prod_bhringraj_05',
          title: 'Bhringraj & Black Sesame Root Hair Oil',
          sku: 'KCB-HAR-005',
          price: 1299,
          unitPricePaise: 129900,
          quantity: 2,
          lineTotalPaise: 259800,
        },
      ],
      payments: [],
      totalAmount: 2598,
      totalPaise: 259800,
      createdAt: earlier,
      updatedAt: earlier,
    },
  ];

  const inventoryMovements: InventoryMovement[] = [
    {
      id: 'mov_seed_1',
      productId: 'prod_kumkumadi_01',
      sku: 'KCB-SER-001',
      productTitle: 'Kashmiri Saffron Kumkumadi Radiance Elixir',
      change: 49,
      reason: 'initial',
      reference: null,
      createdAt: yesterday,
    },
    {
      id: 'mov_seed_2',
      productId: 'prod_kumkumadi_01',
      sku: 'KCB-SER-001',
      productTitle: 'Kashmiri Saffron Kumkumadi Radiance Elixir',
      change: -1,
      reason: 'sale',
      reference: 'ORD-KCB-1041',
      createdAt: yesterday,
    },
    {
      id: 'mov_seed_3',
      productId: 'prod_bhringraj_05',
      sku: 'KCB-HAR-005',
      productTitle: 'Bhringraj & Black Sesame Root Hair Oil',
      change: 16,
      reason: 'restock',
      reference: 'BATCH-AYU-11',
      createdAt: earlier,
    },
    {
      id: 'mov_seed_4',
      productId: 'prod_bhringraj_05',
      sku: 'KCB-HAR-005',
      productTitle: 'Bhringraj & Black Sesame Root Hair Oil',
      change: -2,
      reason: 'sale',
      reference: 'ORD-KCB-1042',
      createdAt: earlier,
    },
  ];

  const connection: StoreConnection = {
    storeName: 'KCross India Beauty Store',
    tagline: 'India Beauty Commerce',
    domain: 'https://kcrossindiabeautystore.com',
    backupBackendUrl: '',
    currency: 'INR',
    apiKey: 'kcb_live_84f9e2c1a7b34092d11e',
    webhookUrl: 'https://kcrossindiabeautystore.com/api/webhooks/catalog-sync',
    webhookEnabled: true,
    autoSyncStorefront: true,
    lastSyncAt: now,
    syncStatus: 'connected',
  };

  const webhookLogs: WebhookEvent[] = [
    {
      id: 'wh_seed_1',
      event: 'catalog.price.updated',
      payloadSummary: 'Synced 5 active products & live INR prices to KCross India Beauty Store',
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

function hydrateLegacyDb(raw: StoreBootstrapPayload): StoreBootstrapPayload {
  const seed = createInitialSeed();
  const products = (raw.products || seed.products).map((p) => ({
    ...p,
    reorderLevel: typeof p.reorderLevel === 'number' ? p.reorderLevel : 15,
  }));

  const orders = (raw.orders || []).map((o) => ({
    ...o,
    status: o.status || 'paid',
    customerId: o.customerId ?? null,
    customerEmail: o.customerEmail ?? null,
    razorpayOrderId: o.razorpayOrderId ?? null,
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

  return {
    products,
    priceLogs: Array.isArray(raw.priceLogs) ? raw.priceLogs : seed.priceLogs,
    inventoryMovements: Array.isArray(raw.inventoryMovements)
      ? raw.inventoryMovements
      : seed.inventoryMovements,
    customers: Array.isArray(raw.customers) ? raw.customers : seed.customers,
    orders: orders.length > 0 ? orders : seed.orders,
    connection: {
      ...seed.connection,
      ...raw.connection,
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
    razorpayConfigured: Boolean(
      process.env.RAZORPAY_KEY_ID && process.env.RAZORPAY_KEY_SECRET
    ),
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

function markOrderPaidInDb(
  db: StoreBootstrapPayload,
  razorpayOrderId: string,
  paymentId: string,
  amountPaise: number | null,
  status = 'captured'
): OrderRecord | null {
  const order = db.orders.find(
    (o) => o.razorpayOrderId === razorpayOrderId || o.id === razorpayOrderId
  );
  if (!order) return null;

  const alreadyLogged = order.payments.some(
    (p) => p.providerPaymentId === paymentId
  );
  const amountMismatch = amountPaise !== null && amountPaise !== order.totalPaise;

  if (!alreadyLogged) {
    order.payments.push({
      id: `pay_${crypto.randomUUID().slice(0, 8)}`,
      provider: 'razorpay',
      providerPaymentId: paymentId,
      amountPaise: amountPaise ?? order.totalPaise,
      status: amountMismatch ? 'amount_mismatch' : status,
      createdAt: new Date().toISOString(),
    });
  }

  if (!amountMismatch && order.status === 'pending_payment') {
    order.status = 'paid';
    order.updatedAt = new Date().toISOString();
  }

  return order;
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

  // Razorpay webhooks require raw body BEFORE express.json()
  app.post(
    '/api/webhooks/razorpay',
    express.raw({ type: 'application/json', limit: '512kb' }),
    (req, res) => {
      const signature = req.get('X-Razorpay-Signature');
      const rawBody = Buffer.isBuffer(req.body) ? req.body : Buffer.from('');
      if (!verifyRazorpayWebhookSignature(rawBody, signature)) {
        res.status(400).json({ error: 'Invalid Razorpay signature' });
        return;
      }

      const event = JSON.parse(rawBody.toString('utf8')) as {
        event?: string;
        payload?: {
          payment?: {
            entity?: {
              id: string;
              order_id: string;
              amount: number;
              status: string;
            };
          };
        };
      };

      if (event.event === 'payment.captured' || event.event === 'order.paid') {
        const payment = event.payload?.payment?.entity;
        if (payment) {
          const db = readDb();
          const updated = markOrderPaidInDb(
            db,
            payment.order_id,
            payment.id,
            payment.amount,
            payment.status
          );
          if (updated) {
            recordWebhookEvent(
              db,
              `razorpay.${event.event}`,
              `Verified Razorpay payment ${payment.id} for ${updated.orderNumber}`
            );
            writeDb(db);
          }
        }
      }

      res.json({ received: true });
    }
  );

  app.use(express.json({ limit: '20mb' }));

  app.use('/uploads', express.static(UPLOADS_DIR));
  app.use('/src/assets/images', express.static(GENERATED_IMAGES_DIR));

  // Public CORS ONLY for unauthenticated storefront & catalog routes
  app.use(['/api/storefront', '/api/catalog'], (req, res, next) => {
    res.setHeader('Access-Control-Allow-Origin', '*');
    res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type, X-Storefront-Key');
    if (req.method === 'OPTIONS') {
      res.status(204).end();
      return;
    }
    next();
  });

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
        `Published "${newProduct.title}" (₹${newProduct.price}) to ${db.connection.storeName}`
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
        `Synced "${merged.title}" (₹${merged.price}, ${merged.images.length} images) to ${db.connection.storeName}`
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
        `Bulk updated ${updatedCount} SKU prices for ${db.connection.storeName}`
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
        `${product.sku} stock ${delta > 0 ? `+${delta}` : delta} (${reason.trim()}) → ${product.stock} left`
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
    const db = readDb();
    const status = typeof req.query.status === 'string' ? req.query.status : '';
    const orders = status
      ? db.orders.filter((o) => o.status === status)
      : db.orders;
    res.json({ orders });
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
        provider: order.paymentMethod === 'RAZORPAY' ? 'razorpay' : order.paymentMethod.toLowerCase(),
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

  // --- Connected Backup Export & Restore ---
  app.get('/api/backup/export', (req, res) => {
    const db = readDb();
    const format = req.query.format === 'sql' ? 'sql' : 'json';
    const stamp = new Date().toISOString().slice(0, 10);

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
    writeDb(db);
    res.json({ connection: db.connection, db: enrichBootstrap(db) });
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
        paymentMethod?: 'COD' | 'UPI' | 'RAZORPAY';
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
        createdAt: now,
      };
      db.customers.unshift(customer);
    }

    const totalPaise = inrToPaise(totalAmount);
    let razorpayOrderId: string | null = null;
    if (
      paymentMethod === 'RAZORPAY' &&
      process.env.RAZORPAY_KEY_ID &&
      process.env.RAZORPAY_KEY_SECRET
    ) {
      try {
        const auth = Buffer.from(
          `${process.env.RAZORPAY_KEY_ID}:${process.env.RAZORPAY_KEY_SECRET}`
        ).toString('base64');
        const rzpRes = await fetch('https://api.razorpay.com/v1/orders', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Basic ${auth}`,
          },
          body: JSON.stringify({ amount: totalPaise, currency: 'INR', receipt: orderNumber }),
        });
        if (rzpRes.ok) {
          const rzpJson = (await rzpRes.json()) as { id: string };
          razorpayOrderId = rzpJson.id;
        }
      } catch {
        // Non-fatal fallback for preview if Razorpay unreachable
      }
    }

    const chosenMethod: OrderRecord['paymentMethod'] =
      paymentMethod === 'RAZORPAY' ? 'RAZORPAY' : paymentMethod === 'UPI' ? 'UPI' : 'COD';

    const order: OrderRecord = {
      id: `ord_${crypto.randomUUID().slice(0, 8)}`,
      orderNumber,
      customerId: customer.id,
      customerName: customerName.trim(),
      customerEmail: customer.email,
      phone: phone.trim(),
      address: address.trim(),
      postalCode: postalCode.trim(),
      status: chosenMethod === 'RAZORPAY' ? 'pending_payment' : 'paid',
      paymentMethod: chosenMethod,
      razorpayOrderId,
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

  app.post('/api/storefront/verify-payment', (req, res) => {
    const { razorpay_order_id, razorpay_payment_id, razorpay_signature } = req.body as {
      razorpay_order_id?: string;
      razorpay_payment_id?: string;
      razorpay_signature?: string;
    };
    if (!razorpay_order_id || !razorpay_payment_id || !razorpay_signature) {
      res.status(400).json({ error: 'Razorpay order, payment ID, and signature are required.' });
      return;
    }
    if (!verifyRazorpayPaymentSignature(razorpay_order_id, razorpay_payment_id, razorpay_signature)) {
      res.status(400).json({ error: 'Invalid payment signature.' });
      return;
    }
    const db = readDb();
    const order = markOrderPaidInDb(db, razorpay_order_id, razorpay_payment_id, null, 'captured');
    if (!order) {
      res.status(404).json({ error: 'Order not found.' });
      return;
    }
    writeDb(db);
    res.json({ orderNumber: order.orderNumber, status: order.status, db: enrichBootstrap(db) });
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
