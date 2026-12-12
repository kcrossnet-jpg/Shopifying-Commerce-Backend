import { getApp, getApps, initializeApp } from 'firebase/app';
import {
  getAuth,
  GoogleAuthProvider,
  onAuthStateChanged,
  signInWithPopup,
  signOut,
  type User,
} from 'firebase/auth';
import {
  collection,
  doc,
  getDocFromServer,
  getDocs,
  getFirestore,
  limit,
  query,
  serverTimestamp,
  where,
  writeBatch,
  type Firestore,
} from 'firebase/firestore';
import {
  ascending,
  average,
  countAll,
  descending,
  equal,
  execute as executeFirestorePipelineQuery,
  exists as pipelineExists,
  field as pipelineField,
  greaterThan,
  greaterThanOrEqual,
  lessThan,
  lessThanOrEqual,
  like as pipelineLike,
  maximum,
  minimum,
  notEqual,
  sum,
  toUpper as pipelineToUpper,
  type AggregateFunction,
  type AliasedAggregate,
  type BooleanExpression,
  type Ordering,
  type Pipeline,
  type PipelineSource,
  type Selectable,
} from 'firebase/firestore/pipelines';
import firebaseConfig from '../firebase-applet-config.json';
import blueprint from '../firebase-blueprint.json';
import type {
  CustomerRecord,
  OrderRecord,
  Product,
  StoreBootstrapPayload,
} from './types/store';
import type {
  DeclarativePipelineRequest,
  DeclarativePipelineResponse,
} from './utils/pipeline';

export enum OperationType {
  CREATE = 'create',
  UPDATE = 'update',
  DELETE = 'delete',
  LIST = 'list',
  GET = 'get',
  WRITE = 'write',
}

export interface FirestoreErrorInfo {
  error: string;
  operationType: OperationType;
  path: string | null;
  authInfo: {
    userId?: string | null;
    email?: string | null;
    emailVerified?: boolean | null;
    isAnonymous?: boolean | null;
    tenantId?: string | null;
    providerInfo?: Array<{
      providerId?: string | null;
      email?: string | null;
    }>;
  };
}

const app = getApps().length ? getApp() : initializeApp(firebaseConfig);
export const auth = getAuth(app);
export const db: Firestore = getFirestore(app, firebaseConfig.firestoreDatabaseId);
export const googleProvider = new GoogleAuthProvider();
googleProvider.setCustomParameters({ prompt: 'select_account' });

export const FIREBASE_PROJECT_ID = firebaseConfig.projectId;
export const FIRESTORE_DATABASE_ID = firebaseConfig.firestoreDatabaseId;
export const BOOTSTRAPPED_ADMIN_EMAIL = 'kcross.net@gmail.com';

async function testConnection() {
  try {
    await getDocFromServer(doc(db, 'test', 'connection'));
  } catch (error) {
    if (error instanceof Error && error.message.includes('the client is offline')) {
      console.error('Please check your Firebase configuration.');
    }
  }
}
testConnection();

export function handleFirestoreError(
  error: unknown,
  operationType: OperationType,
  path: string | null
): never {
  const errInfo: FirestoreErrorInfo = {
    error: error instanceof Error ? error.message : String(error),
    authInfo: {
      userId: auth.currentUser?.uid,
      email: auth.currentUser?.email,
      emailVerified: auth.currentUser?.emailVerified,
      isAnonymous: auth.currentUser?.isAnonymous,
      tenantId: auth.currentUser?.tenantId,
      providerInfo:
        auth.currentUser?.providerData?.map((provider) => ({
          providerId: provider.providerId,
          email: provider.email,
        })) || [],
    },
    operationType,
    path,
  };
  console.error('Firestore Error: ', JSON.stringify(errInfo));
  throw new Error(JSON.stringify(errInfo));
}

export function isVerifiedAdminUser(user: User | null): boolean {
  if (!user || !user.emailVerified) return false;
  return (user.email || '').toLowerCase() === BOOTSTRAPPED_ADMIN_EMAIL;
}

export function observeFirebaseAuth(
  callback: (user: User | null) => void
): () => void {
  return onAuthStateChanged(auth, callback);
}

export async function signInWithGoogleWorkspace(): Promise<User> {
  const result = await signInWithPopup(auth, googleProvider);
  if (result.user.emailVerified) {
    await syncUserAccountDocs(result.user);
  }
  return result.user;
}

