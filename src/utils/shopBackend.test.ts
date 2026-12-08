import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildFirestoreSetupUrl,
  buildStorefrontExtractorScript,
  buildWebsiteSyncWarning,
  canTransitionOrderStatus,
  classifyWebsiteFirestoreError,
  escapeCsvField,
  extractCollectionJson,
  extractPublicFirebaseConfigFromBundle,
  formatFileSize,
  formatOrderStatusLabel,
  generateOrdersCsv,
  generateSqlBackupDump,
  getAllowedOrderTransitions,
  inrToPaise,
  mapWebsiteOrderStatus,
  normalizeWebsiteOrderPayload,
  paiseToINR,
  parseAndValidateJsonText,
  parseItemsSummary,
  parseWebsiteOrdersImport,
  validateBackupPayload,
} from './shopBackend';
import {
  generateOrderInvoicePdf,
  getOrderInvoiceFilename,
} from './invoicePdf';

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

test('CSV order export escapes RFC 4180 fields and formats orders accurately', () => {
  assert.equal(escapeCsvField(null), '');
  assert.equal(escapeCsvField(undefined), '');
  assert.equal(escapeCsvField('ORD-1001'), 'ORD-1001');
  assert.equal(escapeCsvField('12, MG Road'), '"12, MG Road"');
  assert.equal(escapeCsvField('Saffron "Glow" Serum'), '"Saffron ""Glow"" Serum"');
  assert.equal(escapeCsvField('Line 1\nLine 2'), '"Line 1\nLine 2"');

  const emptyCsv = generateOrdersCsv([]);
  const emptyLines = emptyCsv.split('\r\n');
  assert.equal(emptyLines.length, 1);
  assert.ok(emptyLines[0].startsWith('Order Number,Placed At,Customer Name,'));

  const csv = generateOrdersCsv([
    {
      id: 'ord_1',
      orderNumber: 'ORD-KCB-1041',
      customerId: 'cust_1',
      customerName: 'Riya Sharma',
      customerEmail: 'riya@example.in',
      phone: '+919876543210',
      address: '42, MG Road, Indiranagar',
      city: 'Bengaluru',
      state: 'Karnataka',
      postalCode: '560038',
      status: 'pending_payment',
      paymentMethod: 'ONLINE',
      refundRequired: false,
      sourceWebsite: 'https://kcross-india-store.kcross-net.workers.dev',
      items: [
        {
          productId: 'p1',
          title: 'Saffron "Glow" Serum',
          sku: 'KCB-001',
          price: 1200,
          unitPricePaise: 120000,
          quantity: 2,
          lineTotalPaise: 240000,
        },
        {
          productId: 'p2',
          title: 'Rose Mist',
          sku: 'KCB-002',
          price: 599,
          unitPricePaise: 59900,
          quantity: 1,
          lineTotalPaise: 59900,
        },
      ],
      payments: [],
      totalAmount: 2999,
      totalPaise: 299900,
      createdAt: '2026-12-07T10:00:00.000Z',
      updatedAt: '2026-12-07T10:00:00.000Z',
    },
  ]);

  const lines = csv.split('\r\n');
  assert.equal(lines.length, 2);
  assert.ok(lines[1].includes('ORD-KCB-1041'));
  assert.ok(lines[1].includes('"42, MG Road, Indiranagar"'));
  assert.ok(lines[1].includes('"Saffron ""Glow"" Serum × 2; Rose Mist × 1"'));
  assert.ok(lines[1].includes(',3,ONLINE,Pending Payment,No,2999.00,'));
});

test('Firestore error classification, sync warning diagnostics, and website order JSON import work accurately', () => {
  const missingDb = classifyWebsiteFirestoreError(
    new Error('The database (default) does not exist for project protean-glyph-35v9p')
  );
  assert.equal(missingDb.kind, 'missing_database');
  assert.ok(missingDb.userMessage.includes('not provisioned'));

  const permErr = classifyWebsiteFirestoreError(
    new Error('FirebaseError: Missing or insufficient permissions (permission-denied)')
  );
  assert.equal(permErr.kind, 'permission_denied');

  const warn = buildWebsiteSyncWarning({
    domain: 'https://kcross-india-store.kcross-net.workers.dev',
    scope: 'orders',
    importedCount: 0,
    apiEndpointAvailable: false,
    firestoreDatabaseReady: false,
    firestoreProjectId: 'protean-glyph-35v9p',
  });
  assert.ok(warn && warn.includes('protean-glyph-35v9p') && warn.includes('no Cloud Firestore'));

  const mismatchWarn = buildWebsiteSyncWarning({
    domain: 'https://kcross-india-store.kcross-net.workers.dev',
    scope: 'orders',
    importedCount: 0,
    apiEndpointAvailable: false,
    firestoreDatabaseReady: true,
    firestoreProjectId: 'protean-glyph-35v9p',
    firestoreDatabaseId: 'ai-studio-kcrossindiastore-38a9aa78-ebf4-46d3-97b9-77d621ff37a0',
    storefrontBundleMissingDbId: true,
  });
  assert.ok(
    mismatchWarn &&
      mismatchWarn.includes('ai-studio-kcrossindiastore-38a9aa78-ebf4-46d3-97b9-77d621ff37a0') &&
      mismatchWarn.includes('localStorage')
  );

  assert.equal(
    buildWebsiteSyncWarning({
      domain: 'https://kcross-india-store.kcross-net.workers.dev',
      scope: 'orders',
      importedCount: 2,
      apiEndpointAvailable: true,
      firestoreDatabaseReady: true,
    }),
    null
  );

  const singleImport = parseWebsiteOrdersImport(
    JSON.stringify({
      orderNumber: 'KC-9001',
      customerName: 'Aditi Rao',
      email: 'aditi@example.in',
      total: 1499,
      itemsSummary: 'Glow Serum × 1',
    })
  );
  assert.equal(singleImport.valid, true);
  if (singleImport.valid) {
    assert.equal(singleImport.orders.length, 1);
  }

  const batchImport = parseWebsiteOrdersImport(
    JSON.stringify([
      { orderNumber: 'KC-9001', total: 1499 },
      { orderNumber: 'KC-9002', total: 2499 },
    ])
  );
  assert.equal(batchImport.valid, true);
  if (batchImport.valid) {
    assert.equal(batchImport.orders.length, 2);
  }

  assert.equal(parseWebsiteOrdersImport('   ').valid, false);
  assert.equal(parseWebsiteOrdersImport('{invalid').valid, false);

  assert.equal(
    buildFirestoreSetupUrl('protean-glyph-35v9p'),
    'https://console.cloud.google.com/datastore/setup?project=protean-glyph-35v9p'
  );
  const script = buildStorefrontExtractorScript('https://example.com/api/orders/import-website');
  assert.ok(script.includes('bf_orders::'));
  assert.ok(script.includes('https://example.com/api/orders/import-website'));
});

