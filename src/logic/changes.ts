/**
 * Describe what changed between two versions of the planner: used for
 * auto-generated commit messages and the history "compare with current" view.
 */
import { money } from '../model/money';
import type { ID, Item, ItemOverride, PlannerData } from '../model/types';
import { MASTER_ID } from '../model/types';
import { computeScenario } from './calc';

type Named = { id: ID; name: string };

function byId<T extends { id: ID }>(list: T[]): Map<ID, T> {
  return new Map(list.map((x) => [x.id, x]));
}

function same(a: unknown, b: unknown): boolean {
  return JSON.stringify(a) === JSON.stringify(b);
}

const ITEM_FIELD_LABELS: Partial<Record<keyof Item, string>> = {
  name: 'name',
  quantity: 'quantity',
  unitCost: 'price',
  extraCosts: 'extra costs',
  costType: 'cost type',
  included: 'inclusion',
  parentIds: 'parents',
  roomId: 'room',
  tagIds: 'tags',
  requirements: 'requirements',
  phaseId: 'phase',
  targetDate: 'target date',
  statusId: 'status',
  priority: 'priority',
  specs: 'specs',
  notes: 'notes',
  links: 'links',
};

/** List simple records (vendors, rooms, tags…) added, removed or edited. */
function simpleChanges<T extends Named>(kind: string, a: T[], b: T[], out: string[]) {
  const am = byId(a);
  const bm = byId(b);
  for (const x of b) {
    const old = am.get(x.id);
    if (!old) out.push(`Added ${kind} ${x.name}`);
    else if (old.name !== x.name) out.push(`Renamed ${kind} ${old.name} to ${x.name}`);
    else if (!same(old, x)) out.push(`Edited ${kind} ${x.name}`);
  }
  for (const x of a) if (!bm.has(x.id)) out.push(`Deleted ${kind} ${x.name}`);
}

/** Human-readable change phrases, most important first. */
export function describeChanges(before: PlannerData, after: PlannerData): string[] {
  const out: string[] = [];
  const itemsA = byId(before.items);
  const itemsB = byId(after.items);
  const vendorName = (id: ID) =>
    after.vendors.find((v) => v.id === id)?.name ?? before.vendors.find((v) => v.id === id)?.name ?? 'vendor';
  const itemName = (id: ID) => itemsB.get(id)?.name ?? itemsA.get(id)?.name ?? 'item';

  // Scenarios
  const scA = byId(before.scenarios);
  const scB = byId(after.scenarios);
  for (const s of after.scenarios) {
    const old = scA.get(s.id);
    if (!old) {
      out.push(`Created scenario ${s.name}`);
      continue;
    }
    if (old.name !== s.name) out.push(`Renamed scenario ${old.name} to ${s.name}`);
    if (old.notes !== s.notes) out.push(`Edited notes for ${s.name}`);
    const ids = new Set([...Object.keys(old.overrides), ...Object.keys(s.overrides)]);
    for (const id of ids) {
      if (!itemsB.has(id)) continue;
      const a: ItemOverride = old.overrides[id] ?? {};
      const b: ItemOverride = s.overrides[id] ?? {};
      if (same(a, b)) continue;
      const name = itemName(id);
      if (a.included !== b.included) {
        if (b.included === false) out.push(`Removed ${name} from ${s.name}`);
        else if (b.included === true) out.push(`Added ${name} to ${s.name}`);
        else out.push(`Reset inclusion of ${name} in ${s.name}`);
      }
      if (a.quantity !== b.quantity) {
        out.push(b.quantity === undefined ? `Reset quantity of ${name} in ${s.name}` : `Set quantity of ${name} to ${b.quantity} in ${s.name}`);
      }
      if (a.selectedOfferId !== b.selectedOfferId) {
        if (b.selectedOfferId === undefined) out.push(`Reset vendor of ${name} in ${s.name}`);
        else if (b.selectedOfferId === null) out.push(`Cleared vendor of ${name} in ${s.name}`);
        else {
          const off = after.offers.find((o) => o.id === b.selectedOfferId);
          out.push(`Chose ${off ? vendorName(off.vendorId) : 'another vendor'} for ${name} in ${s.name}`);
        }
      }
    }
  }
  for (const s of before.scenarios) if (!scB.has(s.id)) out.push(`Deleted scenario ${s.name}`);

  // Items
  for (const it of after.items) {
    const old = itemsA.get(it.id);
    if (!old) {
      out.push(`Added ${it.name}`);
      continue;
    }
    if (same(old, it)) continue;
    const fields: string[] = [];
    for (const k of Object.keys(ITEM_FIELD_LABELS) as Array<keyof Item>) {
      if (same(old[k], it[k])) continue;
      if (k === 'unitCost') out.push(`Updated price of ${it.name}`);
      else if (k === 'quantity') out.push(`Changed quantity of ${it.name} to ${it.quantity}`);
      else if (k === 'included') out.push(it.included ? `Included ${it.name} in master plan` : `Excluded ${it.name} from master plan`);
      else if (k === 'name') out.push(`Renamed ${old.name} to ${it.name}`);
      else fields.push(ITEM_FIELD_LABELS[k]!);
    }
    if (fields.length) out.push(`Edited ${it.name} (${fields.join(', ')})`);
  }
  for (const it of before.items) if (!itemsB.has(it.id)) out.push(`Deleted ${it.name}`);

  // Offers
  const offersA = byId(before.offers);
  const offersB = byId(after.offers);
  for (const o of after.offers) {
    const old = offersA.get(o.id);
    const label = `${vendorName(o.vendorId)} offer for ${itemName(o.itemId)}`;
    if (!old) {
      out.push(`Added ${label}`);
      continue;
    }
    if (old.unitPrice !== o.unitPrice) out.push(`Updated ${vendorName(o.vendorId)} price for ${itemName(o.itemId)}`);
    if (!old.selected && o.selected) out.push(`Selected ${vendorName(o.vendorId)} for ${itemName(o.itemId)}`);
    const { unitPrice: _a, selected: _b, ...restOld } = old;
    const { unitPrice: _c, selected: _d, ...restNew } = o;
    if (!same(restOld, restNew)) out.push(`Edited ${label}`);
  }
  for (const o of before.offers) {
    if (!offersB.has(o.id) && itemsB.has(o.itemId)) out.push(`Removed ${vendorName(o.vendorId)} offer for ${itemName(o.itemId)}`);
  }
  // Selection cleared without another selected
  for (const it of after.items) {
    const hadSel = before.offers.some((o) => o.itemId === it.id && o.selected);
    const hasSel = after.offers.some((o) => o.itemId === it.id && o.selected);
    if (hadSel && !hasSel && itemsA.has(it.id)) out.push(`Cleared vendor for ${it.name}`);
  }

  // Budget
  const bA = byId(before.budgets);
  for (const b of after.budgets) {
    const old = bA.get(b.id);
    if (!old) out.push(`Added budget ${b.name}`);
    else {
      if (old.amount !== b.amount) out.push(`Changed budget to ${money(b.amount)}`);
      if (old.name !== b.name || old.notes !== b.notes) out.push(`Edited budget ${b.name}`);
    }
  }

  simpleChanges('vendor', before.vendors, after.vendors, out);
  simpleChanges('room', before.rooms, after.rooms, out);
  simpleChanges('tag group', before.tagGroups, after.tagGroups, out);
  simpleChanges('tag', before.tags, after.tags, out);
  simpleChanges('requirement', before.requirements, after.requirements, out);
  simpleChanges('phase', before.phases, after.phases, out);
  simpleChanges('status', before.statuses, after.statuses, out);

  return out;
}

