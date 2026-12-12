import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

const blueprint = JSON.parse(
  fs.readFileSync(path.resolve(process.cwd(), 'firebase-blueprint.json'), 'utf-8')
) as {
  entities: Record<
    string,
    {
      properties: Record<
        string,
        {
          type: string;
          maxLength?: number;
          minLength?: number;
          pattern?: string;
          enum?: string[];
        }
      >;
      required?: string[];
    }
  >;
  firestore: Record<string, { schema: { $ref: string } }>;
};

const rulesSource = fs.readFileSync(
  path.resolve(process.cwd(), 'firestore.rules'),
  'utf-8'
);

interface MockAuth {
  uid: string;
  email: string;
  emailVerified: boolean;
  isAdminDoc?: boolean;
}

const VALID_ID_REGEX = new RegExp(
  blueprint.entities.Product.properties.ownerId.pattern!
);
const EMAIL_REGEX = new RegExp(
  blueprint.entities.Order.properties.customerEmail.pattern!
);
const HANDLE_REGEX = new RegExp(
  blueprint.entities.Product.properties.handle.pattern!
);
const SKU_REGEX = new RegExp(blueprint.entities.Product.properties.sku.pattern!);

function isAdminUser(auth: MockAuth | null): boolean {
  if (!auth || !auth.emailVerified) return false;
  return (
    Boolean(auth.isAdminDoc) ||
    auth.email === 'kcross.net@gmail.com' ||
    auth.email === 'Kcross.net@gmail.com'
  );
}

function evaluateProductCreate(
  auth: MockAuth | null,
  docId: string,
  data: Record<string, unknown>,
  serverTimeToken = '__REQUEST_TIME__'
): 'ALLOW' | 'PERMISSION_DENIED' {
  if (!auth || !auth.emailVerified) return 'PERMISSION_DENIED';
  if (!VALID_ID_REGEX.test(docId) || docId.length > 128) return 'PERMISSION_DENIED';
  const reqKeys = blueprint.entities.Product.required || [];
  const allowedKeys = Object.keys(blueprint.entities.Product.properties);
  const keys = Object.keys(data);
  if (!reqKeys.every((k) => keys.includes(k))) return 'PERMISSION_DENIED';
  if (!keys.every((k) => allowedKeys.includes(k))) return 'PERMISSION_DENIED';
  if (
    typeof data.ownerId !== 'string' ||
    !VALID_ID_REGEX.test(data.ownerId) ||
    data.ownerId.length > 128
  ) {
    return 'PERMISSION_DENIED';
  }
  if (!isAdminUser(auth) && data.ownerId !== auth.uid) return 'PERMISSION_DENIED';
  if (
    typeof data.title !== 'string' ||
    data.title.length < 1 ||
    data.title.length > (blueprint.entities.Product.properties.title.maxLength || 180)
  ) {
    return 'PERMISSION_DENIED';
  }
  if (typeof data.handle !== 'string' || !HANDLE_REGEX.test(data.handle)) {
    return 'PERMISSION_DENIED';
  }
  if (typeof data.sku !== 'string' || !SKU_REGEX.test(data.sku)) {
    return 'PERMISSION_DENIED';
  }
  if (data.createdAt !== serverTimeToken || data.updatedAt !== serverTimeToken) {
    return 'PERMISSION_DENIED';
  }
  return 'ALLOW';
}

function evaluateOrderReadOrList(
  auth: MockAuth | null,
  order: { ownerId: string }
): 'ALLOW' | 'PERMISSION_DENIED' {
  if (!auth || !auth.emailVerified) return 'PERMISSION_DENIED';
  if (isAdminUser(auth) || order.ownerId === auth.uid) return 'ALLOW';
  return 'PERMISSION_DENIED';
}

