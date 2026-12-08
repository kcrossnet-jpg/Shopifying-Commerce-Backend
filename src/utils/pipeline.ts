export type PrimitiveOrNull = string | number | boolean | null | undefined;

export type ExpressionValue =
  | FieldRef
  | ConstantRef
  | UnaryExpression
  | BinaryExpression
  | MultiArgExpression
  | string
  | number
  | boolean
  | null;

export interface AliasedExpression {
  kind: 'aliased';
  alias: string;
  expr: ExpressionNode | AggregateAccumulator;
}

export interface SortDirectionSpec {
  kind: 'sort';
  field: string;
  direction: 'asc' | 'desc';
}

export class FieldRef {
  readonly kind = 'field' as const;
  constructor(public readonly path: string) {}

  ascending(): SortDirectionSpec {
    return { kind: 'sort', field: this.path, direction: 'asc' };
  }

  descending(): SortDirectionSpec {
    return { kind: 'sort', field: this.path, direction: 'desc' };
  }

  as(alias: string): AliasedExpression {
    return { kind: 'aliased', alias, expr: this };
  }
}

export class ConstantRef {
  readonly kind = 'constant' as const;
  constructor(public readonly value: PrimitiveOrNull) {}
}

export interface UnaryExpression {
  kind: 'unary';
  op: 'exists' | 'not' | 'toUppercase' | 'toLowercase';
  arg: ExpressionValue;
  as(alias: string): AliasedExpression;
}

export interface BinaryExpression {
  kind: 'binary';
  op: 'eq' | 'ne' | 'lt' | 'lte' | 'gt' | 'gte' | 'like';
  left: ExpressionValue;
  right: ExpressionValue;
  as(alias: string): AliasedExpression;
}

export interface MultiArgExpression {
  kind: 'multi';
  op: 'and' | 'or' | 'logicalMin' | 'logicalMax';
  args: ExpressionValue[];
  as(alias: string): AliasedExpression;
}

export type ExpressionNode =
  | FieldRef
  | ConstantRef
  | UnaryExpression
  | BinaryExpression
  | MultiArgExpression;

export interface AggregateAccumulator {
  kind: 'accumulator';
  fn: 'avg' | 'min' | 'max' | 'sum' | 'count';
  field?: ExpressionValue;
  alias?: string;
  as(alias: string): AggregateAccumulator;
}

function attachAlias<T extends { kind: string }>(node: T): T & { as(alias: string): AliasedExpression } {
  return {
    ...node,
    as(alias: string): AliasedExpression {
      return { kind: 'aliased', alias, expr: this as unknown as ExpressionNode };
    },
  };
}

export const Field = {
  of(path: string): FieldRef {
    return new FieldRef(path);
  },
};

export const Constant = {
  of(value: PrimitiveOrNull): ConstantRef {
    return new ConstantRef(value);
  },
};

export function eq(left: string | ExpressionValue, right: ExpressionValue): BinaryExpression {
  return attachAlias({
    kind: 'binary',
    op: 'eq',
    left: typeof left === 'string' ? Field.of(left) : left,
    right: typeof right === 'string' || typeof right === 'number' || typeof right === 'boolean' || right === null
      ? Constant.of(right)
      : right,
  });
}

export function ne(left: string | ExpressionValue, right: ExpressionValue): BinaryExpression {
  return attachAlias({
    kind: 'binary',
    op: 'ne',
    left: typeof left === 'string' ? Field.of(left) : left,
    right: typeof right === 'string' || typeof right === 'number' || typeof right === 'boolean' || right === null
      ? Constant.of(right)
      : right,
  });
}

export function lt(left: string | ExpressionValue, right: ExpressionValue): BinaryExpression {
  return attachAlias({
    kind: 'binary',
    op: 'lt',
    left: typeof left === 'string' ? Field.of(left) : left,
    right: typeof right === 'string' || typeof right === 'number' || typeof right === 'boolean' || right === null
      ? Constant.of(right)
      : right,
  });
}

export function lte(left: string | ExpressionValue, right: ExpressionValue): BinaryExpression {
  return attachAlias({
    kind: 'binary',
    op: 'lte',
    left: typeof left === 'string' ? Field.of(left) : left,
    right: typeof right === 'string' || typeof right === 'number' || typeof right === 'boolean' || right === null
      ? Constant.of(right)
      : right,
  });
}

