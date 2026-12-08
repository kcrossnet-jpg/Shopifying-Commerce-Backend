export type ProductStatus = 'active' | 'draft' | 'archived';

export type OrderStatus =
  | 'pending_payment'
  | 'paid'
  | 'shipped'
  | 'delivered'
  | 'cancelled';

export interface ProductImage {
  id: string;
  url: string;
  alt: string;
  isPrimary: boolean;
  position: number;
}

export interface Product {
  id: string;
  title: string;
  handle: string;
  sku: string;
  category: string;
  description: string;
  status: ProductStatus;
  price: number;
  compareAtPrice: number | null;
  costPerItem: number | null;
  gstRate: number;
  stock: number;
  reorderLevel: number;
  images: ProductImage[];
  updatedAt: string;
}

export interface PriceChangeLog {
  id: string;
  productId: string;
  productTitle: string;
  sku: string;
  oldPrice: number;
  newPrice: number;
  oldCompareAtPrice: number | null;
  newCompareAtPrice: number | null;
  source: 'inline' | 'editor' | 'bulk';
  note: string;
  createdAt: string;
}

export interface InventoryMovement {
  id: string;
  productId: string;
  sku: string;
  productTitle: string;
  change: number;
  reason: string;
  reference: string | null;
  createdAt: string;
}

export interface CustomerRecord {
  id: string;
  name: string;
  email: string;
  phone: string | null;
  address?: string;
  city?: string;
  state?: string;
  postalCode?: string;
  sourceWebsite?: string;
  createdAt: string;
}

export interface PaymentRecord {
  id: string;
  provider: string;
  providerPaymentId: string;
  amountPaise: number;
  status: string;
  createdAt: string;
}

export interface OrderRecord {
  id: string;
  orderNumber: string;
  customerId: string | null;
  customerName: string;
  customerEmail: string | null;
  phone: string;
  address: string;
  city?: string;
  state?: string;
  postalCode: string;
  status: OrderStatus;
  paymentMethod: 'COD' | 'UPI' | 'ONLINE';
  refundRequired?: boolean;
  sourceWebsite?: string;
  items: Array<{
    productId: string;
    title: string;
    sku: string;
    price: number;
    unitPricePaise: number;
    quantity: number;
    lineTotalPaise: number;
  }>;
  payments: PaymentRecord[];
  totalAmount: number;
  totalPaise: number;
  createdAt: string;
  updatedAt: string;
}

export interface StoreConnection {
  storeName: string;
  tagline?: string;
  domain: string;
  backupBackendUrl?: string;
  firestoreDatabaseId?: string;
  currency: 'INR';
  apiKey: string;
  webhookUrl: string;
  webhookEnabled: boolean;
  autoSyncStorefront: boolean;
  lastSyncAt: string;
  syncStatus: 'connected' | 'paused';
}

export interface WebhookEvent {
  id: string;
  event: string;
  payloadSummary: string;
  status: 'delivered' | 'queued' | 'failed';
  statusCode: number;
  createdAt: string;
}

export interface AdminUserRecord {
  id: string;
  email: string;
  name: string;
  role: 'admin' | 'staff';
  passwordHash: string;
  createdAt: string;
}

export interface WebsiteAccountRecord {
  uid: string;
  customerId: string | null;
  email: string;
  displayName: string;
  phoneNumber?: string;
  provider: string;
  sourceWebsite: string;
  orderCount: number;
  lastSyncedAt: string;
}

export interface SanitizedAuthStore {
  admins: Array<{
    id: string;
    email: string;
    name: string;
    role: 'admin' | 'staff';
    createdAt: string;
  }>;
  customerAuthCount: number;
  websiteAccounts: WebsiteAccountRecord[];
}

export interface StoreBootstrapPayload {
  products: Product[];
  priceLogs: PriceChangeLog[];
  inventoryMovements: InventoryMovement[];
  customers: CustomerRecord[];
  orders: OrderRecord[];
  connection: StoreConnection;
  webhookLogs: WebhookEvent[];
  adminConfigured?: boolean;
}

export interface DatabaseStatus {
  engine: string;
  framework: string;
  storeFilePath: string;
  authFilePath: string;
  fileSizeBytes: number;
  lastModifiedAt: string;
  authFileSizeBytes: number;
  authLastModifiedAt: string;
  websiteAccountCount: number;
  counts: {
    products: number;
    orders: number;
    customers: number;
    priceLogs: number;
    inventoryMovements: number;
    webhookLogs: number;
  };
}
