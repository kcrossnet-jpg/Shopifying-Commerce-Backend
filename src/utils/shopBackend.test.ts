import test from 'node:test';
import assert from 'node:assert/strict';
import {
  canTransitionOrderStatus,
  extractCollectionJson,
  extractPublicFirebaseConfigFromBundle,
  formatFileSize,
  formatOrderStatusLabel,
  generateSqlBackupDump,
  getAllowedOrderTransitions,
  inrToPaise,
  mapWebsiteOrderStatus,
  normalizeWebsiteOrderPayload,
  paiseToINR,
  parseAndValidateJsonText,
  parseItemsSummary,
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

test('website order helpers normalize kcross-india-store notify, itemSnapshots, and Firebase web config', () => {
  assert.equal(mapWebsiteOrderStatus('Confirmed', 'UPI'), 'paid');
  assert.equal(mapWebsiteOrderStatus('Packed', 'UPI'), 'paid');
  assert.equal(mapWebsiteOrderStatus('In Transit', 'COD'), 'shipped');
  assert.equal(mapWebsiteOrderStatus('Pending', 'ONLINE'), 'pending_payment');
  assert.equal(mapWebsiteOrderStatus('Shipped', 'COD'), 'shipped');

  const summaryItems = parseItemsSummary('Olaplex No. 4 × 1, Cool Water EDT x 2', 3000);
  assert.equal(summaryItems.length, 2);
  assert.equal(summaryItems[0].title, 'Olaplex No. 4');
  assert.equal(summaryItems[1].quantity, 2);

  const notifyRes = normalizeWebsiteOrderPayload(
    {
      orderNumber: 'KC-2026-9001',
      status: 'Confirmed',
      recipientEmail: 'Riya.Sharma@example.in',
      customerName: 'Riya Sharma',
      total: 2499,
      paymentMethod: 'UPI',
      itemsSummary: 'Olaplex No. 4 × 1',
    },
    'https://kcross-india-store.kcross-net.workers.dev'
  );
  assert.equal(notifyRes.valid, true);
  if (notifyRes.valid) {
    assert.equal(notifyRes.data.orderNumber, 'KC-2026-9001');
    assert.equal(notifyRes.data.customerEmail, 'riya.sharma@example.in');
    assert.equal(notifyRes.data.status, 'paid');
    assert.equal(notifyRes.data.paymentMethod, 'UPI');
    assert.equal(notifyRes.data.items[0].price, 2499);
    assert.equal(
      notifyRes.data.sourceWebsite,
      'https://kcross-india-store.kcross-net.workers.dev'
    );
  }

  const firestoreOrderRes = normalizeWebsiteOrderPayload(
    {
      orderNumber: 'KC-2026-7721',
      status: 'In Transit',
      paymentMethod: 'Card',
      customerName: 'Kavya Nair',
      email: 'kavya.nair@example.in',
      address: '42 MG Road',
      city: 'Bengaluru',
      pinCode: '560001',
      total: 3200,
      itemSnapshots: [
        {
          productId: 'olaplex-4',
          name: 'Olaplex No. 4 Bond Maintenance',
          variantLabel: '250ml',
          quantity: 1,
          price: 3200,
        },
      ],
    },
    'https://kcross-india-store.kcross-net.workers.dev'
  );
  assert.equal(firestoreOrderRes.valid, true);
  if (firestoreOrderRes.valid) {
    assert.equal(firestoreOrderRes.data.status, 'shipped');
    assert.equal(firestoreOrderRes.data.paymentMethod, 'ONLINE');
    assert.equal(firestoreOrderRes.data.postalCode, '560001');
    assert.equal(firestoreOrderRes.data.items[0].title, 'Olaplex No. 4 Bond Maintenance (250ml)');
  }

  const extracted = extractPublicFirebaseConfigFromBundle(
    '{apiKey:`AIzaTestPublicKey`,authDomain:`demo.firebaseapp.com`,projectId:`demo-proj`,storageBucket:`demo.firebasestorage.app`,messagingSenderId:`12345`,appId:`1:12345:web:abc`,firestoreDatabaseId:``}'
  );
  assert.equal(extracted?.projectId, 'demo-proj');
  assert.equal(extracted?.apiKey, 'AIzaTestPublicKey');

  const invalidRes = normalizeWebsiteOrderPayload({}, 'https://example.com');
  assert.equal(invalidRes.valid, false);
});

test('JSON file database helpers validate, format bytes, and slice collections cleanly', () => {
  assert.equal(formatFileSize(0), '0 B');
  assert.equal(formatFileSize(512), '512 B');
  assert.equal(formatFileSize(2048), '2.0 KB');

  const emptyErr = parseAndValidateJsonText('   ');
  assert.equal(emptyErr.valid, false);

  const syntaxErr = parseAndValidateJsonText('{bad json');
  assert.equal(syntaxErr.valid, false);

  const validJson = JSON.stringify({
    products: [],
    orders: [],
    customers: [],
    connection: {
      storeName: 'kcross india store',
      domain: 'https://kcross-india-store.kcross-net.workers.dev',
      currency: 'INR',
      apiKey: 'kcb_test',
      webhookUrl: '',
      webhookEnabled: true,
      autoSyncStorefront: true,
      lastSyncAt: '2026-12-07T00:00:00.000Z',
      syncStatus: 'connected',
    },
  });

  const parsed = parseAndValidateJsonText(validJson);
  assert.equal(parsed.valid, true);
  if (parsed.valid) {
    assert.equal(extractCollectionJson(parsed.data, 'orders'), '[]');
    assert.ok(extractCollectionJson(parsed.data, 'connection').includes('kcross india store'));
  }
});