export function gt(left: string | ExpressionValue, right: ExpressionValue): BinaryExpression {
  return attachAlias({
    kind: 'binary',
    op: 'gt',
    left: typeof left === 'string' ? Field.of(left) : left,
    right: typeof right === 'string' || typeof right === 'number' || typeof right === 'boolean' || right === null
      ? Constant.of(right)
      : right,
  });
}

export function gte(left: string | ExpressionValue, right: ExpressionValue): BinaryExpression {
  return attachAlias({
    kind: 'binary',
    op: 'gte',
    left: typeof left === 'string' ? Field.of(left) : left,
    right: typeof right === 'string' || typeof right === 'number' || typeof right === 'boolean' || right === null
      ? Constant.of(right)
      : right,
  });
}

export function like(left: string | ExpressionValue, pattern: string | ExpressionValue): BinaryExpression {
  return attachAlias({
    kind: 'binary',
    op: 'like',
    left: typeof left === 'string' ? Field.of(left) : left,
    right: typeof pattern === 'string' ? Constant.of(pattern) : pattern,
  });
}

export function exists(field: string | ExpressionValue): UnaryExpression {
  return attachAlias({
    kind: 'unary',
    op: 'exists',
    arg: typeof field === 'string' ? Field.of(field) : field,
  });
}

export function not(expr: ExpressionValue): UnaryExpression {
  return attachAlias({
    kind: 'unary',
    op: 'not',
    arg: expr,
  });
}

export function toUppercase(field: string | ExpressionValue): UnaryExpression {
  return attachAlias({
    kind: 'unary',
    op: 'toUppercase',
    arg: typeof field === 'string' ? Field.of(field) : field,
  });
}

export function toLowercase(field: string | ExpressionValue): UnaryExpression {
  return attachAlias({
    kind: 'unary',
    op: 'toLowercase',
    arg: typeof field === 'string' ? Field.of(field) : field,
  });
}

export function and(...args: ExpressionValue[]): MultiArgExpression {
  return attachAlias({ kind: 'multi', op: 'and', args });
}

export function or(...args: ExpressionValue[]): MultiArgExpression {
  return attachAlias({ kind: 'multi', op: 'or', args });
}

export function logicalMin(...args: Array<string | ExpressionValue>): MultiArgExpression {
  return attachAlias({
    kind: 'multi',
    op: 'logicalMin',
    args: args.map((a) => (typeof a === 'string' ? Field.of(a) : a)),
  });
}

export function logicalMax(...args: Array<string | ExpressionValue>): MultiArgExpression {
  return attachAlias({
    kind: 'multi',
    op: 'logicalMax',
    args: args.map((a) => (typeof a === 'string' ? Field.of(a) : a)),
  });
}

function getDefaultFieldLabel(field?: string | ExpressionValue): string {
  if (typeof field === 'string') return field;
  if (field && typeof field === 'object' && 'kind' in field && field.kind === 'field') {
    return field.path;
  }
  return 'value';
}

function makeAccumulator(
  fn: AggregateAccumulator['fn'],
  field?: string | ExpressionValue,
  alias?: string
): AggregateAccumulator {
  const normalizedField =
    typeof field === 'string' ? Field.of(field) : field;
  return {
    kind: 'accumulator',
    fn,
    field: normalizedField,
    alias,
    as(nextAlias: string) {
      return makeAccumulator(fn, normalizedField, nextAlias);
    },
  };
}

export function avg(field: string | ExpressionValue): AggregateAccumulator {
  return makeAccumulator('avg', field, `avg_${getDefaultFieldLabel(field)}`);
}

export function min(field: string | ExpressionValue): AggregateAccumulator {
  return makeAccumulator('min', field, `min_${getDefaultFieldLabel(field)}`);
}

export function max(field: string | ExpressionValue): AggregateAccumulator {
  return makeAccumulator('max', field, `max_${getDefaultFieldLabel(field)}`);
}

export function sum(field: string | ExpressionValue): AggregateAccumulator {
  return makeAccumulator('sum', field, `sum_${getDefaultFieldLabel(field)}`);
}

export function count(field?: string | ExpressionValue): AggregateAccumulator {
  return makeAccumulator('count', field, 'count');
}

function getByPath(record: Record<string, unknown>, dotPath: string): unknown {
  if (!dotPath) return undefined;
  if (Object.prototype.hasOwnProperty.call(record, dotPath)) {
    return record[dotPath];
  }
  const segments = dotPath.split('.');
  let current: unknown = record;
  for (const seg of segments) {
    if (current === null || current === undefined || typeof current !== 'object') {
      return undefined;
    }
    current = (current as Record<string, unknown>)[seg];
  }
  return current;
}

