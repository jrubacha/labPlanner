/** Aggregations over a scenario's active items: groupings, rooms, vendors, timeline, compare. */
import type { Cents, ID, PlannerData } from '../model/types';
import type { Calc } from './calc';
import { computeScenario, scenarioName } from './calc';

export const NONE = '__none__';

export interface Bucket {
  key: string;
  label: string;
  total: Cents;
  count: number;
  ids: ID[];
}

export function vendorIdOf(calc: Calc, id: ID): ID | null {
  return calc.eff.get(id)?.offer?.vendorId ?? null;
}

export type GroupDim = 'room' | 'vendor' | 'phase' | 'status' | 'priority' | `tagGroup:${string}`;

/** Keys an item falls under for a dimension. Tag groups can yield several keys. */
export function keysFor(calc: Calc, id: ID, dim: GroupDim): string[] {
  const it = calc.itemById.get(id)!;
  switch (dim) {
    case 'room':
      return [it.roomId ?? NONE];
    case 'vendor':
      return [vendorIdOf(calc, id) ?? NONE];
    case 'phase':
      return [it.phaseId ?? NONE];
    case 'status':
      return [it.statusId];
    case 'priority':
      return [it.priority ?? NONE];
    default: {
      const groupId = dim.slice('tagGroup:'.length);
      const tagIds = new Set(calc.data.tags.filter((t) => t.groupId === groupId).map((t) => t.id));
      const keys = it.tagIds.filter((t) => tagIds.has(t));
      return keys.length ? keys : [NONE];
    }
  }
}

export function labelFor(data: PlannerData, dim: GroupDim, key: string): string {
  if (key === NONE) {
    return { room: 'Unassigned', vendor: 'No vendor', phase: 'Unscheduled', status: 'No status', priority: 'No priority' }[
      dim as string
    ] ?? 'Untagged';
  }
  switch (dim) {
    case 'room':
      return data.rooms.find((r) => r.id === key)?.name ?? '?';
    case 'vendor':
      return data.vendors.find((v) => v.id === key)?.name ?? '?';
    case 'phase':
      return data.phases.find((p) => p.id === key)?.name ?? '?';
    case 'status':
      return data.statuses.find((s) => s.id === key)?.name ?? '?';
    case 'priority':
      return key;
    default:
      return data.tags.find((t) => t.id === key)?.name ?? '?';
  }
}

/** Ordered list of all possible keys for a dimension (so empty groups can be shown). */
export function orderedKeys(data: PlannerData, dim: GroupDim): string[] {
  switch (dim) {
    case 'room':
      return [...data.rooms.map((r) => r.id), NONE];
    case 'vendor':
      return [...[...data.vendors].sort((a, b) => a.name.localeCompare(b.name)).map((v) => v.id), NONE];
    case 'phase':
      return [...[...data.phases].sort((a, b) => a.order - b.order).map((p) => p.id), NONE];
    case 'status':
      return [...data.statuses].sort((a, b) => a.order - b.order).map((s) => s.id);
    case 'priority':
      return ['High', 'Medium', 'Low', NONE];
    default: {
      const groupId = dim.slice('tagGroup:'.length);
      return [...data.tags.filter((t) => t.groupId === groupId).map((t) => t.id), NONE];
    }
  }
}

/**
 * Group active items by a dimension. An item with two tags in one group
 * appears in both tag buckets (so tag-group subtotals can sum to more than
 * the total); every other dimension partitions the items.
 */
export function groupActive(calc: Calc, dim: GroupDim, includeEmpty = false): Bucket[] {
  const map = new Map<string, Bucket>();
  for (const key of orderedKeys(calc.data, dim)) {
    map.set(key, { key, label: labelFor(calc.data, dim, key), total: 0, count: 0, ids: [] });
  }
  for (const it of calc.data.items) {
    if (!calc.active.get(it.id)) continue;
    for (const key of keysFor(calc, it.id, dim)) {
      let b = map.get(key);
      if (!b) {
        b = { key, label: labelFor(calc.data, dim, key), total: 0, count: 0, ids: [] };
        map.set(key, b);
      }
      b.total += calc.eff.get(it.id)!.total;
      b.count += 1;
      b.ids.push(it.id);
    }
  }
  return [...map.values()].filter((b) => includeEmpty || b.count > 0);
}

