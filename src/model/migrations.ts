import {
  newBudget,
  newItem,
  newOffer,
  newPhase,
  newRequirement,
  newRoom,
  newScenario,
  newStatus,
  newTag,
  newTagGroup,
  newVendor,
  DEFAULT_STATUSES,
} from './factory';
import { uuid } from './ids';
import type { PlannerData } from './types';
import { SCHEMA_VERSION } from './types';

/* eslint-disable @typescript-eslint/no-explicit-any */
type Raw = any;

/**
 * Migration functions, keyed by the version they upgrade FROM.
 * Each takes a raw object at version N and returns one at version N + 1.
 * To change the schema: bump SCHEMA_VERSION and add a function here.
 */
export const MIGRATIONS: Record<number, (d: Raw) => Raw> = {
  // Files without a schemaVersion are treated as version 0: same shape as v1.
  0: (d) => ({ ...d, schemaVersion: 1 }),
};

export class SchemaTooNewError extends Error {
  constructor(v: number) {
    super(
      `planner.json has schemaVersion ${v}, but this app only understands up to ${SCHEMA_VERSION}. ` +
        'Update the app before editing this file.',
    );
  }
}

/** Upgrade a parsed planner.json to the current schema and fill any missing fields. */
export function migrate(raw: Raw): PlannerData {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    throw new Error('planner.json is not a JSON object.');
  }
  let d = raw;
  let v: number = typeof d.schemaVersion === 'number' ? d.schemaVersion : 0;
  if (v > SCHEMA_VERSION) throw new SchemaTooNewError(v);
  while (v < SCHEMA_VERSION) {
    const fn = MIGRATIONS[v];
    if (!fn) throw new Error(`No migration from schemaVersion ${v}.`);
    d = fn(d);
    v = d.schemaVersion;
  }
  return normalize(d);
}

const arr = (x: any): any[] => (Array.isArray(x) ? x : []);
const str = (x: any, dflt = ''): string => (typeof x === 'string' ? x : dflt);
const num = (x: any, dflt = 0): number => (typeof x === 'number' && Number.isFinite(x) ? x : dflt);
const cents = (x: any): number => Math.round(num(x));
const idOf = (x: any): string => (typeof x === 'string' && x ? x : uuid());
const dateOrNull = (x: any): string | null => (typeof x === 'string' && /^\d{4}-\d{2}-\d{2}/.test(x) ? x.slice(0, 10) : null);

/**
 * Make a structurally valid PlannerData from possibly incomplete input:
 * fill defaults, drop dangling references, enforce one selected offer per item.
 */