function sqlLikeToRegex(pattern: string): RegExp {
  let regexStr = '^';
  for (let i = 0; i < pattern.length; i += 1) {
    const ch = pattern[i];
    if (ch === '%') regexStr += '.*';
    else if (ch === '_') regexStr += '.';
    else regexStr += ch.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  }
  regexStr += '$';
  return new RegExp(regexStr, 'i');
}

export function evaluateExpression(
  record: Record<string, unknown>,
  expr: ExpressionValue
): unknown {
  if (expr === null || expr === undefined) return expr;
  if (typeof expr === 'string' || typeof expr === 'number' || typeof expr === 'boolean') {
    return expr;
  }
  if (expr instanceof FieldRef) {
    return getByPath(record, expr.path);
  }
  if (expr instanceof ConstantRef) {
    return expr.value;
  }
  if (typeof expr === 'object' && expr.kind === 'unary') {
    if (expr.op === 'exists') {
      const val = evaluateExpression(record, expr.arg);
      if (val === null || val === undefined) return false;
      if (typeof val === 'string') return val.trim().length > 0 && val.trim() !== '—';
      return true;
    }
    if (expr.op === 'not') {
      return !Boolean(evaluateExpression(record, expr.arg));
    }
    if (expr.op === 'toUppercase') {
      const val = evaluateExpression(record, expr.arg);
      return val === null || val === undefined ? '' : String(val).toUpperCase();
    }
    if (expr.op === 'toLowercase') {
      const val = evaluateExpression(record, expr.arg);
      return val === null || val === undefined ? '' : String(val).toLowerCase();
    }
  }
  if (typeof expr === 'object' && expr.kind === 'binary') {
    const leftVal = evaluateExpression(record, expr.left);
    const rightVal = evaluateExpression(record, expr.right);
    switch (expr.op) {
      case 'eq':
        return leftVal === rightVal;
      case 'ne':
        return leftVal !== rightVal;
      case 'lt':
        return Number(leftVal) < Number(rightVal);
      case 'lte':
        return Number(leftVal) <= Number(rightVal);
      case 'gt':
        return Number(leftVal) > Number(rightVal);
      case 'gte':
        return Number(leftVal) >= Number(rightVal);
      case 'like': {
        if (leftVal === null || leftVal === undefined) return false;
        const pattern = String(rightVal ?? '');
        return sqlLikeToRegex(pattern).test(String(leftVal));
      }
    }
  }
  if (typeof expr === 'object' && expr.kind === 'multi') {
    if (expr.op === 'and') {
      return expr.args.every((arg) => Boolean(evaluateExpression(record, arg)));
    }
    if (expr.op === 'or') {
      return expr.args.some((arg) => Boolean(evaluateExpression(record, arg)));
    }
    if (expr.op === 'logicalMin' || expr.op === 'logicalMax') {
      const nums = expr.args
        .map((arg) => Number(evaluateExpression(record, arg)))
        .filter((n) => Number.isFinite(n));
      if (nums.length === 0) return null;
      return expr.op === 'logicalMin' ? Math.min(...nums) : Math.max(...nums);
    }
  }
  return undefined;
}

export interface PipelineDocumentRef {
  kind: 'docRef';
  collection: string;
  id: string;
}

export interface PipelineResultItem<T = Record<string, unknown>> {
  id: string | null;
  collection: string;
  data: () => T;
}

export interface PipelineExecutionResponse<T = Record<string, unknown>> {
  results: Array<PipelineResultItem<T>>;
  executionTimeMs: number;
  stageCount: number;
  totalInputRecords: number;
}

export type AggregateStageInput =
  | AggregateAccumulator
  | {
      accumulators: AggregateAccumulator[];
      groups?: Array<string | FieldRef | AliasedExpression>;
    };

export type DistinctArg = string | FieldRef | AliasedExpression;
export type SelectArg = string | FieldRef | AliasedExpression;
export type SortArg = string | FieldRef | SortDirectionSpec;

interface InternalRecord {
  id: string | null;
  collection: string;
  data: Record<string, unknown>;
}

type StageOp =
  | { type: 'where'; predicate: ExpressionValue }
  | { type: 'select'; projections: SelectArg[] }
  | { type: 'distinct'; fields: DistinctArg[] }
  | { type: 'aggregate'; config: AggregateStageInput }
  | { type: 'sort'; specs: SortArg[] }
  | { type: 'limit'; count: number }
  | { type: 'offset'; count: number };