export function dimLabel(data: PlannerData, dim: GroupDim): string {
  if (dim.startsWith('tagGroup:')) return data.tagGroups.find((g) => `tagGroup:${g.id}` === dim)?.name ?? 'Tag group';
  return { room: 'Room', vendor: 'Vendor', phase: 'Phase', status: 'Status', priority: 'Priority' }[dim as string]!;
}

/* ---------- Infrastructure requirements ---------- */

export interface ReqTotal {
  requirementId: ID;
  name: string;
  unit: string;
  qty: number;
}

/** Requirement quantities are per unit of an item, so they're multiplied by the item's quantity. */
export function requirementTotals(calc: Calc, ids: ID[]): ReqTotal[] {
  const m = new Map<ID, number>();
  for (const id of ids) {
    if (!calc.active.get(id)) continue;
    const e = calc.eff.get(id)!;
    for (const r of e.item.requirements) m.set(r.requirementId, (m.get(r.requirementId) ?? 0) + r.qty * e.quantity);
  }
  return calc.data.requirements
    .filter((r) => m.has(r.id))
    .map((r) => ({ requirementId: r.id, name: r.name, unit: r.unit, qty: m.get(r.id)! }));
}

export function formatReqs(reqs: ReqTotal[]): string {
  return reqs.map((r) => `${fmtQty(r.qty)}× ${r.name}`).join(', ');
}

export function fmtQty(n: number): string {
  return Number.isInteger(n) ? String(n) : n.toFixed(2).replace(/0+$/, '').replace(/\.$/, '');
}

/* ---------- Vendors ---------- */

export interface VendorSummary {
  vendorId: ID;
  count: number;
  total: Cents;
}

export function vendorSummaries(calc: Calc): Map<ID, VendorSummary> {
  const m = new Map<ID, VendorSummary>();
  for (const v of calc.data.vendors) m.set(v.id, { vendorId: v.id, count: 0, total: 0 });
  for (const it of calc.data.items) {
    if (!calc.active.get(it.id)) continue;
    const vid = vendorIdOf(calc, it.id);
    if (!vid) continue;
    const s = m.get(vid);
    if (!s) continue;
    s.count++;
    s.total += calc.eff.get(it.id)!.total;
  }
  return m;
}

export interface VendorOrderLine {
  itemId: ID;
  name: string;
  partNumber: string;
  quantity: number;
  unitPrice: Cents;
  lineTotal: Cents;
  extraCosts: Cents;
  total: Cents;
  url: string;
}

/** Active items in the scenario whose selected offer is from this vendor. */
export function vendorOrderLines(calc: Calc, vendorId: ID): VendorOrderLine[] {
  const out: VendorOrderLine[] = [];
  for (const it of calc.data.items) {
    if (!calc.active.get(it.id)) continue;
    const e = calc.eff.get(it.id)!;
    if (e.offer?.vendorId !== vendorId) continue;
    const lineTotal = Math.round(e.quantity * e.unitCost);
    out.push({
      itemId: it.id,
      name: it.name,
      partNumber: e.offer.partNumber,
      quantity: e.quantity,
      unitPrice: e.unitCost,
      lineTotal,
      extraCosts: e.extraTotal,
      total: e.total,
      url: e.offer.url || it.links[0]?.url || '',
    });
  }
  return out;
}

/* ---------- Budget ---------- */

export function committedSplit(calc: Calc): { committed: Cents; planned: Cents } {
  const committedIds = new Set(calc.data.statuses.filter((s) => s.committed).map((s) => s.id));
  let committed = 0;
  let planned = 0;
  for (const it of calc.data.items) {
    if (!calc.active.get(it.id)) continue;
    const t = calc.eff.get(it.id)!.total;
    if (committedIds.has(it.statusId)) committed += t;
    else planned += t;
  }
  return { committed, planned };
}

export function budgetAmount(data: PlannerData): Cents {
  return data.budgets[0]?.amount ?? 0;
}

/* ---------- Timeline ---------- */

export interface TimelineBucket extends Bucket {
  cumulative: Cents;
}