function evaluateOrderUpdate(
  auth: MockAuth | null,
  existingOrder: { ownerId: string; status: string; createdAt: string },
  incomingOrder: Record<string, unknown>,
  serverTimeToken = '__REQUEST_TIME__'
): 'ALLOW' | 'PERMISSION_DENIED' {
  if (!auth || !auth.emailVerified) return 'PERMISSION_DENIED';
  if (incomingOrder.ownerId !== existingOrder.ownerId) return 'PERMISSION_DENIED';
  if (incomingOrder.createdAt !== existingOrder.createdAt) return 'PERMISSION_DENIED';
  if (incomingOrder.updatedAt !== serverTimeToken) return 'PERMISSION_DENIED';
  const validStatuses = blueprint.entities.Order.properties.status.enum || [];
  if (
    typeof incomingOrder.status !== 'string' ||
    !validStatuses.includes(incomingOrder.status)
  ) {
    return 'PERMISSION_DENIED';
  }
  if (isAdminUser(auth)) return 'ALLOW';
  if (existingOrder.ownerId !== auth.uid) return 'PERMISSION_DENIED';
  if (existingOrder.status === 'delivered' || existingOrder.status === 'cancelled') {
    return 'PERMISSION_DENIED';
  }
  if (
    typeof incomingOrder.customerEmail !== 'string' ||
    !EMAIL_REGEX.test(incomingOrder.customerEmail)
  ) {
    return 'PERMISSION_DENIED';
  }
  return 'ALLOW';
}