export async function signOutFirebaseWorkspace(): Promise<void> {
  await signOut(auth);
}

function clampString(val: unknown, maxLength: number, fallback = ''): string {
  const str = typeof val === 'string' ? val.trim() : fallback;
  return str.slice(0, maxLength);
}

function sanitizeId(raw: unknown, fallbackPrefix: string): string {
  const cleaned = String(raw || '')
    .trim()
    .replace(/[^a-zA-Z0-9_-]/g, '_')
    .slice(0, blueprint.entities.Product.properties.ownerId.maxLength);
  return cleaned || `${fallbackPrefix}_${Date.now()}`;
}

function sanitizeEmail(raw: unknown, fallbackUid: string): string {
  const candidate = clampString(
    raw,
    blueprint.entities.Order.properties.customerEmail.maxLength
  ).toLowerCase();
  const pattern = new RegExp(blueprint.entities.Order.properties.customerEmail.pattern);
  if (pattern.test(candidate)) return candidate;
  return `${sanitizeId(fallbackUid, 'customer')}@customer.kcross.in`;
}

function sanitizeHandle(raw: unknown, titleFallback: string): string {
  const base = String(raw || titleFallback || 'product')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, blueprint.entities.Product.properties.handle.maxLength);
  return base || 'product';
}

function sanitizeSku(raw: unknown): string {
  const base = String(raw || 'KCB-ITEM')
    .trim()
    .toUpperCase()
    .replace(/[^A-Za-z0-9_-]/g, '-')
    .slice(0, blueprint.entities.Product.properties.sku.maxLength);
  return base || 'KCB-ITEM';
}

export async function syncUserAccountDocs(user: User): Promise<void> {
  if (!user.uid || !user.emailVerified) return;
  const uid = sanitizeId(user.uid, 'usr');
  const displayName =
    clampString(
      user.displayName || user.email?.split('@')[0],
      blueprint.entities.UserAccount.properties.displayName.maxLength
    ) || 'Store Merchant';
  const email = sanitizeEmail(user.email, uid);
  const batch = writeBatch(db);

  batch.set(
    doc(db, 'users', uid),
    {
      uid,
      displayName,
      role: 'customer',
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    },
    { merge: true }
  );

  batch.set(
    doc(db, 'users', uid, 'private', 'profile'),
    {
      uid,
      email,
      ...(user.phoneNumber
        ? {
            phoneNumber: clampString(
              user.phoneNumber,
              blueprint.entities.UserPrivateProfile.properties.phoneNumber.maxLength
            ),
          }
        : {}),
      updatedAt: serverTimestamp(),
    },
    { merge: true }
  );

  try {
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `users/${uid}`);
  }
}

