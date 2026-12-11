/**
 * The items table model: columns, filtering, sorting, grouping and tree
 * nesting. Shared by the on-screen table and its export, so an export is
 * exactly what's on screen.
 */
import { money } from '../model/money';
import type { ID, PlannerData } from '../model/types';
import type { Calc } from './calc';
import { inactiveReason } from './calc';
import type { GroupDim } from './summary';
import { NONE, fmtQty, keysFor, labelFor, orderedKeys, vendorIdOf } from './summary';

export type ColKey =
  | 'included'
  | 'name'
  | 'quantity'
  | 'unitCost'
  | 'total'
  | 'removal'
  | 'vendor'
  | 'partNumber'
  | 'room'
  | 'phase'
  | 'targetDate'
  | 'status'
  | 'priority'
  | 'tags'
  | 'costType'
  | 'requirements'
  | 'offers';

export interface ColumnDef {
  key: ColKey;
  label: string;
  numeric?: boolean;
  money?: boolean;
  /** Sort/export value. */
  value: (c: Calc, id: ID) => string | number;
  /** Display string for export (defaults to value). */
  text?: (c: Calc, id: ID) => string;
}

const name = (list: Array<{ id: ID; name: string }>, id: ID | null) => (id ? (list.find((x) => x.id === id)?.name ?? '') : '');

export const COLUMNS: ColumnDef[] = [
  { key: 'included', label: 'In', value: (c, id) => (c.eff.get(id)!.included ? 1 : 0), text: (c, id) => (c.eff.get(id)!.included ? 'Yes' : 'No') },
  { key: 'name', label: 'Item', value: (c, id) => c.itemById.get(id)!.name },
  { key: 'quantity', label: 'Qty', numeric: true, value: (c, id) => c.eff.get(id)!.quantity },
  { key: 'unitCost', label: 'Unit cost', numeric: true, money: true, value: (c, id) => c.eff.get(id)!.unitCost },
  { key: 'total', label: 'Total', numeric: true, money: true, value: (c, id) => c.eff.get(id)!.total },
  { key: 'removal', label: 'Removal cost', numeric: true, money: true, value: (c, id) => c.removalCost(id) },
  { key: 'vendor', label: 'Vendor', value: (c, id) => name(c.data.vendors, vendorIdOf(c, id)) },
  { key: 'partNumber', label: 'Part #', value: (c, id) => c.eff.get(id)!.offer?.partNumber ?? '' },
  { key: 'room', label: 'Room', value: (c, id) => name(c.data.rooms, c.itemById.get(id)!.roomId) },
  {
    key: 'phase',
    label: 'Phase',
    value: (c, id) => {
      const p = c.data.phases.find((x) => x.id === c.itemById.get(id)!.phaseId);
      return p ? p.order : 1e9;
    },
    text: (c, id) => name(c.data.phases, c.itemById.get(id)!.phaseId),
  },
  { key: 'targetDate', label: 'Target date', value: (c, id) => c.itemById.get(id)!.targetDate ?? '' },
  {
    key: 'status',
    label: 'Status',
    value: (c, id) => c.data.statuses.find((s) => s.id === c.itemById.get(id)!.statusId)?.order ?? 0,
    text: (c, id) => name(c.data.statuses, c.itemById.get(id)!.statusId),
  },
  {
    key: 'priority',
    label: 'Priority',
    value: (c, id) => ({ High: 0, Medium: 1, Low: 2 } as Record<string, number>)[c.itemById.get(id)!.priority ?? 'x'] ?? 3,
    text: (c, id) => c.itemById.get(id)!.priority ?? '',
  },
  {
    key: 'tags',
    label: 'Tags',
    value: (c, id) =>
      c.itemById
        .get(id)!
        .tagIds.map((t) => c.data.tags.find((x) => x.id === t)?.name ?? '')
        .join(', '),
  },
  { key: 'costType', label: 'Cost type', value: (c, id) => c.itemById.get(id)!.costType },
  {
    key: 'requirements',
    label: 'Requirements (per unit)',
    value: (c, id) =>
      c.itemById
        .get(id)!
        .requirements.map((r) => `${fmtQty(r.qty)}× ${c.data.requirements.find((x) => x.id === r.requirementId)?.name ?? ''}`)
        .join(', '),
  },
  { key: 'offers', label: 'Offers', numeric: true, value: (c, id) => c.offersByItem.get(id)?.length ?? 0 },
];

