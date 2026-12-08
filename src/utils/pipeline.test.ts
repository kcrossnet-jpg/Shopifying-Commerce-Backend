import test from 'node:test';
import assert from 'node:assert/strict';
import {
  Constant,
  Field,
  and,
  avg,
  count,
  createPipelineDb,
  eq,
  exists,
  gt,
  like,
  logicalMin,
  lt,
  min,
  runDeclarativePipeline,
  sum,
  toUppercase,
} from './pipeline';

const SAMPLE_ORDERS: Array<Record<string, unknown>> = [
  {
    id: 'ord_1',
    orderNumber: 'BF-477144',
    customerName: 'yohirib',
    city: 'Pune',
    paymentMethod: 'COD',
    status: 'paid',
    totalAmount: 5605,
    compareAtAmount: 6200,
    placedYear: 2026,
  },
  {
    id: 'ord_2',
    orderNumber: 'KC-1002',
    customerName: 'Riya Sharma',
    city: 'Mumbai',
    paymentMethod: 'UPI',
    status: 'shipped',
    totalAmount: 2499,
    compareAtAmount: 2999,
    placedYear: 2026,
  },
  {
    id: 'ord_3',
    orderNumber: 'KC-1003',
    customerName: 'Kavya Nair',
    city: 'pune',
    paymentMethod: 'UPI',
    status: 'paid',
    totalAmount: 3200,
    compareAtAmount: 2800,
    placedYear: 2025,
  },
  {
    id: 'ord_4',
    orderNumber: 'KC-1004',
    customerName: 'Ananya',
    city: '',
    paymentMethod: 'ONLINE',
    status: 'pending_payment',
    totalAmount: 899,
    compareAtAmount: 1099,
    placedYear: 2024,
  },
];

test('Pipeline stages: collection, database, documents, where, sort, limit', async () => {
  const db = createPipelineDb({
    orders: SAMPLE_ORDERS,
    products: [{ id: 'p_1', title: 'Glow Serum', price: 1899 }],
  });

  // Where with chained predicates and implicit Field / Constant
  const chained = await db
    .pipeline()
    .collection('orders')
    .where(eq('paymentMethod', 'UPI'))
    .where(lt('totalAmount', 3000))
    .execute();
  assert.equal(chained.results.length, 1);
  assert.equal(chained.results[0].data().orderNumber, 'KC-1002');

  // Explicit Field.of + Constant.of + and()
  const explicit = await db
    .pipeline()
    .collection('orders')
    .where(
      and(
        eq(Field.of('status'), Constant.of('paid')),
        gt(Field.of('totalAmount'), Constant.of(4000))
      )
    )
    .execute();
  assert.equal(explicit.results.length, 1);
  assert.equal(explicit.results[0].data().orderNumber, 'BF-477144');

  // Batch documents read
  const docs = await db
    .pipeline()
    .documents(db.collection('orders').doc('ord_1'), db.collection('orders').doc('ord_4'))
    .execute();
  assert.equal(docs.results.length, 2);

  // Full database scan
  const allDb = await db.pipeline().database().execute();
  assert.equal(allDb.results.length, 5);

  // Sort descending + limit after sort
  const topTwo = await db
    .pipeline()
    .collection('orders')
    .sort(Field.of('totalAmount').descending())
    .limit(2)
    .execute();
  assert.deepEqual(
    topTwo.results.map((r) => r.data().orderNumber),
    ['BF-477144', 'KC-1003']
  );
});

test('Pipeline index-style like + exists + select, distinct, scalar and aggregate functions', async () => {
  const db = createPipelineDb({ orders: SAMPLE_ORDERS });

  // Index-density style: like + exists + select
  const matched = await db
    .pipeline()
    .collection('orders')
    .where(like(Field.of('customerName'), '%sharma%'))
    .where(exists('orderNumber'))
    .where(exists('city'))
    .select('orderNumber', 'customerName')
    .execute();
  assert.equal(matched.results.length, 1);
  assert.deepEqual(matched.results[0].data(), {
    orderNumber: 'KC-1002',
    customerName: 'Riya Sharma',
  });

  // Distinct with toUppercase
  const distinctCities = await db
    .pipeline()
    .collection('orders')
    .where(exists('city'))
    .distinct(toUppercase(Field.of('city')).as('city'), Field.of('paymentMethod'))
    .sort(Field.of('city').ascending())
    .execute();
  assert.equal(distinctCities.results.length, 3);
  assert.deepEqual(
    distinctCities.results.map((r) => r.data()),
    [
      { city: 'MUMBAI', paymentMethod: 'UPI' },
      { city: 'PUNE', paymentMethod: 'COD' },
      { city: 'PUNE', paymentMethod: 'UPI' },
    ]
  );

  // Scalar function: logicalMin
  const scalarRes = await db
    .pipeline()
    .collection('orders')
    .select(
      Field.of('orderNumber'),
      logicalMin(Field.of('totalAmount'), Field.of('compareAtAmount')).as('effective_min')
    )
    .limit(3)
    .execute();
  assert.equal(scalarRes.results[0].data().effective_min, 5605);
  assert.equal(scalarRes.results[2].data().effective_min, 2800);

  // Aggregate without groups: min
  const overallMin = await db
    .pipeline()
    .collection('orders')
    .aggregate(min(Field.of('totalAmount')))
    .execute();
  assert.equal(overallMin.results[0].data().min_totalAmount, 899);

  // Aggregate with groups: avg, sum, count
  const grouped = await db
    .pipeline()
    .collection('orders')
    .aggregate({
      accumulators: [
        count().as('order_count'),
        avg('totalAmount').as('avg_total'),
        sum('totalAmount').as('revenue'),
      ],
      groups: ['paymentMethod'],
    })
    .sort(Field.of('revenue').descending())
    .execute();
  assert.equal(grouped.results.length, 3);
  assert.deepEqual(grouped.results[0].data(), {
    paymentMethod: 'UPI',
    order_count: 2,
    avg_total: 2849.5,
    revenue: 5699,
  });
});

test('runDeclarativePipeline executes JSON pipeline specs cleanly', () => {
  const res = runDeclarativePipeline(
    { orders: SAMPLE_ORDERS },
    {
      collection: 'orders',
      filters: [{ field: 'totalAmount', op: 'gt', value: 1000 }],
      aggregate: {
        groups: ['status'],
        accumulators: [
          { fn: 'count', as: 'orders' },
          { fn: 'sum', field: 'totalAmount', as: 'revenue' },
        ],
      },
      sort: [{ field: 'revenue', direction: 'desc' }],
    }
  );
  assert.equal(res.totalInputRecords, 4);
  assert.equal(res.results.length, 2);
  assert.equal(res.results[0].status, 'paid');
  assert.equal(res.results[0].orders, 2);
  assert.equal(res.results[0].revenue, 8805);
});
