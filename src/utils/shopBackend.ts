import type { OrderStatus, StoreBootstrapPayload } from '../types/store';

export const ALLOWED_ORDER_TRANSITIONS: Record<OrderStatus, OrderStatus[]> = {
  pending_payment: ['paid', 'cancelled'],
  paid: ['shipped', 'cancelled'],
  shipped: ['delivered'],
  delivered: [],
  cancelled: [],
};

export function inrToPaise(inr: number): number {
  if (!Number.isFinite(inr) || inr < 0) return 0;
  return Math.round(inr * 100);
}

export function paiseToINR(paise: number): number {
  if (!Number.isFinite(paise) || paise < 0) return 0;
  return Math.round(paise) / 100;
}

export function getAllowedOrderTransitions(current: OrderStatus): OrderStatus[] {
  return ALLOWED_ORDER_TRANSITIONS[current] ?? [];
}

export function canTransitionOrderStatus(
  current: OrderStatus,
  next: OrderStatus
): boolean {
  return getAllowedOrderTransitions(current).includes(next);
}

export function formatOrderStatusLabel(status: OrderStatus): string {
  switch (status) {
    case 'pending_payment':
      return 'Pending Payment';
    case 'paid':
      return 'Paid';
    case 'shipped':
      return 'Shipped';
    case 'delivered':
      return 'Delivered';
    case 'cancelled':
      return 'Cancelled';
  }
}

export function validateBackupPayload(
  input: unknown
): { valid: true; data: StoreBootstrapPayload } | { valid: false; error: string } {
  if (!input || typeof input !== 'object') {
    return { valid: false, error: 'Backup file must be a JSON object.' };
  }
  const obj = input as Partial<StoreBootstrapPayload>;
  if (!Array.isArray(obj.products)) {
    return { valid: false, error: 'Backup is missing a valid products array.' };
  }
  if (!obj.connection || typeof obj.connection !== 'object') {
    return { valid: false, error: 'Backup is missing store connection metadata.' };
  }

  const normalized: StoreBootstrapPayload = {
    products: obj.products,
    priceLogs: Array.isArray(obj.priceLogs) ? obj.priceLogs : [],
    inventoryMovements: Array.isArray(obj.inventoryMovements)
      ? obj.inventoryMovements
      : [],
    customers: Array.isArray(obj.customers) ? obj.customers : [],
    orders: Array.isArray(obj.orders) ? obj.orders : [],
    connection: obj.connection,
    webhookLogs: Array.isArray(obj.webhookLogs) ? obj.webhookLogs : [],
  };

  return { valid: true, data: normalized };
}

function sqlEscape(value: string | null | undefined): string {
  if (value === null || value === undefined) return 'NULL';
  return `'${String(value).replace(/'/g, "''")}'`;
}

export function generateSqlBackupDump(db: StoreBootstrapPayload): string {
  const lines: string[] = [
    '-- Shopifying / KCross India Beauty Store PostgreSQL Backup',
    `-- Exported at: ${new Date().toISOString()}`,
    'BEGIN;',
    '',
  ];

  const categories = Array.from(new Set(db.products.map((p) => p.category)));
  for (const cat of categories) {
    const slug = cat.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
    lines.push(
      `INSERT INTO categories (name, slug) VALUES (${sqlEscape(cat)}, ${sqlEscape(slug)}) ON CONFLICT (slug) DO NOTHING;`
    );
  }
  lines.push('');

  for (const p of db.products) {
    const pricePaise = inrToPaise(p.price);
    const active = p.status === 'active' ? 'true' : 'false';
    lines.push(
      `INSERT INTO products (sku, name, slug, description, price_paise, is_active) VALUES (${sqlEscape(p.sku)}, ${sqlEscape(p.title)}, ${sqlEscape(p.handle)}, ${sqlEscape(p.description)}, ${pricePaise}, ${active}) ON CONFLICT (sku) DO UPDATE SET name = EXCLUDED.name, price_paise = EXCLUDED.price_paise, is_active = EXCLUDED.is_active;`
    );
    lines.push(
      `INSERT INTO inventory (product_id, quantity, reorder_level) SELECT id, ${Math.max(0, Math.floor(p.stock))}, ${Math.max(0, Math.floor(p.reorderLevel ?? 5))} FROM products WHERE sku = ${sqlEscape(p.sku)} ON CONFLICT (product_id) DO UPDATE SET quantity = EXCLUDED.quantity, reorder_level = EXCLUDED.reorder_level;`
    );
  }
  lines.push('');

  for (const c of db.customers) {
    lines.push(
      `INSERT INTO customers (email, password_hash, name, phone) VALUES (${sqlEscape(c.email)}, ${sqlEscape('__BACKUP_IMPORTED__')}, ${sqlEscape(c.name)}, ${sqlEscape(c.phone)}) ON CONFLICT (email) DO NOTHING;`
    );
  }
  lines.push('');
  lines.push('COMMIT;');
  return lines.join('\n');
}