function resolveProjectionName(arg: SelectArg | DistinctArg): string {
  if (typeof arg === 'string') return arg;
  if (arg instanceof FieldRef) return arg.path;
  return arg.alias;
}

function resolveProjectionValue(
  record: Record<string, unknown>,
  arg: SelectArg | DistinctArg
): unknown {
  if (typeof arg === 'string') return getByPath(record, arg);
  if (arg instanceof FieldRef) return getByPath(record, arg.path);
  return evaluateExpression(record, arg.expr as ExpressionValue);
}

function computeAccumulator(
  rows: InternalRecord[],
  acc: AggregateAccumulator
): number | null {
  const fieldExpr = acc.field;
  if (acc.fn === 'count') {
    if (fieldExpr === undefined) return rows.length;
    return rows.filter((r) => {
      const val = evaluateExpression(r.data, fieldExpr);
      return val !== null && val !== undefined;
    }).length;
  }

  if (fieldExpr === undefined) return null;
  const values = rows
    .map((r) => Number(evaluateExpression(r.data, fieldExpr)))
    .filter((n) => Number.isFinite(n));

  if (values.length === 0) return null;

  switch (acc.fn) {
    case 'sum':
      return Number(values.reduce((s, v) => s + v, 0).toFixed(2));
    case 'avg':
      return Number((values.reduce((s, v) => s + v, 0) / values.length).toFixed(2));
    case 'min':
      return Math.min(...values);
    case 'max':
      return Math.max(...values);
  }
}

export class PipelineQuery {
  private sourceRecords: InternalRecord[] = [];
  private stages: StageOp[] = [];

  constructor(
    private readonly collections: Record<string, Array<Record<string, unknown>>>
  ) {}

  collection(path: string): this {
    const clean = path.split('/').filter(Boolean).pop() || path;
    const rows = this.collections[clean] || [];
    this.sourceRecords = rows.map((row, idx) => ({
      id: typeof row.id === 'string' ? row.id : `${clean}_${idx}`,
      collection: clean,
      data: row,
    }));
    return this;
  }

  collectionGroup(name: string): this {
    return this.collection(name);
  }

  database(): this {
    const all: InternalRecord[] = [];
    for (const [colName, rows] of Object.entries(this.collections)) {
      rows.forEach((row, idx) => {
        all.push({
          id: typeof row.id === 'string' ? row.id : `${colName}_${idx}`,
          collection: colName,
          data: row,
        });
      });
    }
    this.sourceRecords = all;
    return this;
  }

  documents(...refs: PipelineDocumentRef[]): this {
    const picked: InternalRecord[] = [];
    for (const ref of refs) {
      const rows = this.collections[ref.collection] || [];
      const found = rows.find((r) => String(r.id) === ref.id);
      if (found) {
        picked.push({ id: ref.id, collection: ref.collection, data: found });
      }
    }
    this.sourceRecords = picked;
    return this;
  }

  where(predicate: ExpressionValue): this {
    this.stages.push({ type: 'where', predicate });
    return this;
  }

  select(...projections: SelectArg[]): this {
    this.stages.push({ type: 'select', projections });
    return this;
  }

  distinct(...fields: DistinctArg[]): this {
    this.stages.push({ type: 'distinct', fields });
    return this;
  }

  aggregate(config: AggregateStageInput): this {
    this.stages.push({ type: 'aggregate', config });
    return this;
  }

  sort(...specs: SortArg[]): this {
    this.stages.push({ type: 'sort', specs });
    return this;
  }

  limit(countVal: number): this {
    this.stages.push({ type: 'limit', count: Math.max(0, Math.floor(countVal)) });
    return this;
  }

  offset(countVal: number): this {
    this.stages.push({ type: 'offset', count: Math.max(0, Math.floor(countVal)) });
    return this;
  }

  async execute<T = Record<string, unknown>>(): Promise<PipelineExecutionResponse<T>> {
    return Promise.resolve(this.executeSync<T>());
  }

