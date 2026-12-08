import { getApps, initializeApp, type FirebaseApp } from 'firebase/app';
import {
  getAuth,
  GoogleAuthProvider,
  onAuthStateChanged,
  signInWithEmailAndPassword,
  signInWithPopup,
  signOut,
  type Auth,
  type User,
} from 'firebase/auth';
import {
  collection,
  doc,
  getDoc,
  getDocs,
  getFirestore,
  limit,
  onSnapshot,
  query,
  where,
  type Firestore,
} from 'firebase/firestore';
import {
  classifyWebsiteFirestoreError,
  type WebsiteFirebaseConfig,
} from './shopBackend';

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

export interface WebsiteAccountSyncPayload {
  uid: string;
  displayName: string;
  email: string;
  phoneNumber: string;
  provider: string;
  defaultAddress: string;
  defaultCity: string;
  defaultPinCode: string;
  orders: Array<Record<string, unknown>>;
  firestoreWarning?: string | null;
}

function getWebsiteAppName(config: WebsiteFirebaseConfig): string {
  return `website-store-${config.projectId}`;
}

export function getWebsiteFirebaseServices(config: WebsiteFirebaseConfig): {
  app: FirebaseApp;
  auth: Auth;
  db: Firestore;
} {
  const appName = getWebsiteAppName(config);
  const existing = getApps().find((a) => a.name === appName);
  const app =
    existing ||
    initializeApp(
      {
        apiKey: config.apiKey,
        authDomain: config.authDomain,
        projectId: config.projectId,
        ...(config.storageBucket ? { storageBucket: config.storageBucket } : {}),
        ...(config.messagingSenderId
          ? { messagingSenderId: config.messagingSenderId }
          : {}),
        appId: config.appId,
      },
      appName
    );
  const auth = getAuth(app);
  const trimmedDbId = config.firestoreDatabaseId?.trim();
  const db = trimmedDbId ? getFirestore(app, trimmedDbId) : getFirestore(app);
  return { app, auth, db };
}

export function handleFirestoreError(
  auth: Auth,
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
  throw new Error(classifyWebsiteFirestoreError(error).userMessage);
}

export function observeWebsiteAuth(
  config: WebsiteFirebaseConfig,
  callback: (user: User | null) => void
): () => void {
  const { auth } = getWebsiteFirebaseServices(config);
  return onAuthStateChanged(auth, callback);
}

export async function signInWebsiteEmail(
  config: WebsiteFirebaseConfig,
  email: string,
  password: string
): Promise<User> {
  const { auth } = getWebsiteFirebaseServices(config);
  const cred = await signInWithEmailAndPassword(auth, email.trim(), password);
  return cred.user;
}

export async function signInWebsiteGoogle(
  config: WebsiteFirebaseConfig
): Promise<User> {
  const { auth } = getWebsiteFirebaseServices(config);
  const provider = new GoogleAuthProvider();
  provider.setCustomParameters({ prompt: 'select_account' });
  const cred = await signInWithPopup(auth, provider);
  return cred.user;
}

export async function signOutWebsiteAccount(
  config: WebsiteFirebaseConfig
): Promise<void> {
  const { auth } = getWebsiteFirebaseServices(config);
  await signOut(auth);
}

async function loadAccountProfile(
  db: Firestore,
  user: User
): Promise<Omit<WebsiteAccountSyncPayload, 'orders'>> {
  const uid = user.uid;
  let displayName =
    user.displayName || user.email?.split('@')[0] || 'kcross india store Customer';
  let email = user.email || '';
  let phoneNumber = user.phoneNumber || '';
  let defaultAddress = '';
  let defaultCity = '';
  let defaultPinCode = '';
  let firestoreWarning: string | null = null;

  try {
    const userSnap = await getDoc(doc(db, 'users', uid));
    if (userSnap.exists()) {
      const data = userSnap.data();
      if (typeof data.displayName === 'string' && data.displayName.trim()) {
        displayName = data.displayName.trim();
      }
    }
  } catch (error) {
    const classified = classifyWebsiteFirestoreError(error);
    if (classified.kind !== 'unknown') {
      firestoreWarning = classified.userMessage;
    }
  }

  if (!firestoreWarning) {
    try {
      const profileSnap = await getDoc(doc(db, 'users', uid, 'private', 'profile'));
      if (profileSnap.exists()) {
        const data = profileSnap.data();
        if (typeof data.email === 'string' && data.email.trim()) {
          email = data.email.trim();
        }
        if (typeof data.phoneNumber === 'string' && data.phoneNumber.trim()) {
          phoneNumber = data.phoneNumber.trim();
        }
        if (typeof data.defaultAddress === 'string') {
          defaultAddress = data.defaultAddress.trim();
        }
        if (typeof data.defaultCity === 'string') {
          defaultCity = data.defaultCity.trim();
        }
        if (typeof data.defaultPinCode === 'string') {
          defaultPinCode = data.defaultPinCode.trim();
        }
      }
    } catch (error) {
      const classified = classifyWebsiteFirestoreError(error);
      if (classified.kind !== 'unknown') {
        firestoreWarning = classified.userMessage;
      }
    }
  }

  const provider = user.providerData[0]?.providerId || 'password';

  return {
    uid,
    displayName,
    email,
    phoneNumber,
    provider,
    defaultAddress,
    defaultCity,
    defaultPinCode,
    firestoreWarning,
  };
}

