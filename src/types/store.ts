export type ProductStatus = 'active' | 'draft' | 'archived';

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

export interface StoreConnection {
  storeName: string;
  tagline?: string;
  domain: string;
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

export interface OrderRecord {
  id: string;
  orderNumber: string;
  customerName: string;
  phone: string;
  address: string;
  postalCode: string;
  paymentMethod: 'COD' | 'UPI';
  items: Array<{
    productId: string;
    title: string;
    sku: string;
    price: number;
    quantity: number;
  }>;
  totalAmount: number;
  createdAt: string;
}

export interface StoreBootstrapPayload {
  products: Product[];
  priceLogs: PriceChangeLog[];
  connection: StoreConnection;
  webhookLogs: WebhookEvent[];
  orders: OrderRecord[];
}