test('firestore.rules includes default-deny and match blocks for every blueprint collection', () => {
  assert.match(rulesSource, /rules_version\s*=\s*'2';/);
  assert.match(rulesSource, /match \/\{document=\*\*\}\s*\{\s*allow read, write: if false;/);

  for (const collectionPath of Object.keys(blueprint.firestore)) {
    const cleanPattern = collectionPath.replace(/^\//, '');
    assert.ok(
      rulesSource.includes(cleanPattern.split('/').pop()!),
      `Missing match block for ${collectionPath}`
    );
  }
  assert.match(rulesSource, /request\.auth\.token\.email_verified == true/);
  assert.match(rulesSource, /isValidId\(/);
  assert.match(rulesSource, /existsAfter\(/);
});

test('Dirty Dozen Payloads 1-6 return PERMISSION_DENIED', () => {
  // 1. Unauthenticated order read/write
  assert.equal(evaluateOrderReadOrList(null, { ownerId: 'user_a' }), 'PERMISSION_DENIED');

  // 2. Email spoofing (admin email with email_verified: false)
  assert.equal(
    evaluateOrderReadOrList(
      { uid: 'spoof_1', email: 'kcross.net@gmail.com', emailVerified: false },
      { ownerId: 'user_a' }
    ),
    'PERMISSION_DENIED'
  );

  // 3. Self-assigned admin role blocked in rules
  assert.match(rulesSource, /incoming\(\)\.role == 'customer'/);
  assert.match(rulesSource, /match \/admins\/\{adminId\}[\s\S]*allow create: if isAdmin\(\)/);

  // 4. Shadow field injection ("Ghost Field": isVerified: true)
  assert.equal(
    evaluateProductCreate(
      { uid: 'user_a', email: 'a@example.com', emailVerified: true },
      'prod_1',
      {
        ownerId: 'user_a',
        title: 'Kumkumadi Serum',
        handle: 'kumkumadi-serum',
        sku: 'KCB-SER-01',
        category: 'Skincare',
        status: 'active',
        price: 1299,
        gstRate: 18,
        stock: 10,
        reorderLevel: 5,
        createdAt: '__REQUEST_TIME__',
        updatedAt: '__REQUEST_TIME__',
        isVerified: true,
      }
    ),
    'PERMISSION_DENIED'
  );

  // 5 & 6. Cross-tenant order PII read & customer scraping
  assert.equal(
    evaluateOrderReadOrList(
      { uid: 'user_b', email: 'b@example.com', emailVerified: true },
      { ownerId: 'user_a' }
    ),
    'PERMISSION_DENIED'
  );
  assert.doesNotMatch(rulesSource, /allow\s+(read|list)\s*:\s*if\s+isSignedIn\(\)\s*;/);
});

test('Dirty Dozen Payloads 7-12 return PERMISSION_DENIED', () => {
  const ownerAuth: MockAuth = {
    uid: 'user_a',
    email: 'a@example.com',
    emailVerified: true,
  };

  // 7. ID poisoning attack
  assert.equal(
    evaluateProductCreate(ownerAuth, '../etc/passwd', {
      ownerId: 'user_a',
      title: 'Serum',
      handle: 'serum',
      sku: 'KCB-01',
      category: 'Skincare',
      status: 'active',
      price: 500,
      gstRate: 18,
      stock: 5,
      reorderLevel: 2,
      createdAt: '__REQUEST_TIME__',
      updatedAt: '__REQUEST_TIME__',
    }),
    'PERMISSION_DENIED'
  );

  // 8. Value poisoning on update (invalid status type)
  assert.equal(
    evaluateOrderUpdate(
      ownerAuth,
      { ownerId: 'user_a', status: 'paid', createdAt: 't0' },
      {
        ownerId: 'user_a',
        status: 12345,
        customerEmail: 'a@example.com',
        createdAt: 't0',
        updatedAt: '__REQUEST_TIME__',
      }
    ),
    'PERMISSION_DENIED'
  );

  // 9. Terminal state bypass (delivered -> pending_payment by non-admin)
  assert.equal(
    evaluateOrderUpdate(
      ownerAuth,
      { ownerId: 'user_a', status: 'delivered', createdAt: 't0' },
      {
        ownerId: 'user_a',
        status: 'pending_payment',
        customerEmail: 'a@example.com',
        createdAt: 't0',
        updatedAt: '__REQUEST_TIME__',
      }
    ),
    'PERMISSION_DENIED'
  );

  // 10. Immortal field tampering (changing createdAt / ownerId)
  assert.equal(
    evaluateOrderUpdate(
      ownerAuth,
      { ownerId: 'user_a', status: 'paid', createdAt: 't0' },
      {
        ownerId: 'user_b',
        status: 'shipped',
        customerEmail: 'a@example.com',
        createdAt: 't0',
        updatedAt: '__REQUEST_TIME__',
      }
    ),
    'PERMISSION_DENIED'
  );

  // 11. Temporal integrity forgery (client backdated timestamp)
  assert.equal(
    evaluateProductCreate(ownerAuth, 'prod_2', {
      ownerId: 'user_a',
      title: 'Serum',
      handle: 'serum',
      sku: 'KCB-01',
      category: 'Skincare',
      status: 'active',
      price: 500,
      gstRate: 18,
      stock: 5,
      reorderLevel: 2,
      createdAt: '2020-01-01T00:00:00.000Z',
      updatedAt: '__REQUEST_TIME__',
    }),
    'PERMISSION_DENIED'
  );

  // 12. Orphaned inventory movement rule check
  assert.match(
    rulesSource,
    /match \/inventoryMovements\/\{movementId\}[\s\S]*exists\(\/databases\/\$\(database\)\/documents\/products\/\$\(incoming\(\)\.productId\)\)/
  );
});

test('Verified owner and bootstrapped admin operations are permitted cleanly', () => {
  const adminAuth: MockAuth = {
    uid: 'adm_kcross',
    email: 'Kcross.net@gmail.com',
    emailVerified: true,
  };
  assert.equal(evaluateOrderReadOrList(adminAuth, { ownerId: 'another_user' }), 'ALLOW');
  assert.equal(
    evaluateOrderUpdate(
      adminAuth,
      { ownerId: 'another_user', status: 'delivered', createdAt: 't0' },
      {
        ownerId: 'another_user',
        status: 'shipped',
        customerEmail: 'cust@example.com',
        createdAt: 't0',
        updatedAt: '__REQUEST_TIME__',
      }
    ),
    'ALLOW'
  );
});