function lowerFirst(s: string): string {
  return s ? s[0].toLowerCase() + s.slice(1) : s;
}

/**
 * A commit message: a summary line (e.g. "Removed Lathe from Scenario B;
 * updated price of 4-jaw chuck") and, when there are many changes, a body
 * listing them all.
 */
export function commitMessage(before: PlannerData | null, after: PlannerData): string {
  if (!before) return 'Create planner data';
  const changes = describeChanges(before, after);
  if (changes.length === 0) return 'Update planner data';
  const MAX = 100;
  let summary = changes[0];
  let used = 1;
  while (used < changes.length) {
    const next = `${summary}; ${lowerFirst(changes[used])}`;
    const remaining = changes.length - used - 1;
    const suffix = remaining > 0 ? `; and ${remaining} more` : '';
    if ((next + suffix).length > MAX) break;
    summary = next;
    used++;
  }
  if (used < changes.length) summary += `; and ${changes.length - used} more`;
  if (changes.length <= used) return summary;
  return `${summary}\n\n${changes.map((c) => `- ${c}`).join('\n')}`;
}

export interface VersionDiff {
  added: string[];
  removed: string[];
  changed: string[];
  totalBefore: number;
  totalAfter: number;
  changes: string[];
}

/** How `current` differs from an older `version`, for the history view. */
export function versionDiff(version: PlannerData, current: PlannerData): VersionDiff {
  const a = byId(version.items);
  const b = byId(current.items);
  const added = current.items.filter((i) => !a.has(i.id)).map((i) => i.name);
  const removed = version.items.filter((i) => !b.has(i.id)).map((i) => i.name);
  const changed: string[] = [];
  for (const it of current.items) {
    const old = a.get(it.id);
    if (!old) continue;
    const offersOld = version.offers.filter((o) => o.itemId === it.id);
    const offersNew = current.offers.filter((o) => o.itemId === it.id);
    if (!same(old, it) || !same(offersOld, offersNew)) changed.push(it.name);
  }
  return {
    added,
    removed,
    changed,
    totalBefore: computeScenario(version, MASTER_ID).total,
    totalAfter: computeScenario(current, MASTER_ID).total,
    changes: describeChanges(version, current),
  };
}