export function normalize(d: Raw): PlannerData {
  const tagGroups = arr(d.tagGroups).map((g) =>
    newTagGroup({ id: idOf(g.id), name: str(g.name, 'Group'), color: str(g.color, '#6b7280') }),
  );
  const groupIds = new Set(tagGroups.map((g) => g.id));
  const tags = arr(d.tags)
    .filter((t) => groupIds.has(t.groupId))
    .map((t) => newTag({ id: idOf(t.id), groupId: t.groupId, name: str(t.name, 'Tag') }));
  const tagIds = new Set(tags.map((t) => t.id));

  const rooms = arr(d.rooms).map((r) => newRoom({ id: idOf(r.id), name: str(r.name, 'Room'), notes: str(r.notes) }));
  const roomIds = new Set(rooms.map((r) => r.id));

  const requirements = arr(d.requirements).map((r) =>
    newRequirement({ id: idOf(r.id), name: str(r.name, 'Requirement'), unit: str(r.unit) }),
  );
  const reqIds = new Set(requirements.map((r) => r.id));

  const phases = arr(d.phases).map((p, i) =>
    newPhase({
      id: idOf(p.id),
      name: str(p.name, 'Phase'),
      order: num(p.order, i),
      startDate: dateOrNull(p.startDate),
      endDate: dateOrNull(p.endDate),
    }),
  );
  const phaseIds = new Set(phases.map((p) => p.id));

  let statuses = arr(d.statuses).map((s, i) =>
    newStatus({ id: idOf(s.id), name: str(s.name, 'Status'), order: num(s.order, i), committed: !!s.committed }),
  );
  if (statuses.length === 0) {
    statuses = DEFAULT_STATUSES.map(([name, committed], i) => newStatus({ name, committed, order: i }));
  }
  const statusIds = new Set(statuses.map((s) => s.id));
  const firstStatus = [...statuses].sort((a, b) => a.order - b.order)[0].id;

  const vendors = arr(d.vendors).map((v) =>
    newVendor({
      id: idOf(v.id),
      name: str(v.name, 'Vendor'),
      website: str(v.website),
      contactName: str(v.contactName),
      email: str(v.email),
      phone: str(v.phone),
      accountNumber: str(v.accountNumber),
      shippingNotes: str(v.shippingNotes),
      notes: str(v.notes),
    }),
  );
  const vendorIds = new Set(vendors.map((v) => v.id));

  const rawItems = arr(d.items);
  const itemIdSet = new Set(rawItems.map((i) => i?.id).filter((x) => typeof x === 'string'));
  const items = rawItems.map((it) =>
    newItem({
      id: idOf(it.id),
      name: str(it.name, 'Item'),
      quantity: Math.max(0, num(it.quantity, 1)),
      unitCost: cents(it.unitCost),
      extraCosts: arr(it.extraCosts).map((e) => ({ id: idOf(e.id), label: str(e.label), amount: cents(e.amount) })),
      costType: it.costType === 'recurring' ? 'recurring' : 'one-time',
      included: it.included !== false,
      parentIds: [...new Set(arr(it.parentIds).filter((p) => itemIdSet.has(p) && p !== it.id))],
      roomId: roomIds.has(it.roomId) ? it.roomId : null,
      tagIds: [...new Set(arr(it.tagIds).filter((t) => tagIds.has(t)))],
      requirements: arr(it.requirements)
        .filter((r) => reqIds.has(r.requirementId))
        .map((r) => ({ id: idOf(r.id), requirementId: r.requirementId, qty: num(r.qty, 1), note: str(r.note) })),
      phaseId: phaseIds.has(it.phaseId) ? it.phaseId : null,
      targetDate: dateOrNull(it.targetDate),
      statusId: statusIds.has(it.statusId) ? it.statusId : firstStatus,
      priority: ['High', 'Medium', 'Low'].includes(it.priority) ? it.priority : null,
      specs: arr(it.specs).map((s) => ({ id: idOf(s.id), key: str(s.key), value: str(s.value) })),
      notes: str(it.notes),
      links: arr(it.links).map((l) => ({ id: idOf(l.id), label: str(l.label), url: str(l.url) })),
    }),
  );
  const itemIds = new Set(items.map((i) => i.id));

  const seenSelected = new Set<string>();
  const offers = arr(d.offers)
    .filter((o) => itemIds.has(o.itemId) && vendorIds.has(o.vendorId))
    .map((o) => {
      let selected = !!o.selected;
      if (selected) {
        if (seenSelected.has(o.itemId)) selected = false;
        else seenSelected.add(o.itemId);
      }
      return newOffer({
        id: idOf(o.id),
        itemId: o.itemId,
        vendorId: o.vendorId,
        unitPrice: cents(o.unitPrice),
        partNumber: str(o.partNumber),
        url: str(o.url),
        dateChecked: dateOrNull(o.dateChecked),
        selected,
        notes: str(o.notes),
      });
    });
  const offerById = new Map(offers.map((o) => [o.id, o]));

  let budgets = arr(d.budgets).map((b) =>
    newBudget({ id: idOf(b.id), name: str(b.name, 'Lab budget'), amount: cents(b.amount), notes: str(b.notes) }),
  );
  if (budgets.length === 0) budgets = [newBudget()];

  const scenarios = arr(d.scenarios).map((s) => {
    const overrides: Record<string, any> = {};
    const raw = s.overrides && typeof s.overrides === 'object' ? s.overrides : {};
    for (const [itemId, o] of Object.entries<any>(raw)) {
      if (!itemIds.has(itemId) || !o || typeof o !== 'object') continue;
      const ov: any = {};
      if (typeof o.included === 'boolean') ov.included = o.included;
      if (typeof o.quantity === 'number' && Number.isFinite(o.quantity)) ov.quantity = Math.max(0, o.quantity);
      if (o.selectedOfferId === null) ov.selectedOfferId = null;
      else if (typeof o.selectedOfferId === 'string' && offerById.get(o.selectedOfferId)?.itemId === itemId)
        ov.selectedOfferId = o.selectedOfferId;
      if (Object.keys(ov).length) overrides[itemId] = ov;
    }
    return newScenario({ id: idOf(s.id), name: str(s.name, 'Scenario'), notes: str(s.notes), overrides });
  });

  return {
    schemaVersion: SCHEMA_VERSION,
    items,
    vendors,
    offers,
    rooms,
    tagGroups,
    tags,
    requirements,
    phases,
    statuses,
    budgets,
    scenarios,
  };
}