  executeSync<T = Record<string, unknown>>(): PipelineExecutionResponse<T> {
    const started = Date.now();
    const totalInputRecords = this.sourceRecords.length;
    let current: InternalRecord[] = [...this.sourceRecords];

    for (const stage of this.stages) {
      switch (stage.type) {
        case 'where': {
          current = current.filter((item) =>
            Boolean(evaluateExpression(item.data, stage.predicate))
          );
          break;
        }
        case 'select': {
          current = current.map((item) => {
            const nextObj: Record<string, unknown> = {};
            for (const proj of stage.projections) {
              const key = resolveProjectionName(proj);
              nextObj[key] = resolveProjectionValue(item.data, proj);
            }
            return { id: item.id, collection: item.collection, data: nextObj };
          });
          break;
        }
        case 'distinct': {
          const seen = new Set<string>();
          const unique: InternalRecord[] = [];
          for (const item of current) {
            const projected: Record<string, unknown> = {};
            for (const field of stage.fields) {
              const key = resolveProjectionName(field);
              projected[key] = resolveProjectionValue(item.data, field);
            }
            const sig = JSON.stringify(projected);
            if (!seen.has(sig)) {
              seen.add(sig);
              unique.push({ id: item.id, collection: item.collection, data: projected });
            }
          }
          current = unique;
          break;
        }
        case 'aggregate': {
          const isSingle =
            'kind' in stage.config && stage.config.kind === 'accumulator';
          const accumulators = isSingle
            ? [stage.config as AggregateAccumulator]
            : (stage.config as { accumulators: AggregateAccumulator[] }).accumulators;
          const groups = isSingle
            ? []
            : (stage.config as { groups?: DistinctArg[] }).groups || [];

          if (groups.length === 0) {
            const out: Record<string, unknown> = {};
            for (const acc of accumulators) {
              const alias = acc.alias || acc.fn;
              out[alias] = computeAccumulator(current, acc);
            }
            current = [{ id: null, collection: 'aggregate', data: out }];
          } else {
            const bucketMap = new Map<
              string,
              { groupData: Record<string, unknown>; rows: InternalRecord[] }
            >();
            for (const item of current) {
              const groupData: Record<string, unknown> = {};
              for (const g of groups) {
                const key = resolveProjectionName(g);
                const val = resolveProjectionValue(item.data, g);
                groupData[key] = val ?? '—';
              }
              const sig = JSON.stringify(groupData);
              const existing = bucketMap.get(sig);
              if (existing) {
                existing.rows.push(item);
              } else {
                bucketMap.set(sig, { groupData, rows: [item] });
              }
            }

            const aggregated: InternalRecord[] = [];
            for (const { groupData, rows } of bucketMap.values()) {
              const out: Record<string, unknown> = { ...groupData };
              for (const acc of accumulators) {
                const alias = acc.alias || acc.fn;
                out[alias] = computeAccumulator(rows, acc);
              }
              aggregated.push({ id: null, collection: 'aggregate', data: out });
            }
            current = aggregated;
          }
          break;
        }
        case 'sort': {
          const specs = stage.specs.map((s): SortDirectionSpec => {
            if (typeof s === 'string') return { kind: 'sort', field: s, direction: 'asc' };
            if (s instanceof FieldRef) {
              return { kind: 'sort', field: s.path, direction: 'asc' };
            }
            return s;
          });
          current = [...current].sort((a, b) => {
            for (const spec of specs) {
              const av = getByPath(a.data, spec.field);
              const bv = getByPath(b.data, spec.field);
              let cmp = 0;
              if (typeof av === 'number' && typeof bv === 'number') {
                cmp = av - bv;
              } else {
                cmp = String(av ?? '').localeCompare(String(bv ?? ''));
              }
              if (cmp !== 0) {
                return spec.direction === 'desc' ? -cmp : cmp;
              }
            }
            return 0;
          });
          break;
        }
        case 'offset': {
          current = current.slice(stage.count);
          break;
        }
        case 'limit': {
          current = current.slice(0, stage.count);
          break;
        }
      }
    }

    return {
      results: current.map((item) => ({
        id: item.id,
        collection: item.collection,
        data: () => item.data as T,
      })),
      executionTimeMs: Math.max(1, Date.now() - started),
      stageCount: this.stages.length,
      totalInputRecords,
    };
  }
}

export function createPipelineDb(
  collections: Record<string, Array<Record<string, unknown>>>
) {
  return {
    collection(name: string) {
      return {
        doc(id: string): PipelineDocumentRef {
          return { kind: 'docRef', collection: name, id };
        },
      };
    },
    pipeline(): PipelineQuery {
      return new PipelineQuery(collections);
    },
  };
}

