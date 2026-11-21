import 'dotenv/config';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import express from 'express';
import { createServer as createViteServer } from 'vite';
import type {
  OrderRecord,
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

const PORT = Number(process.env.PORT) || 3000;
const DATA_DIR = path.resolve(process.cwd(), 'data');
const DB_FILE = path.join(DATA_DIR, 'store-db.json');
const UPLOADS_DIR = path.resolve(process.cwd(), 'uploads');
const GENERATED_IMAGES_DIR = path.resolve(process.cwd(), 'src/assets/images');

function ensureDirectories() {
  if (!fs.existsSync(DATA_DIR)) {
    fs.mkdirSync(DATA_DIR, { recursive: true });
  }
  if (!fs.existsSync(UPLOADS_DIR)) {
    fs.mkdirSync(UPLOADS_DIR, { recursive: true });
  }
}

function createInitialSeed(): StoreBootstrapPayload {
  const now = new Date().toISOString();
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
      stock: 39,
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

  const connection: StoreConnection = {
    storeName: 'KCross India Beauty Store',
    tagline: 'India Beauty Commerce',
    domain: 'https://kcrossindiabeautystore.com',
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
    connection,
    webhookLogs,
    orders: [],
  };
}

function readDb(): StoreBootstrapPayload {
  ensureDirectories();
  if (!fs.existsSync(DB_FILE)) {
    const seed = createInitialSeed();
    fs.writeFileSync(DB_FILE, JSON.stringify(seed, null, 2), 'utf-8');
    return seed;
  }
  const raw = fs.readFileSync(DB_FILE, 'utf-8');
  const parsed = JSON.parse(raw) as StoreBootstrapPayload;
  if (parsed.connection && !parsed.connection.tagline) {
    parsed.connection.tagline = 'India Beauty Commerce';
  }
  return parsed;
}

function writeDb(data: StoreBootstrapPayload) {
  ensureDirectories();
  const tmpFile = `${DB_FILE}.tmp`;
  fs.writeFileSync(tmpFile, JSON.stringify(data, null, 2), 'utf-8');
  fs.renameSync(tmpFile, DB_FILE);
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

async function startServer() {
  ensureDirectories();
  readDb();

  const app = express();
  app.use(express.json({ limit: '20mb' }));

  app.use('/uploads', express.static(UPLOADS_DIR));
  app.use('/src/assets/images', express.static(GENERATED_IMAGES_DIR));

  // Enable CORS on public Storefront API routes so external websites can connect directly
  app.use('/api/storefront', (_req, res, next) => {
    res.setHeader('Access-Control-Allow-Origin', '*');
    res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type, X-Storefront-Key');
    if (_req.method === 'OPTIONS') {
      res.status(204).end();
      return;
    }
    next();
  });

  app.get('/api/health', (_req, res) => {
    res.json({ ok: true, service: 'kcross-india-beauty-backend' });
  });

  app.get('/api/bootstrap', (_req, res) => {
    const db = readDb();
    res.json(db);
  });

  // Upload binary image (base64 data URL) to disk and return public /uploads/ URL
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
      const outPath = path.join(UPLOADS_DIR, outName);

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

  app.post('/api/products', (req, res) => {
    const payload = req.body as Partial<Product>;
    const errors = validateProductInput(payload);
    if (errors.length > 0) {
      res.status(400).json({ error: errors[0], errors });
      return;
    }

    const db = readDb();
    const now = new Date().toISOString();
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
      stock: Number(payload.stock ?? 0),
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

    if (db.connection.autoSyncStorefront) {
      recordWebhookEvent(
        db,
        'product.created',
        `Published "${newProduct.title}" (₹${newProduct.price}) to ${db.connection.storeName}`
      );
    }

    writeDb(db);
    res.status(201).json({ product: newProduct, db });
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
      stock: incoming.stock !== undefined ? Number(incoming.stock) : existing.stock,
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
    res.json({ product: merged, db });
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
    res.json({ deletedId: req.params.id, db });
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
    res.json({ updatedCount, db });
  });

  app.patch('/api/connection', (req, res) => {
    const db = readDb();
    const body = req.body as Partial<StoreConnection>;
    db.connection = {
      ...db.connection,
      storeName: body.storeName !== undefined ? body.storeName.trim() || db.connection.storeName : db.connection.storeName,
      tagline: body.tagline !== undefined ? body.tagline.trim() || 'India Beauty Commerce' : db.connection.tagline,
      domain: body.domain !== undefined ? body.domain.trim() : db.connection.domain,
      webhookUrl: body.webhookUrl !== undefined ? body.webhookUrl.trim() : db.connection.webhookUrl,
      webhookEnabled:
        body.webhookEnabled !== undefined ? Boolean(body.webhookEnabled) : db.connection.webhookEnabled,
      autoSyncStorefront:
        body.autoSyncStorefront !== undefined
          ? Boolean(body.autoSyncStorefront)
          : db.connection.autoSyncStorefront,
      syncStatus: body.syncStatus !== undefined ? body.syncStatus : db.connection.syncStatus,
      lastSyncAt: new Date().toISOString(),
    };
    writeDb(db);
    res.json({ connection: db.connection, db });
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
    res.json({ connection: db.connection, db });
  });

  app.post('/api/connection/test-webhook', async (_req, res) => {
    const db = readDb();
    const targetUrl = db.connection.webhookUrl;
    let statusCode = 200;
    let status: WebhookEvent['status'] = 'delivered';
    let summary = `Test sync ping sent to ${db.connection.storeName} (${db.products.filter((p) => p.status === 'active').length} active products)`;

    if (targetUrl && /^https?:\/\//i.test(targetUrl) && !targetUrl.includes('kcrossindiabeautystore.com')) {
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

    const event = recordWebhookEvent(db, 'storefront.sync.ping', summary, statusCode, status);
    writeDb(db);
    res.json({ event, db });
  });

  // Public Storefront API for connecting KCross India Beauty Store website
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
        discountPercent: calculateDiscountPercent(found.price, found.compareAtPrice),
        primaryImage: getPrimaryImage(found.images)?.url ?? null,
      },
    });
  });

  app.post('/api/storefront/orders', (req, res) => {
    const { customerName, phone, address, postalCode, paymentMethod, items } = req.body as {
      customerName?: string;
      phone?: string;
      address?: string;
      postalCode?: string;
      paymentMethod?: 'COD' | 'UPI';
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
    let totalAmount = 0;
    const orderItems: OrderRecord['items'] = [];

    for (const item of items) {
      const product = db.products.find((p) => p.id === item.productId && p.status === 'active');
      if (!product) {
        res.status(400).json({ error: 'One or more products in your bag are unavailable.' });
        return;
      }
      const qty = Math.max(1, Math.floor(Number(item.quantity) || 1));
      if (product.stock < qty) {
        res.status(400).json({ error: `Insufficient stock for ${product.title}.` });
        return;
      }
      product.stock -= qty;
      totalAmount += product.price * qty;
      orderItems.push({
        productId: product.id,
        title: product.title,
        sku: product.sku,
        price: product.price,
        quantity: qty,
      });
    }

    const order: OrderRecord = {
      id: `ord_${crypto.randomUUID().slice(0, 8)}`,
      orderNumber: `KCB-${1040 + db.orders.length + 1}`,
      customerName: customerName.trim(),
      phone: phone.trim(),
      address: address.trim(),
      postalCode: postalCode.trim(),
      paymentMethod: paymentMethod === 'UPI' ? 'UPI' : 'COD',
      items: orderItems,
      totalAmount,
      createdAt: new Date().toISOString(),
    };

    db.orders.unshift(order);
    recordWebhookEvent(
      db,
      'order.created',
      `Order ${order.orderNumber} (₹${order.totalAmount}) placed on ${db.connection.storeName}`
    );
    writeDb(db);

    res.status(201).json({ order, db });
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
    console.log(`KCross India Beauty Store backend listening on http://0.0.0.0:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