export const COLUMN_BY_KEY = new Map(COLUMNS.map((c) => [c.key, c]));

export const DEFAULT_COLUMNS: ColKey[] = [
  'included',
  'name',
  'quantity',
  'unitCost',
  'total',
  'removal',
  'vendor',
  'room',
  'phase',
  'status',
  'priority',
  'tags',
];

export interface Filters {
  tagId: string | null;
  roomId: string | null;
  vendorId: string | null;
  statusId: string | null;
  phaseId: string | null;
  priority: string | null;
}

export interface TableState {
  columns: ColKey[];
  sort: { key: ColKey; dir: 1 | -1 } | null;
  search: string;
  filters: Filters;
  groupBy: GroupDim | 'none';
  tree: boolean;
  hideInactive: boolean;
}

export const DEFAULT_TABLE_STATE: TableState = {
  columns: DEFAULT_COLUMNS,
  sort: null,
  search: '',
  filters: { tagId: null, roomId: null, vendorId: null, statusId: null, phaseId: null, priority: null },
  groupBy: 'none',
  tree: false,
  hideInactive: false,
};

export type Row =
  | { kind: 'group'; key: string; label: string; total: number; count: number }
  | { kind: 'item'; id: ID; depth: number; shared: boolean; path: string };

function matches(c: Calc, id: ID, st: TableState): boolean {
  const it = c.itemById.get(id)!;
  const f = st.filters;
  if (st.hideInactive && !c.active.get(id)) return false;
  if (f.tagId && !(f.tagId === NONE ? it.tagIds.length === 0 : it.tagIds.includes(f.tagId))) return false;
  if (f.roomId && (it.roomId ?? NONE) !== f.roomId) return false;
  if (f.vendorId && (vendorIdOf(c, id) ?? NONE) !== f.vendorId) return false;
  if (f.statusId && it.statusId !== f.statusId) return false;
  if (f.phaseId && (it.phaseId ?? NONE) !== f.phaseId) return false;
  if (f.priority && (it.priority ?? NONE) !== f.priority) return false;
  const q = st.search.trim().toLowerCase();
  if (q) {
    const vendorNames = (c.offersByItem.get(id) ?? [])
      .map((o) => c.data.vendors.find((v) => v.id === o.vendorId)?.name ?? '')
      .join(' ');
    const parts = (c.offersByItem.get(id) ?? []).map((o) => o.partNumber).join(' ');
    const hay = `${it.name} ${it.notes} ${vendorNames} ${parts} ${it.specs.map((s) => `${s.key} ${s.value}`).join(' ')} ${COLUMN_BY_KEY.get('tags')!.value(c, id)}`.toLowerCase();
    if (!q.split(/\s+/).every((w) => hay.includes(w))) return false;
  }
  return true;
}

function sorter(c: Calc, st: TableState) {
  const s = st.sort;
  const col = s ? COLUMN_BY_KEY.get(s.key) : null;
  const order = new Map(c.data.items.map((it, i) => [it.id, i]));
  return (a: ID, b: ID) => {
    if (col && s) {
      const va = col.value(c, a);
      const vb = col.value(c, b);
      const cmp = typeof va === 'number' && typeof vb === 'number' ? va - vb : String(va).localeCompare(String(vb));
      if (cmp !== 0) return cmp * s.dir;
    }
    return order.get(a)! - order.get(b)!;
  };
}

