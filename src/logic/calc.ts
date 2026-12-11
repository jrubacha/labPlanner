/**
 * Scenario engine: effective values per scenario, the dependency "active"
 * rule, inactive reasons, totals and removal cost. Pure functions only.
 */
import type { Cents, ID, Item, ItemOverride, Offer, PlannerData, Scenario } from '../model/types';
import { MASTER_ID } from '../model/types';

export interface EffectiveItem {
  item: Item;
  /** Own inclusion (master value or scenario override). */
  included: boolean;
  quantity: number;
  offer: Offer | null;
  unitCost: Cents;
  extraTotal: Cents;
  /** quantity × unitCost + extra costs */
  total: Cents;
  override: ItemOverride | null;
}

export interface Calc {
  scenarioId: ID;
  data: PlannerData;
  eff: Map<ID, EffectiveItem>;
  active: Map<ID, boolean>;
  /** Root-cause items whose exclusion makes this item inactive (empty if active or own-excluded). */
  blockedBy: Map<ID, ID[]>;
  children: Map<ID, ID[]>;
  itemById: Map<ID, Item>;
  offersByItem: Map<ID, Offer[]>;
  /** Sum of totals of active items; each counted once. */
  total: Cents;
  oneTimeTotal: Cents;
  recurringTotal: Cents;
  removalCost: (id: ID) => Cents;
  /** Item IDs that would go inactive if `id` were excluded (including itself). */
  removalSet: (id: ID) => ID[];
}

export function getScenario(data: PlannerData, scenarioId: ID): Scenario | null {
  if (scenarioId === MASTER_ID) return null;
  return data.scenarios.find((s) => s.id === scenarioId) ?? null;
}

export function scenarioName(data: PlannerData, scenarioId: ID): string {
  return scenarioId === MASTER_ID ? 'Master plan' : (getScenario(data, scenarioId)?.name ?? 'Unknown scenario');
}

export function buildOffersByItem(data: PlannerData): Map<ID, Offer[]> {
  const m = new Map<ID, Offer[]>();
  for (const o of data.offers) {
    const list = m.get(o.itemId);
    if (list) list.push(o);
    else m.set(o.itemId, [o]);
  }
  return m;
}

export function buildChildren(items: Item[]): Map<ID, ID[]> {
  const m = new Map<ID, ID[]>();
  for (const it of items) m.set(it.id, []);
  for (const it of items) for (const p of it.parentIds) m.get(p)?.push(it.id);
  return m;
}

export function itemTotal(quantity: number, unitCost: Cents, extraTotal: Cents): Cents {
  return Math.round(quantity * unitCost) + extraTotal;
}

export function effectiveItem(item: Item, offers: Offer[], override: ItemOverride | null): EffectiveItem {
  const included = override?.included ?? item.included;
  const quantity = override?.quantity ?? item.quantity;
  let offer: Offer | null;
  if (override && 'selectedOfferId' in override && override.selectedOfferId !== undefined) {
    offer = override.selectedOfferId === null ? null : (offers.find((o) => o.id === override.selectedOfferId) ?? null);
    // A stale reference falls back to the master selection.
    if (override.selectedOfferId !== null && !offer) offer = offers.find((o) => o.selected) ?? null;
  } else {
    offer = offers.find((o) => o.selected) ?? null;
  }
  const unitCost = offer ? offer.unitPrice : item.unitCost;
  const extraTotal = item.extraCosts.reduce((s, e) => s + (e.amount || 0), 0);
  return { item, included, quantity, offer, unitCost, extraTotal, total: itemTotal(quantity, unitCost, extraTotal), override };
}

/**
 * The active rule: an item is active when its own inclusion is on AND it has
 * no parents or at least one active parent. Cycles (which the editor rejects)
 * are treated as inactive rather than looping.
 */
export function computeActive(items: Item[], includedOf: (id: ID) => boolean): Map<ID, boolean> {
  const byId = new Map(items.map((i) => [i.id, i]));
  const memo = new Map<ID, boolean>();
  const visiting = new Set<ID>();
  const visit = (id: ID): boolean => {
    const cached = memo.get(id);
    if (cached !== undefined) return cached;
    const it = byId.get(id);
    if (!it) return false;
    if (visiting.has(id)) return false;
    visiting.add(id);
    let result = includedOf(id);
    if (result) {
      const parents = it.parentIds.filter((p) => byId.has(p));
      if (parents.length > 0) result = parents.some(visit);
    }
    visiting.delete(id);
    memo.set(id, result);
    return result;
  };
  for (const it of items) visit(it.id);
  return memo;
}

