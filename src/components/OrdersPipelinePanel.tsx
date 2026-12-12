import React, { useCallback, useEffect, useState } from 'react';
import { Cloud, Play, Sparkles, Terminal } from 'lucide-react';
import type { User } from 'firebase/auth';
import type { OrderRecord } from '../types/store';
import { formatINR } from '../utils/pricing';
import { executeCloudFirestorePipeline } from '../firebase';
import {
  runDeclarativePipeline,
  type DeclarativePipelineRequest,
  type DeclarativePipelineResponse,
} from '../utils/pipeline';

type PipelinePresetId = 'payment' | 'status' | 'cities' | 'filter';
type PipelineEngineMode = 'local' | 'firestore';

interface OrdersPipelinePanelProps {
  orders: OrderRecord[];
  firebaseUser?: User | null;
}

const PRESET_LABELS: Array<{ id: PipelinePresetId; label: string }> = [
  { id: 'payment', label: 'Aggregate by Payment' },
  { id: 'status', label: 'Aggregate by Status' },
  { id: 'cities', label: 'Distinct Cities' },
  { id: 'filter', label: 'Where + Sort + Limit' },
];

export const OrdersPipelinePanel: React.FC<OrdersPipelinePanelProps> = ({
  orders,
  firebaseUser = null,
}) => {
  const [engineMode, setEngineMode] = useState<PipelineEngineMode>('local');
  const [preset, setPreset] = useState<PipelinePresetId>('payment');
  const [minAmount, setMinAmount] = useState('0');
  const [customerPattern, setCustomerPattern] = useState('');
  const [limitCount, setLimitCount] = useState('10');
  const [running, setRunning] = useState(false);
  const [response, setResponse] = useState<DeclarativePipelineResponse | null>(
    null
  );
  const [error, setError] = useState<string | null>(null);

  const buildSpec = useCallback((): {
    spec: DeclarativePipelineRequest;
    codeSnippet: string;
  } => {
    if (preset === 'payment') {
      return {
        spec: {
          collection: 'orders',
          aggregate: {
            groups: ['paymentMethod'],
            accumulators: [
              { fn: 'count', as: 'orders' },
              { fn: 'avg', field: 'totalAmount', as: 'avg_total' },
              { fn: 'sum', field: 'totalAmount', as: 'revenue' },
            ],
          },
          sort: [{ field: 'revenue', direction: 'desc' }],
        },
        codeSnippet:
          `await db.pipeline()\n` +
          `  .collection("orders")\n` +
          `  .aggregate({\n` +
          `    accumulators: [count().as("orders"), avg("totalAmount").as("avg_total"), sum("totalAmount").as("revenue")],\n` +
          `    groups: ["paymentMethod"]\n` +
          `  })\n` +
          `  .sort(Field.of("revenue").descending())\n` +
          `  .execute()`,
      };
    }

    if (preset === 'status') {
      return {
        spec: {
          collection: 'orders',
          aggregate: {
            groups: ['status'],
            accumulators: [
              { fn: 'count', as: 'orders' },
              { fn: 'min', field: 'totalAmount', as: 'min_total' },
              { fn: 'sum', field: 'totalAmount', as: 'revenue' },
            ],
          },
          sort: [{ field: 'orders', direction: 'desc' }],
        },
        codeSnippet:
          `await db.pipeline()\n` +
          `  .collection("orders")\n` +
          `  .aggregate({\n` +
          `    accumulators: [count().as("orders"), min("totalAmount").as("min_total"), sum("totalAmount").as("revenue")],\n` +
          `    groups: ["status"]\n` +
          `  })\n` +
          `  .sort(Field.of("orders").descending())\n` +
          `  .execute()`,
      };
    }

    if (preset === 'cities') {
      return {
        spec: {
          collection: 'orders',
          filters: [{ field: 'city', op: 'exists' }],
          distinct: [
            { field: 'city', uppercase: true, as: 'city' },
            { field: 'paymentMethod', as: 'paymentMethod' },
          ],
          sort: [{ field: 'city', direction: 'asc' }],
        },
        codeSnippet:
          `await db.pipeline()\n` +
          `  .collection("orders")\n` +
          `  .where(exists("city"))\n` +
          `  .distinct(toUppercase(Field.of("city")).as("city"), Field.of("paymentMethod"))\n` +
          `  .sort(Field.of("city").ascending())\n` +
          `  .execute()`,
      };
    }

    const minVal = Math.max(0, Number(minAmount) || 0);
    const limVal = Math.max(1, Math.min(100, Number(limitCount) || 10));
    const trimmedPattern = customerPattern.trim();
    const filters: DeclarativePipelineRequest['filters'] = [
      { field: 'totalAmount', op: 'gte', value: minVal },
      { field: 'orderNumber', op: 'exists' },
    ];
    if (trimmedPattern) {
      filters.push({
        field: 'customerName',
        op: 'like',
        value: `%${trimmedPattern}%`,
      });
    }

    return {
      spec: {
        collection: 'orders',
        filters,
        select: ['orderNumber', 'customerName', 'paymentMethod', 'status', 'totalAmount'],
        sort: [{ field: 'totalAmount', direction: 'desc' }],
        limit: limVal,
      },
      codeSnippet:
        `await db.pipeline()\n` +
        `  .collection("orders")\n` +
        `  .where(gte("totalAmount", ${minVal}))\n` +
        (trimmedPattern
          ? `  .where(like(Field.of("customerName"), "%${trimmedPattern}%"))\n`
          : '') +
        `  .where(exists("orderNumber"))\n` +
        `  .select("orderNumber", "customerName", "paymentMethod", "status", "totalAmount")\n` +
        `  .sort(Field.of("totalAmount").descending())\n` +
        `  .limit(${limVal})\n` +
        `  .execute()`,
    };
  }, [preset, minAmount, customerPattern, limitCount]);

  const executePipeline = useCallback(async () => {
    const { spec } = buildSpec();
    setRunning(true);
    setError(null);
    try {
      if (engineMode === 'firestore') {
        if (!firebaseUser) {
          setError('Sign in with Google Workspace first to run Cloud Firestore Pipelines.');
          setResponse(null);
          return;
        }
        const json = await executeCloudFirestorePipeline(firebaseUser, spec);
        setResponse(json);
        return;
      }

      const res = await fetch('/api/pipeline/execute', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(spec),
      });
      if (!res.ok) {
        throw new Error(`Pipeline query failed (HTTP ${res.status}).`);
      }
      const json = (await res.json()) as DeclarativePipelineResponse;
      setResponse(json);
    } catch (err) {
      if (engineMode === 'firestore') {
        setError(
          err instanceof Error
            ? err.message
            : 'Cloud Firestore pipeline execution failed.'
        );
        setResponse(null);
      } else {
        const fallback = runDeclarativePipeline(
          { orders: orders as unknown as Array<Record<string, unknown>> },
          spec
        );
        setResponse(fallback);
      }
    } finally {
      setRunning(false);
    }
  }, [buildSpec, engineMode, firebaseUser, orders]);

  useEffect(() => {
    executePipeline();
  }, [executePipeline]);

  const { codeSnippet } = buildSpec();
  const rows = response?.results || [];
  const columns = rows.length > 0 ? Object.keys(rows[0]) : [];

  return (
    <section
      aria-label="Orders Pipeline Analytics"
      className="bg-white border border-stone-200 rounded-lg p-5 space-y-4"
    >
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2">
          <Sparkles className="w-4 h-4 text-rose-900 shrink-0" />
          <div>
            <h3 className="text-sm font-semibold text-zinc-900">
              Orders Pipeline Stage Engine
            </h3>
            <p className="text-xs text-stone-500">
              Run composable collection, where, distinct, aggregate, sort, and limit stages on live orders
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="flex items-center gap-1 p-1 bg-stone-100 rounded-lg">
            <button
              type="button"
              onClick={() => setEngineMode('local')}
              className={`px-2.5 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                engineMode === 'local'
                  ? 'bg-white text-zinc-900 shadow-sm'
                  : 'text-stone-600 hover:text-zinc-900'
              }`}
            >
              Local Store
            </button>
            <button
              type="button"
              onClick={() => setEngineMode('firestore')}
              className={`inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                engineMode === 'firestore'
                  ? 'bg-white text-zinc-900 shadow-sm'
                  : 'text-stone-600 hover:text-zinc-900'
              }`}
            >
              <Cloud className="w-3.5 h-3.5 text-rose-900" />
              <span>Cloud Firestore</span>
            </button>
          </div>

          <div className="flex flex-wrap items-center gap-1 p-1 bg-stone-100 rounded-lg">
            {PRESET_LABELS.map((item) => (
              <button
                key={item.id}
                type="button"
                onClick={() => setPreset(item.id)}
                className={`px-2.5 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                  preset === item.id
                    ? 'bg-white text-zinc-900 shadow-sm'
                    : 'text-stone-600 hover:text-zinc-900'
                }`}
              >
                {item.label}
              </button>
            ))}
          </div>
        </div>
      </div>

      {preset === 'filter' && (
        <div className="grid grid-cols-1 sm:grid-cols-4 gap-3 items-end bg-stone-50 border border-stone-200 rounded-lg p-3">
          <div>
            <label
              htmlFor="pipeline-min-total"
              className="block text-[11px] font-medium text-stone-600 mb-1"
            >
              Minimum Total (₹)
            </label>
            <input
              id="pipeline-min-total"
              type="number"
              min={0}
              value={minAmount}
              onChange={(e) => setMinAmount(e.target.value)}
              className="w-full h-8 px-2.5 text-xs font-mono bg-white border border-stone-200 rounded-md"
            />
          </div>
          <div>
            <label
              htmlFor="pipeline-customer-like"
              className="block text-[11px] font-medium text-stone-600 mb-1"
            >
              Customer Name (`like`)
            </label>
            <input
              id="pipeline-customer-like"
              type="text"
              value={customerPattern}
              onChange={(e) => setCustomerPattern(e.target.value)}
              placeholder="e.g. yohirib or sharma"
              className="w-full h-8 px-2.5 text-xs bg-white border border-stone-200 rounded-md"
            />
          </div>
          <div>
            <label
              htmlFor="pipeline-limit"
              className="block text-[11px] font-medium text-stone-600 mb-1"
            >
              Limit
            </label>
            <input
              id="pipeline-limit"
              type="number"
              min={1}
              max={100}
              value={limitCount}
              onChange={(e) => setLimitCount(e.target.value)}
              className="w-full h-8 px-2.5 text-xs font-mono bg-white border border-stone-200 rounded-md"
            />
          </div>
          <button
            type="button"
            disabled={running}
            onClick={executePipeline}
            className="h-8 px-3 text-xs font-medium text-white bg-rose-900 hover:bg-rose-950 rounded-md inline-flex items-center justify-center gap-1.5 disabled:opacity-50"
          >
            <Play className="w-3 h-3" />
            <span>{running ? 'Running...' : 'Run Pipeline'}</span>
          </button>
        </div>
      )}

      {error && (
        <div
          role="alert"
          className="p-2.5 bg-red-50 border border-red-200 rounded-md text-xs text-red-800"
        >
          {error}
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-[1.1fr_1.4fr] gap-4">
        <div className="bg-zinc-900 text-stone-100 rounded-lg p-3.5 font-mono text-[11px] leading-relaxed overflow-x-auto">
          <div className="flex items-center justify-between text-stone-400 pb-2 mb-2 border-b border-zinc-800">
            <span className="inline-flex items-center gap-1.5">
              <Terminal className="w-3.5 h-3.5" />
              <span>Pipeline Query</span>
            </span>
            {response && (
              <span>
                {response.stageCount} stages · {response.totalInputRecords} input docs
              </span>
            )}
          </div>
          <pre className="whitespace-pre-wrap break-words">{codeSnippet}</pre>
        </div>

        <div className="border border-stone-200 rounded-lg overflow-hidden">
          {rows.length === 0 ? (
            <div className="p-6 text-center text-xs text-stone-500">
              No pipeline output rows match the current stages.
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="bg-stone-50 border-b border-stone-200 text-[11px] uppercase tracking-wider text-stone-500">
                    {columns.map((col) => (
                      <th key={col} className="py-2 px-3 font-semibold">
                        {col}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody className="divide-y divide-stone-100">
                  {rows.map((row, idx) => (
                    <tr key={idx} className="hover:bg-stone-50/70">
                      {columns.map((col) => {
                        const raw = row[col];
                        const isCurrency =
                          col === 'revenue' ||
                          col === 'avg_total' ||
                          col === 'min_total' ||
                          col === 'totalAmount';
                        return (
                          <td
                            key={col}
                            className="py-2 px-3 font-mono tabular-nums text-zinc-800 whitespace-nowrap"
                          >
                            {isCurrency && typeof raw === 'number'
                              ? formatINR(raw)
                              : String(raw ?? '—')}
                          </td>
                        );
                      })}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </div>
    </section>
  );
};