export function buildRows(c: Calc, st: TableState): Row[] {
  const visible = c.data.items.map((i) => i.id).filter((id) => matches(c, id, st));
  const cmp = sorter(c, st);
  if (st.tree) {
    const vis = new Set(visible);
    const rows: Row[] = [];
    const walk = (id: ID, depth: number, path: string[]) => {
      const it = c.itemById.get(id)!;
      rows.push({ kind: 'item', id, depth, shared: it.parentIds.length > 1 && depth > 0, path: [...path, id].join('/') });
      const kids = (c.children.get(id) ?? []).filter((k) => vis.has(k) && !path.includes(k)).sort(cmp);
      for (const k of kids) walk(k, depth + 1, [...path, id]);
    };
    const roots = visible.filter((id) => !c.itemById.get(id)!.parentIds.some((p) => vis.has(p))).sort(cmp);
    for (const r of roots) walk(r, 0, []);
    return rows;
  }
  const sorted = [...visible].sort(cmp);
  if (st.groupBy === 'none') return sorted.map((id) => ({ kind: 'item', id, depth: 0, shared: false, path: id }));
  const dim = st.groupBy;
  const groups = new Map<string, ID[]>();
  for (const key of orderedKeys(c.data, dim)) groups.set(key, []);
  for (const id of sorted) {
    for (const key of keysFor(c, id, dim)) {
      if (!groups.has(key)) groups.set(key, []);
      groups.get(key)!.push(id);
    }
  }
  const rows: Row[] = [];
  for (const [key, ids] of groups) {
    if (!ids.length) continue;
    const act = ids.filter((id) => c.active.get(id));
    rows.push({
      kind: 'group',
      key,
      label: labelFor(c.data, dim, key),
      total: act.reduce((s, id) => s + c.eff.get(id)!.total, 0),
      count: ids.length,
    });
    for (const id of ids) rows.push({ kind: 'item', id, depth: 0, shared: false, path: `${key}/${id}` });
  }
  return rows;
}

/** Total of the distinct active items in the rows (each item once). */
export function rowsTotal(c: Calc, rows: Row[]): number {
  const seen = new Set<ID>();
  let t = 0;
  for (const r of rows) {
    if (r.kind !== 'item' || seen.has(r.id) || !c.active.get(r.id)) continue;
    seen.add(r.id);
    t += c.eff.get(r.id)!.total;
  }
  return t;
}

/** Rows for CSV/XLSX: the same columns, grouping and nesting as on screen. */
export function exportRows(c: Calc, st: TableState, rows: Row[], format: 'csv' | 'xlsx'): Array<Array<string | number>> {
  const cols = st.columns.map((k) => COLUMN_BY_KEY.get(k)!).filter(Boolean);
  const header = [...cols.map((col) => col.label), 'Active', 'Note'];
  const out: Array<Array<string | number>> = [header];
  const moneyCell = (cents: number) => (format === 'xlsx' ? cents / 100 : money(cents));
  for (const r of rows) {
    if (r.kind === 'group') {
      const line: Array<string | number> = cols.map((col) => {
        if (col.key === 'name') return `${r.label} (${r.count})`;
        if (col.key === 'total') return moneyCell(r.total);
        return '';
      });
      if (!cols.some((col) => col.key === 'name')) line[0] = `${r.label} (${r.count})`;
      out.push([...line, '', 'Subtotal']);
      continue;
    }
    const line = cols.map((col) => {
      if (col.key === 'name') return `${'    '.repeat(r.depth)}${c.itemById.get(r.id)!.name}`;
      if (col.money) return moneyCell(col.value(c, r.id) as number);
      return col.text ? col.text(c, r.id) : col.value(c, r.id);
    });
    const note = [r.shared ? 'shared' : '', inactiveReason(c, r.id) ?? ''].filter(Boolean).join('; ');
    out.push([...line, c.active.get(r.id) ? 'Yes' : 'No', note]);
  }
  const totalLine: Array<string | number> = cols.map((col) => (col.key === 'total' ? moneyCell(rowsTotal(c, rows)) : ''));
  totalLine[0] = 'Total (active items)';
  out.push([...totalLine, '', '']);
  return out;
}

export function dimOptions(data: PlannerData): Array<{ value: GroupDim; label: string }> {
  return [
    { value: 'room', label: 'Room' },
    ...data.tagGroups.map((g) => ({ value: `tagGroup:${g.id}` as GroupDim, label: `Tag group: ${g.name}` })),
    { value: 'vendor', label: 'Vendor' },
    { value: 'phase', label: 'Phase' },
    { value: 'status', label: 'Status' },
  ];
}