export interface DeclarativeFilterRule {
  field: string;
  op: 'eq' | 'ne' | 'lt' | 'lte' | 'gt' | 'gte' | 'like' | 'exists';
  value?: string | number | boolean | null;
}

export interface DeclarativePipelineRequest {
  collection?: 'orders' | 'products' | 'customers' | 'inventoryMovements' | 'all';
  filters?: DeclarativeFilterRule[];
  distinct?: Array<{ field: string; uppercase?: boolean; as?: string }>;
  select?: Array<string | { field: string; as?: string }>;
  aggregate?: {
    groups?: string[];
    accumulators: Array<{
      fn: 'avg' | 'min' | 'max' | 'sum' | 'count';
      field?: string;
      as: string;
    }>;
  };
  sort?: Array<{ field: string; direction: 'asc' | 'desc' }>;
  limit?: number;
}

export interface DeclarativePipelineResponse {
  results: Array<Record<string, unknown>>;
  executionTimeMs: number;
  stageCount: number;
  totalInputRecords: number;
}

export function runDeclarativePipeline(
  collections: Record<string, Array<Record<string, unknown>>>,
  spec: DeclarativePipelineRequest
): DeclarativePipelineResponse {
  const db = createPipelineDb(collections);
  const pipeline = db.pipeline();

  if (spec.collection === 'all') {
    pipeline.database();
  } else {
    pipeline.collection(spec.collection || 'orders');
  }

  if (Array.isArray(spec.filters) && spec.filters.length > 0) {
    for (const f of spec.filters) {
      if (!f.field) continue;
      switch (f.op) {
        case 'exists':
          pipeline.where(exists(f.field));
          break;
        case 'eq':
          pipeline.where(eq(f.field, f.value ?? null));
          break;
        case 'ne':
          pipeline.where(ne(f.field, f.value ?? null));
          break;
        case 'lt':
          pipeline.where(lt(f.field, Number(f.value ?? 0)));
          break;
        case 'lte':
          pipeline.where(lte(f.field, Number(f.value ?? 0)));
          break;
        case 'gt':
          pipeline.where(gt(f.field, Number(f.value ?? 0)));
          break;
        case 'gte':
          pipeline.where(gte(f.field, Number(f.value ?? 0)));
          break;
        case 'like':
          pipeline.where(like(f.field, String(f.value ?? '%')));
          break;
      }
    }
  }

  if (Array.isArray(spec.distinct) && spec.distinct.length > 0) {
    const distinctArgs = spec.distinct.map((d) => {
      if (d.uppercase) {
        return toUppercase(Field.of(d.field)).as(d.as || d.field);
      }
      if (d.as) {
        return Field.of(d.field).as(d.as);
      }
      return Field.of(d.field);
    });
    pipeline.distinct(...distinctArgs);
  }

  if (spec.aggregate && Array.isArray(spec.aggregate.accumulators) && spec.aggregate.accumulators.length > 0) {
    const accs = spec.aggregate.accumulators.map((a) => {
      switch (a.fn) {
        case 'avg':
          return avg(a.field || 'totalAmount').as(a.as);
        case 'min':
          return min(a.field || 'totalAmount').as(a.as);
        case 'max':
          return max(a.field || 'totalAmount').as(a.as);
        case 'sum':
          return sum(a.field || 'totalAmount').as(a.as);
        case 'count':
          return count(a.field).as(a.as);
      }
    });
    pipeline.aggregate({
      accumulators: accs,
      groups: spec.aggregate.groups,
    });
  }

  if (Array.isArray(spec.select) && spec.select.length > 0) {
    const projections = spec.select.map((s) => {
      if (typeof s === 'string') return s;
      return s.as ? Field.of(s.field).as(s.as) : Field.of(s.field);
    });
    pipeline.select(...projections);
  }

  if (Array.isArray(spec.sort) && spec.sort.length > 0) {
    const sortSpecs = spec.sort.map((s) =>
      s.direction === 'desc'
        ? Field.of(s.field).descending()
        : Field.of(s.field).ascending()
    );
    pipeline.sort(...sortSpecs);
  }

  if (typeof spec.limit === 'number' && Number.isFinite(spec.limit) && spec.limit > 0) {
    pipeline.limit(spec.limit);
  }

  const res = pipeline.executeSync();
  return {
    results: res.results.map((r) => r.data()),
    executionTimeMs: res.executionTimeMs,
    stageCount: res.stageCount,
    totalInputRecords: res.totalInputRecords,
  };
}