export function phaseTimeline(calc: Calc): TimelineBucket[] {
  const buckets = groupActive(calc, 'phase', true).filter((b) => b.key !== NONE || b.count > 0);
  let cum = 0;
  return buckets.map((b) => ({ ...b, cumulative: (cum += b.total) }));
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

export function monthLabel(key: string): string {
  if (key === NONE) return 'No date';
  const [y, m] = key.split('-');
  return `${MONTHS[Number(m) - 1]} ${y}`;
}

/** Active items grouped by target month, with empty months filled between the first and last. */
export function monthTimeline(calc: Calc): TimelineBucket[] {
  const m = new Map<string, Bucket>();
  const undated: Bucket = { key: NONE, label: 'No date', total: 0, count: 0, ids: [] };
  for (const it of calc.data.items) {
    if (!calc.active.get(it.id)) continue;
    const t = calc.eff.get(it.id)!.total;
    if (!it.targetDate) {
      undated.total += t;
      undated.count++;
      undated.ids.push(it.id);
      continue;
    }
    const key = it.targetDate.slice(0, 7);
    let b = m.get(key);
    if (!b) m.set(key, (b = { key, label: monthLabel(key), total: 0, count: 0, ids: [] }));
    b.total += t;
    b.count++;
    b.ids.push(it.id);
  }
  const keys = [...m.keys()].sort();
  const filled: Bucket[] = [];
  if (keys.length) {
    let [y, mo] = keys[0].split('-').map(Number);
    const [ly, lm] = keys[keys.length - 1].split('-').map(Number);
    while (y < ly || (y === ly && mo <= lm)) {
      const key = `${y}-${String(mo).padStart(2, '0')}`;
      filled.push(m.get(key) ?? { key, label: monthLabel(key), total: 0, count: 0, ids: [] });
      mo++;
      if (mo > 12) {
        mo = 1;
        y++;
      }
    }
  }
  if (undated.count) filled.push(undated);
  let cum = 0;
  return filled.map((b) => ({ ...b, cumulative: (cum += b.total) }));
}

/* ---------- Compare ---------- */

export interface ItemDiff {
  itemId: ID;
  name: string;
  /** One entry per compared scenario. */
  cells: Array<{ active: boolean; quantity: number; vendor: string; total: Cents }>;
  kinds: Array<'presence' | 'quantity' | 'vendor'>;
}

export interface Comparison {
  scenarioIds: ID[];
  names: string[];
  calcs: Calc[];
  totals: Cents[];
  remaining: Cents[];
  budget: Cents;
  subtotals: Array<{ dim: GroupDim; label: string; rows: Array<{ key: string; label: string; totals: Cents[] }> }>;
  diffs: ItemDiff[];
}

export function compareScenarios(data: PlannerData, scenarioIds: ID[]): Comparison {
  const calcs = scenarioIds.map((id) => computeScenario(data, id));
  const budget = budgetAmount(data);
  const totals = calcs.map((c) => c.total);
  const dims: GroupDim[] = ['room', ...data.tagGroups.map((g) => `tagGroup:${g.id}` as GroupDim), 'phase', 'vendor'];
  const subtotals = dims.map((dim) => {
    const perCalc = calcs.map((c) => new Map(groupActive(c, dim).map((b) => [b.key, b.total])));
    const keys = orderedKeys(data, dim).filter((k) => perCalc.some((m) => m.has(k)));
    return {
      dim,
      label: dimLabel(data, dim),
      rows: keys.map((key) => ({ key, label: labelFor(data, dim, key), totals: perCalc.map((m) => m.get(key) ?? 0) })),
    };
  });
  const vendorName = (vid: ID | null | undefined) => (vid ? (data.vendors.find((v) => v.id === vid)?.name ?? '?') : '—');
  const diffs: ItemDiff[] = [];
  for (const it of data.items) {
    const cells = calcs.map((c) => {
      const e = c.eff.get(it.id)!;
      return { active: !!c.active.get(it.id), quantity: e.quantity, vendor: vendorName(e.offer?.vendorId), total: e.total };
    });
    const anyActive = cells.some((x) => x.active);
    if (!anyActive) continue;
    const kinds: ItemDiff['kinds'] = [];
    if (cells.some((x) => x.active !== cells[0].active)) kinds.push('presence');
    const act = cells.filter((x) => x.active);
    if (act.some((x) => x.quantity !== act[0].quantity)) kinds.push('quantity');
    if (act.some((x) => x.vendor !== act[0].vendor)) kinds.push('vendor');
    if (kinds.length) diffs.push({ itemId: it.id, name: it.name, cells, kinds });
  }
  return {
    scenarioIds,
    names: scenarioIds.map((id) => scenarioName(data, id)),
    calcs,
    totals,
    remaining: totals.map((t) => budget - t),
    budget,
    subtotals,
    diffs,
  };
}
