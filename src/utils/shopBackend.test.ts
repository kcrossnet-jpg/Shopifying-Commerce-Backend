import test from 'node:test';
import assert from 'node:assert/strict';
import {
  canTransitionOrderStatus,
  formatOrderStatusLabel,
  generateSqlBackupDump,
  getAllowedOrderTransitions,
  inrToPaise,
  paiseToINR,
  validateBackupPayload,
} from './shopBackend';

test('paise and INR conversions remain exact for Indian currency', () => {
  assert.equal(inrToPaise(1899), 189900);
  assert.equal(inrToPaise(349.5), 34950);
  assert.equal(paiseToINR(189900), 1899);
  assert.equal(paiseToINR(-100), 0);
});

test('order status transitions follow shop-backend lifecycle rules', () => {
  assert.equal(canTransitionOrderStatus('pending_payment', 'paid'), true);
  assert.equal(canTransitionOrderStatus('pending_payment', 'cancelled'), true);
  assert.equal(canTransitionOrderStatus('pending_payment', 'delivered'), false);
  assert.equal(canTransitionOrderStatus('paid', 'shipped'), true);
  assert.equal(canTransitionOrderStatus('paid', 'cancelled'), true);
  assert.equal(canTransitionOrderStatus('shipped', 'delivered'), true);
  assert.equal(canTransitionOrderStatus('shipped', 'cancelled'), false);
  assert.deepEqual(getAllowedOrderTransitions('delivered'), []);
  assert.deepEqual(getAllowedOrderTransitions('cancelled'), []);
  assert.equal(formatOrderStatusLabel('pending_payment'), 'Pending Payment');
});

test('validateBackupPayload rejects malformed JSON and normalizes valid backup', () => {
  const bad = validateBackupPayload({ hello: 'world' });
  assert.equal(bad.valid, false);

  const good = validateBackupPayload({
    products: [],
    connection: {
      storeName: 'KCross India Beauty Store',
      domain: 'https://kcrossindiabeautystore.com',
      currency: 'INR',
      apiKey: 'kcb_test',
      webhookUrl: '',
      webhookEnabled: false,
      autoSyncStorefront: true,
      lastSyncAt: new Date().toISOString(),
      syncStatus: 'connected',
    },
  });
  assert.equal(good.valid, true);
  if (good.valid) {
    assert.deepEqual(good.data.inventoryMovements, []);
    assert.deepEqual(good.data.customers, []);
  }
});

test('generateSqlBackupDump emits valid idempotent PostgreSQL statements', () => {
  const sql = generateSqlBackupDump({
    products: [
      {
        id: 'p1',
        title: "Saffron's Glow Serum",
        handle: 'saffrons-glow-serum',
        sku: 'KCB-001',
        category: 'Serums',
        description: 'Pure saffron',
        status: 'active',
        price: 1899,
        compareAtPrice: 2299,
        costPerItem: 640,
        gstRate: 18,
        stock: 25,
        reorderLevel: 5,
        images: [],
        updatedAt: new Date().toISOString(),
      },
    ],
    priceLogs: [],
    inventoryMovements: [],
    customers: [
      {
        id: 'c1',
        name: 'Ananya Verma',
        email: 'ananya@example.com',
        phone: '+919876543210',
        createdAt: new Date().toISOString(),
      },
    ],
    orders: [],
    connection: {
      storeName: 'KCross India Beauty Store',
      domain: 'https://kcrossindiabeautystore.com',
      currency: 'INR',
      apiKey: 'kcb_test',
      webhookUrl: '',
      webhookEnabled: false,
      autoSyncStorefront: true,
      lastSyncAt: new Date().toISOString(),
      syncStatus: 'connected',
    },
    webhookLogs: [],
  });

  assert.ok(sql.includes('INSERT INTO categories'));
  assert.ok(sql.includes('INSERT INTO products'));
  assert.ok(sql.includes('189900'));
  assert.ok(sql.includes("Saffron''s Glow Serum"));
  assert.ok(sql.includes('INSERT INTO inventory'));
  assert.ok(sql.includes('INSERT INTO customers'));
});