test('Tax Invoice PDF generator formats filenames, COD/prepaid fields, and multi-page layouts cleanly', () => {
  assert.equal(getOrderInvoiceFilename('BF-477144'), 'kcross-order-BF-477144.pdf');
  assert.equal(getOrderInvoiceFilename(' bf 477144 '), 'kcross-order-BF-477144.pdf');

  const codPdfBytes = generateOrderInvoicePdf(
    {
      id: 'ord_bf_477144',
      orderNumber: 'BF-477144',
      customerId: 'cust_yohirib',
      customerName: 'yohirib',
      customerEmail: 'sol30@yourdomain.com',
      phone: '+919876543210',
      address: 'R-305, Cosmos, Magarpatta City, Hadapsar',
      city: 'Pune',
      state: 'MH',
      postalCode: '411013',
      status: 'paid',
      paymentMethod: 'COD',
      refundRequired: false,
      sourceWebsite: 'https://kcross-india-store.kcross-net.workers.dev',
      items: [
        {
          productId: 'prod_1',
          title: 'Alan Truman - Blow Brush & Hot Brush In One Straighten',
          sku: 'WEB-ITEM',
          price: 5605,
          unitPricePaise: 560500,
          quantity: 1,
          lineTotalPaise: 560500,
        },
      ],
      payments: [
        {
          id: 'pay_1',
          provider: 'cod',
          providerPaymentId: 'COD-490953',
          amountPaise: 560500,
          status: 'authorized',
          createdAt: '2026-12-07T10:00:00.000Z',
        },
      ],
      totalAmount: 5605,
      totalPaise: 560500,
      createdAt: '2026-12-07T10:00:00.000Z',
      updatedAt: '2026-12-07T10:00:00.000Z',
    },
    { storeName: 'kcross india store' }
  );

  const codPdfText = new TextDecoder('latin1').decode(codPdfBytes);
  assert.ok(codPdfText.startsWith('%PDF-1.4'));
  assert.ok(codPdfText.endsWith('%%EOF'));
  assert.ok(codPdfText.includes('xref'));
  assert.ok(codPdfText.includes('TAX INVOICE'));
  assert.ok(codPdfText.includes('INV-BF-477144'));
  assert.ok(codPdfText.includes('yohirib'));
  assert.ok(codPdfText.includes('sol30@yourdomain.com'));
  assert.ok(codPdfText.includes('PAY ON DELIVERY \\(COD\\)'));
  assert.ok(codPdfText.includes('PAYABLE ON DELIVERY'));
  assert.ok(codPdfText.includes('Ref: COD-490953'));
  assert.ok(codPdfText.includes('Rs. 5,605'));
  assert.ok(codPdfText.includes('Page 1 of 1'));

  const manyItems = Array.from({ length: 24 }, (_, idx) => ({
    productId: `p_${idx + 1}`,
    title: `Storefront Beauty Product #${idx + 1}`,
    sku: `KCB-${100 + idx}`,
    price: 500,
    unitPricePaise: 50000,
    quantity: 1,
    lineTotalPaise: 50000,
  }));

  const multiPageBytes = generateOrderInvoicePdf({
    id: 'ord_multi',
    orderNumber: 'KC-MULTI-24',
    customerId: 'cust_2',
    customerName: 'Kavya Nair',
    customerEmail: 'kavya@example.in',
    phone: '—',
    address: '42 MG Road',
    city: 'Bengaluru',
    postalCode: '560001',
    status: 'paid',
    paymentMethod: 'UPI',
    refundRequired: false,
    sourceWebsite: 'https://kcross-india-store.kcross-net.workers.dev',
    items: manyItems,
    payments: [],
    totalAmount: 12000,
    totalPaise: 1200000,
    createdAt: '2026-12-07T10:00:00.000Z',
    updatedAt: '2026-12-07T10:00:00.000Z',
  });

  const multiText = new TextDecoder('latin1').decode(multiPageBytes);
  assert.ok(multiText.includes('PAID IN FULL'));
  assert.ok(multiText.includes('INVOICE TOTAL'));
  assert.ok(multiText.includes('Page 1 of 2'));
  assert.ok(multiText.includes('Page 2 of 2'));
});