function serializeOrderDoc(id: string, raw: Record<string, unknown>, uid: string) {
  return {
    id,
    uid: typeof raw.uid === 'string' ? raw.uid : uid,
    orderNumber: typeof raw.orderNumber === 'string' ? raw.orderNumber : id,
    status: typeof raw.status === 'string' ? raw.status : 'Confirmed',
    paymentMethod: typeof raw.paymentMethod === 'string' ? raw.paymentMethod : 'UPI',
    paymentRef: typeof raw.paymentRef === 'string' ? raw.paymentRef : null,
    customerName: typeof raw.customerName === 'string' ? raw.customerName : '',
    email: typeof raw.email === 'string' ? raw.email : '',
    address: typeof raw.address === 'string' ? raw.address : '',
    city: typeof raw.city === 'string' ? raw.city : '',
    pinCode: typeof raw.pinCode === 'string' ? raw.pinCode : '',
    itemsSummary: typeof raw.itemsSummary === 'string' ? raw.itemsSummary : '',
    itemSnapshots: Array.isArray(raw.itemSnapshots) ? raw.itemSnapshots : undefined,
    total: typeof raw.total === 'number' ? raw.total : Number(raw.total || 0),
    placedAt: typeof raw.placedAt === 'string' ? raw.placedAt : undefined,
  };
}

export async function fetchWebsiteAccountOnce(
  config: WebsiteFirebaseConfig,
  user: User
): Promise<WebsiteAccountSyncPayload> {
  const { auth, db } = getWebsiteFirebaseServices(config);
  const profile = await loadAccountProfile(db, user);
  const ordersPath = `users/${user.uid}/orders`;
  try {
    const q = query(
      collection(db, 'users', user.uid, 'orders'),
      where('uid', '==', user.uid),
      limit(50)
    );
    const snap = await getDocs(q);
    const orders = snap.docs.map((d) =>
      serializeOrderDoc(d.id, d.data() as Record<string, unknown>, user.uid)
    );
    return { ...profile, orders };
  } catch (error) {
    const classified = classifyWebsiteFirestoreError(error);
    if (classified.kind === 'missing_database' || classified.kind === 'offline') {
      return {
        ...profile,
        orders: [],
        firestoreWarning: profile.firestoreWarning || classified.userMessage,
      };
    }
    handleFirestoreError(auth, error, OperationType.LIST, ordersPath);
  }
}

export function subscribeWebsiteAccountOrders(
  config: WebsiteFirebaseConfig,
  user: User,
  onSyncPayload: (payload: WebsiteAccountSyncPayload) => void,
  onError: (err: Error) => void
): () => void {
  const { auth, db } = getWebsiteFirebaseServices(config);
  let cancelled = false;
  let unsubOrders: (() => void) | null = null;

  (async () => {
    try {
      const profile = await loadAccountProfile(db, user);
      if (cancelled) return;
      if (profile.firestoreWarning) {
        onSyncPayload({ ...profile, orders: [] });
        return;
      }

      const ordersPath = `users/${user.uid}/orders`;
      const q = query(
        collection(db, 'users', user.uid, 'orders'),
        where('uid', '==', user.uid),
        limit(50)
      );
      unsubOrders = onSnapshot(
        q,
        (snap) => {
          const orders = snap.docs.map((d) =>
            serializeOrderDoc(d.id, d.data() as Record<string, unknown>, user.uid)
          );
          onSyncPayload({ ...profile, orders, firestoreWarning: null });
        },
        (error) => {
          const classified = classifyWebsiteFirestoreError(error);
          if (
            classified.kind === 'missing_database' ||
            classified.kind === 'offline'
          ) {
            onSyncPayload({
              ...profile,
              orders: [],
              firestoreWarning: classified.userMessage,
            });
            return;
          }
          try {
            handleFirestoreError(auth, error, OperationType.LIST, ordersPath);
          } catch (wrapped) {
            onError(wrapped instanceof Error ? wrapped : new Error(String(wrapped)));
          }
        }
      );
    } catch (err) {
      if (!cancelled) {
        onError(err instanceof Error ? err : new Error(String(err)));
      }
    }
  })();

  return () => {
    cancelled = true;
    if (unsubOrders) unsubOrders();
  };
}