export async function syncStorePayloadToFirestore(
  user: User,
  payload: StoreBootstrapPayload
): Promise<{ products: number; orders: number; customers: number }> {
  if (!user.uid || !user.emailVerified) {
    throw new Error('A verified Google account is required to sync with Cloud Firestore.');
  }

  const ownerId = sanitizeId(user.uid, 'usr');
  const batch = writeBatch(db);
  let opCount = 0;

  // Sync StoreConnection doc
  batch.set(doc(db, 'storeConnections', `conn_${ownerId}`), {
    ownerId,
    storeName:
      clampString(
        payload.connection.storeName,
        blueprint.entities.StoreConnection.properties.storeName.maxLength
      ) || 'kcross india store',
    tagline: clampString(
      payload.connection.tagline,
      blueprint.entities.StoreConnection.properties.tagline.maxLength
    ),
    domain:
      clampString(
        payload.connection.domain,
        blueprint.entities.StoreConnection.properties.domain.maxLength
      ) || 'https://kcross-india-store.kcross-net.workers.dev',
    ...(payload.connection.firestoreDatabaseId
      ? {
          firestoreDatabaseId: clampString(
            payload.connection.firestoreDatabaseId,
            blueprint.entities.StoreConnection.properties.firestoreDatabaseId.maxLength
          ),
        }
      : {}),
    currency: 'INR',
    autoSyncStorefront: Boolean(payload.connection.autoSyncStorefront),
    syncStatus: payload.connection.syncStatus === 'paused' ? 'paused' : 'connected',
    updatedAt: serverTimestamp(),
  });
  opCount += 1;

  const syncedProducts = payload.products.slice(0, 50);
  for (const p of syncedProducts) {
    if (opCount >= 450) break;
    const prodId = sanitizeId(p.id, 'prod');
    batch.set(doc(db, 'products', prodId), {
      ownerId,
      title:
        clampString(
          p.title,
          blueprint.entities.Product.properties.title.maxLength
        ) || 'Store Product',
      handle: sanitizeHandle(p.handle, p.title),
      sku: sanitizeSku(p.sku),
      category:
        clampString(
          p.category,
          blueprint.entities.Product.properties.category.maxLength
        ) || 'Beauty',
      description: clampString(
        p.description,
        blueprint.entities.Product.properties.description.maxLength
      ),
      status: p.status || 'active',
      price: Math.max(0, Number(p.price) || 0),
      ...(p.compareAtPrice !== null && p.compareAtPrice !== undefined
        ? { compareAtPrice: Math.max(0, Number(p.compareAtPrice) || 0) }
        : {}),
      gstRate: Math.min(28, Math.max(0, Number(p.gstRate) || 18)),
      stock: Math.max(0, Math.floor(Number(p.stock) || 0)),
      reorderLevel: Math.max(0, Math.floor(Number(p.reorderLevel) || 0)),
      ...(p.images?.[0]?.url
        ? {
            primaryImageUrl: clampString(
              p.images[0].url,
              blueprint.entities.Product.properties.primaryImageUrl.maxLength
            ),
          }
        : {}),
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    opCount += 1;
  }

  const syncedCustomers = payload.customers.slice(0, 100);
  for (const c of syncedCustomers) {
    if (opCount >= 450) break;
    const custId = sanitizeId(c.id, 'cust');
    batch.set(doc(db, 'customers', custId), {
      ownerId,
      name:
        clampString(
          c.name,
          blueprint.entities.Customer.properties.name.maxLength
        ) || 'Customer',
      email: sanitizeEmail(c.email, custId),
      ...(c.phone
        ? {
            phone: clampString(
              c.phone,
              blueprint.entities.Customer.properties.phone.maxLength
            ),
          }
        : {}),
      ...(c.address
        ? {
            address: clampString(
              c.address,
              blueprint.entities.Customer.properties.address.maxLength
            ),
          }
        : {}),
      ...(c.city
        ? {
            city: clampString(
              c.city,
              blueprint.entities.Customer.properties.city.maxLength
            ),
          }
        : {}),
      ...(c.state
        ? {
            state: clampString(
              c.state,
              blueprint.entities.Customer.properties.state.maxLength
            ),
          }
        : {}),
      ...(c.postalCode
        ? {
            postalCode: clampString(
              c.postalCode,
              blueprint.entities.Customer.properties.postalCode.maxLength
            ),
          }
        : {}),
      ...(c.sourceWebsite
        ? {
            sourceWebsite: clampString(
              c.sourceWebsite,
              blueprint.entities.Customer.properties.sourceWebsite.maxLength
            ),
          }
        : {}),
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    opCount += 1;
  }

  const syncedOrders = payload.orders.slice(0, 80);
  for (const o of syncedOrders) {
    if (opCount >= 440) break;
    const orderId = sanitizeId(o.id, 'ord');
    const orderNum = sanitizeId(o.orderNumber, 'ORD');
    const summary = clampString(
      (o.items || []).map((it) => `${it.quantity}x ${it.title}`).join(', '),
      blueprint.entities.Order.properties.itemsSummary.maxLength
    );
    const totalQty = Math.max(
      1,
      (o.items || []).reduce((acc, it) => acc + Math.max(1, Number(it.quantity) || 1), 0)
    );

    batch.set(doc(db, 'orders', orderId), {
      ownerId,
      orderNumber: orderNum,
      ...(o.customerId ? { customerId: sanitizeId(o.customerId, 'cust') } : {}),
      customerName:
        clampString(
          o.customerName,
          blueprint.entities.Order.properties.customerName.maxLength
        ) || 'Customer',
      customerEmail: sanitizeEmail(o.customerEmail, orderId),
      phone:
        clampString(o.phone, blueprint.entities.Order.properties.phone.maxLength) ||
        '0000000000',
      address:
        clampString(
          o.address,
          blueprint.entities.Order.properties.address.maxLength
        ) || 'India',
      ...(o.city
        ? {
            city: clampString(
              o.city,
              blueprint.entities.Order.properties.city.maxLength
            ),
          }
        : {}),
      ...(o.state
        ? {
            state: clampString(
              o.state,
              blueprint.entities.Order.properties.state.maxLength
            ),
          }
        : {}),
      postalCode:
        clampString(
          o.postalCode,
          blueprint.entities.Order.properties.postalCode.maxLength
        ) || '000000',
      status: o.status || 'paid',
      paymentMethod: o.paymentMethod || 'COD',
      ...(o.sourceWebsite
        ? {
            sourceWebsite: clampString(
              o.sourceWebsite,
              blueprint.entities.Order.properties.sourceWebsite.maxLength
            ),
          }
        : {}),
      ...(summary ? { itemsSummary: summary } : {}),
      itemCount: totalQty,
      totalAmount: Math.max(0, Number(o.totalAmount) || 0),
      totalPaise: Math.max(0, Math.round(Number(o.totalPaise) || 0)),
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    opCount += 1;

    const lineItems = (o.items || []).slice(0, 10);
    for (let i = 0; i < lineItems.length; i += 1) {
      if (opCount >= 480) break;
      const line = lineItems[i];
      batch.set(doc(db, 'orders', orderId, 'items', `item_${i + 1}`), {
        orderId,
        productId: sanitizeId(line.productId, 'item'),
        title:
          clampString(
            line.title,
            blueprint.entities.OrderLineItem.properties.title.maxLength
          ) || 'Store Item',
        sku: sanitizeSku(line.sku),
        price: Math.max(0, Number(line.price) || 0),
        quantity: Math.max(1, Math.floor(Number(line.quantity) || 1)),
        lineTotalPaise: Math.max(0, Math.round(Number(line.lineTotalPaise) || 0)),
      });
      opCount += 1;
    }
  }

  try {
    await batch.commit();
    return {
      products: syncedProducts.length,
      orders: syncedOrders.length,
      customers: syncedCustomers.length,
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, 'store_sync_batch');
  }
}

export async function fetchOrdersFromFirestore(
  user: User
): Promise<Array<Partial<OrderRecord> & { id: string }>> {
  if (!user.uid || !user.emailVerified) return [];
  const path = 'orders';
  try {
    const q = isVerifiedAdminUser(user)
      ? query(collection(db, path), limit(50))
      : query(collection(db, path), where('ownerId', '==', user.uid), limit(50));
    const snap = await getDocs(q);
    return snap.docs.map((d) => ({
      id: d.id,
      ...(d.data() as Partial<OrderRecord>),
    }));
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function fetchProductsFromFirestore(
  user: User
): Promise<Array<Partial<Product> & { id: string }>> {
  if (!user.uid || !user.emailVerified) return [];
  const path = 'products';
  try {
    const q = isVerifiedAdminUser(user)
      ? query(collection(db, path), limit(50))
      : query(collection(db, path), where('ownerId', '==', user.uid), limit(50));
    const snap = await getDocs(q);
    return snap.docs.map((d) => ({
      id: d.id,
      ...(d.data() as Partial<Product>),
    }));
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function fetchCustomersFromFirestore(
  user: User
): Promise<Array<Partial<CustomerRecord> & { id: string }>> {
  if (!user.uid || !user.emailVerified) return [];
  const path = 'customers';
  try {
    const q = isVerifiedAdminUser(user)
      ? query(collection(db, path), limit(50))
      : query(collection(db, path), where('ownerId', '==', user.uid), limit(50));
    const snap = await getDocs(q);
    return snap.docs.map((d) => ({
      id: d.id,
      ...(d.data() as Partial<CustomerRecord>),
    }));
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

interface FirestorePipelineCapable {
  pipeline(): PipelineSource<Pipeline>;
}

export async function executeCloudFirestorePipeline(
  user: User,
  spec: DeclarativePipelineRequest
): Promise<DeclarativePipelineResponse> {
  if (!user.uid || !user.emailVerified) {
    throw new Error('Verified Firebase sign-in is required for Cloud Firestore Pipeline queries.');
  }

  const started = Date.now();
  const collectionName =
    spec.collection && spec.collection !== 'all' ? spec.collection : 'orders';

  const pipelineDb = db as unknown as FirestorePipelineCapable;
  let stageCount = 1;
  let pipe: Pipeline =
    spec.collection === 'all'
      ? pipelineDb.pipeline().database()
      : pipelineDb.pipeline().collection(collectionName);

  // Enforce non-admin owner scoping in pipeline queries so Firestore security rules authorize list queries
  if (!isVerifiedAdminUser(user)) {
    pipe = pipe.where(equal('ownerId', user.uid));
    stageCount += 1;
  }

  if (Array.isArray(spec.filters) && spec.filters.length > 0) {
    for (const f of spec.filters) {
      if (!f.field) continue;
      let expr: BooleanExpression | null = null;
      switch (f.op) {
        case 'exists':
          expr = pipelineExists(f.field);
          break;
        case 'eq':
          expr = equal(f.field, f.value ?? null);
          break;
        case 'ne':
          expr = notEqual(f.field, f.value ?? null);
          break;
        case 'lt':
          expr = lessThan(f.field, Number(f.value ?? 0));
          break;
        case 'lte':
          expr = lessThanOrEqual(f.field, Number(f.value ?? 0));
          break;
        case 'gt':
          expr = greaterThan(f.field, Number(f.value ?? 0));
          break;
        case 'gte':
          expr = greaterThanOrEqual(f.field, Number(f.value ?? 0));
          break;
        case 'like':
          expr = pipelineLike(f.field, String(f.value ?? '%'));
          break;
      }
      if (expr) {
        pipe = pipe.where(expr);
        stageCount += 1;
      }
    }
  }

  if (Array.isArray(spec.distinct) && spec.distinct.length > 0) {
    const distinctSelectables: Selectable[] = spec.distinct.map((d) => {
      if (d.uppercase) {
        return pipelineToUpper(pipelineField(d.field)).as(d.as || d.field);
      }
      return d.as ? pipelineField(d.field).as(d.as) : pipelineField(d.field);
    });
    const [first, ...rest] = distinctSelectables;
    pipe = pipe.distinct(first, ...rest);
    stageCount += 1;
  }

  if (
    spec.aggregate &&
    Array.isArray(spec.aggregate.accumulators) &&
    spec.aggregate.accumulators.length > 0
  ) {
    const accumulators: AliasedAggregate[] = spec.aggregate.accumulators.map((a) => {
      let fnExpr: AggregateFunction;
      switch (a.fn) {
        case 'avg':
          fnExpr = average(a.field || 'totalAmount');
          break;
        case 'min':
          fnExpr = minimum(a.field || 'totalAmount');
          break;
        case 'max':
          fnExpr = maximum(a.field || 'totalAmount');
          break;
        case 'sum':
          fnExpr = sum(a.field || 'totalAmount');
          break;
        case 'count':
          fnExpr = countAll();
          break;
      }
      return fnExpr.as(a.as);
    });

    const [firstAcc, ...restAcc] = accumulators;
    if (spec.aggregate.groups && spec.aggregate.groups.length > 0) {
      pipe = pipe.aggregate({
        accumulators: [firstAcc, ...restAcc],
        groups: spec.aggregate.groups,
      });
    } else {
      pipe = pipe.aggregate(firstAcc, ...restAcc);
    }
    stageCount += 1;
  }

  if (Array.isArray(spec.select) && spec.select.length > 0) {
    const selectables: Selectable[] = spec.select.map((s) => {
      if (typeof s === 'string') return pipelineField(s);
      return s.as ? pipelineField(s.field).as(s.as) : pipelineField(s.field);
    });
    const [firstSel, ...restSel] = selectables;
    pipe = pipe.select(firstSel, ...restSel);
    stageCount += 1;
  }

  if (Array.isArray(spec.sort) && spec.sort.length > 0) {
    const orderings: Ordering[] = spec.sort.map((s) =>
      s.direction === 'desc' ? descending(s.field) : ascending(s.field)
    );
    const [firstOrd, ...restOrd] = orderings;
    pipe = pipe.sort(firstOrd, ...restOrd);
    stageCount += 1;
  }

  if (typeof spec.limit === 'number' && Number.isFinite(spec.limit) && spec.limit > 0) {
    pipe = pipe.limit(Math.floor(spec.limit));
    stageCount += 1;
  } else if (!spec.aggregate) {
    pipe = pipe.limit(50);
  }

  try {
    const snapshot = await executeFirestorePipelineQuery(pipe);
    const rows = snapshot.results.map((r) => r.data() as Record<string, unknown>);
    return {
      results: rows,
      executionTimeMs: Math.max(1, Date.now() - started),
      stageCount,
      totalInputRecords: rows.length,
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, collectionName);
  }
}
