import type { Product, ProductImage } from '../types/store';

export type BulkPriceMode = 'percent' | 'fixed' | 'set';
export type BulkPriceDirection = 'decrease' | 'increase';
export type BulkPriceRounding = 'none' | 'nearest_10' | 'ending_99' | 'ending_95';

export interface BulkPriceRule {
  mode: BulkPriceMode;
  direction: BulkPriceDirection;
  value: number;
  rounding: BulkPriceRounding;
}

export function formatINR(amount: number): string {
  const safe = Number.isFinite(amount) ? amount : 0;
  const hasDecimals = Math.abs(safe % 1) > 0.001;
  return new Intl.NumberFormat('en-IN', {
    style: 'currency',
    currency: 'INR',
    minimumFractionDigits: hasDecimals ? 2 : 0,
    maximumFractionDigits: hasDecimals ? 2 : 0,
  }).format(safe);
}

export function calculateMargin(
  price: number,
  costPerItem: number | null
): { profit: number | null; marginPct: number | null } {
  if (costPerItem === null || !Number.isFinite(costPerItem) || price <= 0) {
    return { profit: null, marginPct: null };
  }
  const profit = Math.round((price - costPerItem) * 100) / 100;
  const marginPct = Math.round(((price - costPerItem) / price) * 1000) / 10;
  return { profit, marginPct };
}

export function calculateDiscountPercent(
  price: number,
  compareAtPrice: number | null
): number | null {
  if (
    compareAtPrice === null ||
    !Number.isFinite(compareAtPrice) ||
    compareAtPrice <= price ||
    compareAtPrice <= 0
  ) {
    return null;
  }
  return Math.round(((compareAtPrice - price) / compareAtPrice) * 100);
}

export function calculateTaxBreakdown(
  inclusivePrice: number,
  gstRate: number
): { basePrice: number; taxAmount: number; totalPrice: number } {
  const safePrice = Math.max(0, Number.isFinite(inclusivePrice) ? inclusivePrice : 0);
  const safeRate = Math.max(0, Number.isFinite(gstRate) ? gstRate : 0);
  const basePrice = Math.round((safePrice / (1 + safeRate / 100)) * 100) / 100;
  const taxAmount = Math.round((safePrice - basePrice) * 100) / 100;
  return {
    basePrice,
    taxAmount,
    totalPrice: Math.round(safePrice * 100) / 100,
  };
}

export function applyPriceRounding(amount: number, rounding: BulkPriceRounding): number {
  const floored = Math.max(1, Math.round(amount));
  if (rounding === 'none') {
    return Math.max(1, Math.round(amount));
  }
  if (rounding === 'nearest_10') {
    return Math.max(10, Math.round(amount / 10) * 10);
  }
  if (rounding === 'ending_99') {
    if (floored < 100) return 99;
    const hundreds = Math.floor(floored / 100) * 100;
    const candidate = hundreds + 99;
    const lowerCandidate = hundreds - 1;
    if (lowerCandidate >= 99 && Math.abs(floored - lowerCandidate) < Math.abs(candidate - floored)) {
      return lowerCandidate;
    }
    return candidate;
  }
  if (rounding === 'ending_95') {
    if (floored < 100) return 95;
    const hundreds = Math.floor(floored / 100) * 100;
    const candidate = hundreds + 95;
    const lowerCandidate = hundreds - 5;
    if (lowerCandidate >= 95 && Math.abs(floored - lowerCandidate) < Math.abs(candidate - floored)) {
      return lowerCandidate;
    }
    return candidate;
  }
  return floored;
}

export function applyBulkPriceRule(currentPrice: number, rule: BulkPriceRule): number {
  const safeCurrent = Math.max(1, Number.isFinite(currentPrice) ? currentPrice : 1);
  const safeValue = Math.max(0, Number.isFinite(rule.value) ? rule.value : 0);
  const sign = rule.direction === 'decrease' ? -1 : 1;

  let rawNext = safeCurrent;
  if (rule.mode === 'percent') {
    rawNext = safeCurrent * (1 + (sign * safeValue) / 100);
  } else if (rule.mode === 'fixed') {
    rawNext = safeCurrent + sign * safeValue;
  } else if (rule.mode === 'set') {
    rawNext = safeValue;
  }

  return applyPriceRounding(Math.max(1, rawNext), rule.rounding);
}

export function slugifyHandle(title: string): string {
  return title
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
}

export function getPrimaryImage(images: ProductImage[]): ProductImage | null {
  if (!images || images.length === 0) return null;
  const primary = images.find((img) => img.isPrimary);
  if (primary) return primary;
  const sorted = [...images].sort((a, b) => a.position - b.position);
  return sorted[0] ?? null;
}

export function validateProductInput(input: Partial<Product>): string[] {
  const errors: string[] = [];
  if (!input.title || input.title.trim().length < 2) {
    errors.push('Product title must be at least 2 characters.');
  }
  if (!input.sku || input.sku.trim().length < 2) {
    errors.push('SKU is required.');
  }
  if (!input.category || input.category.trim().length === 0) {
    errors.push('Category is required.');
  }
  if (input.price === undefined || !Number.isFinite(input.price) || input.price <= 0) {
    errors.push('Price must be greater than ₹0.');
  }
  if (
    input.compareAtPrice !== undefined &&
    input.compareAtPrice !== null &&
    (!Number.isFinite(input.compareAtPrice) || input.compareAtPrice < 0)
  ) {
    errors.push('Compare-at price cannot be negative.');
  }
  if (
    input.costPerItem !== undefined &&
    input.costPerItem !== null &&
    (!Number.isFinite(input.costPerItem) || input.costPerItem < 0)
  ) {
    errors.push('Cost per item cannot be negative.');
  }
  if (input.stock === undefined || !Number.isFinite(input.stock) || input.stock < 0) {
    errors.push('Stock quantity cannot be negative.');
  }
  return errors;
}