export function computeScenario(data: PlannerData, scenarioId: ID): Calc {
  const scenario = getScenario(data, scenarioId);
  const offersByItem = buildOffersByItem(data);
  const itemById = new Map(data.items.map((i) => [i.id, i]));
  const eff = new Map<ID, EffectiveItem>();
  for (const it of data.items) {
    eff.set(it.id, effectiveItem(it, offersByItem.get(it.id) ?? [], scenario?.overrides[it.id] ?? null));
  }
  const children = buildChildren(data.items);
  const active = computeActive(data.items, (id) => eff.get(id)!.included);

  // Root causes: the nearest own-excluded ancestors that block an item.
  const blockedBy = new Map<ID, ID[]>();
  const causes = (id: ID, seen: Set<ID>): ID[] => {
    if (blockedBy.has(id)) return blockedBy.get(id)!;
    if (seen.has(id)) return [];
    seen.add(id);
    const it = itemById.get(id)!;
    let out: ID[] = [];
    if (!active.get(id) && eff.get(id)!.included) {
      const set = new Set<ID>();
      for (const p of it.parentIds) {
        if (!itemById.has(p) || active.get(p)) continue;
        if (!eff.get(p)!.included) set.add(p);
        else for (const c of causes(p, seen)) set.add(c);
      }
      out = [...set];
    }
    blockedBy.set(id, out);
    return out;
  };
  for (const it of data.items) causes(it.id, new Set());

  let total = 0;
  let oneTimeTotal = 0;
  let recurringTotal = 0;
  for (const it of data.items) {
    if (!active.get(it.id)) continue;
    const t = eff.get(it.id)!.total;
    total += t;
    if (it.costType === 'recurring') recurringTotal += t;
    else oneTimeTotal += t;
  }

  const removalSetMemo = new Map<ID, ID[]>();
  const removalSet = (id: ID): ID[] => {
    const cached = removalSetMemo.get(id);
    if (cached) return cached;
    let result: ID[] = [];
    if (active.get(id)) {
      // Only descendants can change, but a full recompute is simple and fast enough.
      const after = computeActive(data.items, (x) => (x === id ? false : eff.get(x)!.included));
      result = data.items.filter((i) => active.get(i.id) && !after.get(i.id)).map((i) => i.id);
    }
    removalSetMemo.set(id, result);
    return result;
  };
  const removalCost = (id: ID): Cents => removalSet(id).reduce((s, x) => s + eff.get(x)!.total, 0);

  return {
    scenarioId,
    data,
    eff,
    active,
    blockedBy,
    children,
    itemById,
    offersByItem,
    total,
    oneTimeTotal,
    recurringTotal,
    removalCost,
    removalSet,
  };
}

/** Why an item is inactive, e.g. "Out because Lathe is excluded." Null if active. */
export function inactiveReason(calc: Calc, id: ID): string | null {
  if (calc.active.get(id)) return null;
  const e = calc.eff.get(id);
  if (!e) return null;
  if (!e.included) return calc.scenarioId === MASTER_ID || e.override?.included === undefined
    ? 'Excluded'
    : 'Excluded in this scenario';
  const names = (calc.blockedBy.get(id) ?? []).map((x) => calc.itemById.get(x)?.name ?? '?');
  if (names.length === 0) return 'Out because of a dependency cycle';
  return `Out because ${joinNames(names)} ${names.length === 1 ? 'is' : 'are'} excluded`;
}

export function joinNames(names: string[]): string {
  if (names.length <= 1) return names.join('');
  return `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}`;
}

/* ---------- Graph editing helpers ---------- */

/** All ancestors of an item (not including itself). */
export function ancestors(items: Item[], id: ID): Set<ID> {
  const byId = new Map(items.map((i) => [i.id, i]));
  const out = new Set<ID>();
  const stack = [...(byId.get(id)?.parentIds ?? [])];
  while (stack.length) {
    const x = stack.pop()!;
    if (out.has(x)) continue;
    out.add(x);
    stack.push(...(byId.get(x)?.parentIds ?? []));
  }
  return out;
}

/** All descendants of an item (not including itself). */
export function descendants(items: Item[], id: ID): Set<ID> {
  const children = buildChildren(items);
  const out = new Set<ID>();
  const stack = [...(children.get(id) ?? [])];
  while (stack.length) {
    const x = stack.pop()!;
    if (out.has(x)) continue;
    out.add(x);
    stack.push(...(children.get(x) ?? []));
  }
  return out;
}

/**
 * Check whether making `parentId` a parent of `childId` is allowed.
 * Returns an error message, or null if it's fine.
 */
export function checkAddParent(items: Item[], childId: ID, parentId: ID): string | null {
  const byId = new Map(items.map((i) => [i.id, i]));
  const child = byId.get(childId);
  const parent = byId.get(parentId);
  if (!child || !parent) return 'Item not found.';
  if (childId === parentId) return `“${child.name}” can't be its own parent.`;
  if (child.parentIds.includes(parentId)) return `“${parent.name}” is already a parent of “${child.name}”.`;
  if (ancestors(items, parentId).has(childId)) {
    return `Can't make “${parent.name}” a parent of “${child.name}”: “${child.name}” is already an ancestor of “${parent.name}”, so this would make “${child.name}” its own ancestor.`;
  }
  return null;
}

/** Validate a whole parent list for an item (used when setting parents at once). */
export function checkParents(items: Item[], childId: ID, parentIds: ID[]): string | null {
  const others = items.map((i) => (i.id === childId ? { ...i, parentIds: [] } : i));
  for (const p of parentIds) {
    const err = checkAddParent(others, childId, p);
    if (err) return err;
    const idx = others.findIndex((i) => i.id === childId);
    others[idx] = { ...others[idx], parentIds: [...others[idx].parentIds, p] };
  }
  return null;
}
