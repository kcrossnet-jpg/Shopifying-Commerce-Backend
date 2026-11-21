import test from 'node:test';
import assert from 'node:assert/strict';
import {
  applyBulkPriceRule,
  calculateDiscountPercent,
  calculateMargin,
  calculateTaxBreakdown,
  slugifyHandle,
  validateProductInput,
} from './pricing';

test('calculateMargin returns exact profit and percentage', () => {
  const result = calculateMargin(1500, 600);
  assert.equal(result.profit, 900);
  assert.equal(result.marginPct, 60);

  const missingCost = calculateMargin(1500, null);
  assert.equal(missingCost.profit, null);
  assert.equal(missingCost.marginPct, null);
});

test('calculateDiscountPercent handles compare-at MRP correctly', () => {
  assert.equal(calculateDiscountPercent(1199, 1499), 20);
  assert.equal(calculateDiscountPercent(1500, 1500), null);
  assert.equal(calculateDiscountPercent(1500, 1200), null);
  assert.equal(calculateDiscountPercent(1500, null), null);
});

test('calculateTaxBreakdown extracts GST-inclusive base and tax accurately', () => {
  const result = calculateTaxBreakdown(1180, 18);
  assert.equal(result.basePrice, 1000);
  assert.equal(result.taxAmount, 180);
  assert.equal(result.totalPrice, 1180);
});

test('applyBulkPriceRule handles percentage, fixed, and psychological 99 rounding', () => {
  const discounted = applyBulkPriceRule(2000, {
    mode: 'percent',
    direction: 'decrease',
    value: 10,
    rounding: 'ending_99',
  });
  assert.equal(discounted, 1799);

  const markedUp = applyBulkPriceRule(1000, {
    mode: 'fixed',
    direction: 'increase',
    value: 245,
    rounding: 'nearest_10',
  });
  assert.equal(markedUp, 1250);

  const floorGuard = applyBulkPriceRule(100, {
    mode: 'fixed',
    direction: 'decrease',
    value: 500,
    rounding: 'none',
  });
  assert.equal(floorGuard, 1);
});

test('slugifyHandle and validateProductInput enforce clean inputs', () => {
  assert.equal(slugifyHandle('Kumkumadi Saffron Elixir (30ml)'), 'kumkumadi-saffron-elixir-30ml');

  const errors = validateProductInput({
    title: '',
    sku: '',
    category: '',
    price: 0,
    stock: -5,
  });
  assert.equal(errors.length, 5);

  const valid = validateProductInput({
    title: 'Kannauj Rosewater Mist',
    sku: 'KCB-ROS-02',
    category: 'Tonics & Mists',
    price: 899,
    compareAtPrice: 1099,
    costPerItem: 310,
    stock: 42,
  });
  assert.equal(valid.length, 0);
});
