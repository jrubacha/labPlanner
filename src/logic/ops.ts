/**
 * Mutations on a planner document. Each function mutates the object it is
 * given (an Immer draft in the app, a plain object in tests) and keeps
 * cross-references consistent.
 */
import { newScenario } from '../model/factory';
import type { ID, ItemOverride, PlannerData, Scenario } from '../model/types';
import { MASTER_ID } from '../model/types';
import { checkAddParent, checkParents } from './calc';

export class EditError extends Error {}

function findItem(d: PlannerData, id: ID) {
  const it = d.items.find((i) => i.id === id);
  if (!it) throw new EditError('Item not found.');
  return it;
}

function scenarioOf(d: PlannerData, scenarioId: ID): Scenario {
  const s = d.scenarios.find((x) => x.id === scenarioId);
  if (!s) throw new EditError('Scenario not found.');
  return s;
}

/* ---------- Items ---------- */

export function deleteItem(d: PlannerData, id: ID) {
  d.items = d.items.filter((i) => i.id !== id);
  for (const it of d.items) if (it.parentIds.includes(id)) it.parentIds = it.parentIds.filter((p) => p !== id);
  d.offers = d.offers.filter((o) => o.itemId !== id);
  for (const s of d.scenarios) delete s.overrides[id];
}

/** Add a parent; throws EditError with a message if it would create a cycle. */
export function addParent(d: PlannerData, childId: ID, parentId: ID) {
  const err = checkAddParent(d.items, childId, parentId);
  if (err) throw new EditError(err);
  findItem(d, childId).parentIds.push(parentId);
}

export function removeParent(d: PlannerData, childId: ID, parentId: ID) {
  const it = findItem(d, childId);
  it.parentIds = it.parentIds.filter((p) => p !== parentId);
}

export function setParents(d: PlannerData, childId: ID, parentIds: ID[]) {
  const unique = [...new Set(parentIds)];
  const err = checkParents(d.items, childId, unique);
  if (err) throw new EditError(err);
  findItem(d, childId).parentIds = unique;
}

/* ---------- Scenario-aware edits (inclusion, quantity, selected offer) ---------- */

function setOverride<K extends keyof ItemOverride>(s: Scenario, itemId: ID, key: K, value: ItemOverride[K] | undefined) {
  const cur = { ...(s.overrides[itemId] ?? {}) };
  if (value === undefined) delete cur[key];
  else cur[key] = value;
  if (Object.keys(cur).length === 0) delete s.overrides[itemId];
  else s.overrides[itemId] = cur;
}

function masterSelectedOfferId(d: PlannerData, itemId: ID): ID | null {
  return d.offers.find((o) => o.itemId === itemId && o.selected)?.id ?? null;
}

export function setIncluded(d: PlannerData, scenarioId: ID, itemId: ID, included: boolean) {
  const it = findItem(d, itemId);
  if (scenarioId === MASTER_ID) {
    it.included = included;
    return;
  }
  setOverride(scenarioOf(d, scenarioId), itemId, 'included', included === it.included ? undefined : included);
}

export function setQuantity(d: PlannerData, scenarioId: ID, itemId: ID, quantity: number) {
  const it = findItem(d, itemId);
  const q = Math.max(0, quantity);
  if (scenarioId === MASTER_ID) {
    it.quantity = q;
    return;
  }
  setOverride(scenarioOf(d, scenarioId), itemId, 'quantity', q === it.quantity ? undefined : q);
}

/** Choose an offer for an item (null = none, use manual unit cost). */
export function selectOffer(d: PlannerData, scenarioId: ID, itemId: ID, offerId: ID | null) {
  findItem(d, itemId);
  if (offerId !== null && !d.offers.some((o) => o.id === offerId && o.itemId === itemId)) {
    throw new EditError('That offer does not belong to this item.');
  }
  if (scenarioId === MASTER_ID) {
    for (const o of d.offers) if (o.itemId === itemId) o.selected = o.id === offerId;
    return;
  }
  const master = masterSelectedOfferId(d, itemId);
  setOverride(scenarioOf(d, scenarioId), itemId, 'selectedOfferId', offerId === master ? undefined : offerId);
}

export function clearOverride(d: PlannerData, scenarioId: ID, itemId: ID, key?: keyof ItemOverride) {
  if (scenarioId === MASTER_ID) return;
  const s = scenarioOf(d, scenarioId);
  if (!key) delete s.overrides[itemId];
  else setOverride(s, itemId, key, undefined);
}

/* ---------- Offers ---------- */

export function deleteOffer(d: PlannerData, offerId: ID) {
  d.offers = d.offers.filter((o) => o.id !== offerId);
  for (const s of d.scenarios) {
    for (const [itemId, ov] of Object.entries(s.overrides)) {
      if (ov.selectedOfferId === offerId) setOverride(s, itemId, 'selectedOfferId', undefined);
    }
  }
}

/* ---------- Vendors and supporting lists ---------- */

export function deleteVendor(d: PlannerData, vendorId: ID) {
  for (const o of d.offers.filter((x) => x.vendorId === vendorId)) deleteOffer(d, o.id);
  d.vendors = d.vendors.filter((v) => v.id !== vendorId);
}

export function deleteRoom(d: PlannerData, roomId: ID) {
  d.rooms = d.rooms.filter((r) => r.id !== roomId);
  for (const it of d.items) if (it.roomId === roomId) it.roomId = null;
}

export function deleteTag(d: PlannerData, tagId: ID) {
  d.tags = d.tags.filter((t) => t.id !== tagId);
  for (const it of d.items) if (it.tagIds.includes(tagId)) it.tagIds = it.tagIds.filter((t) => t !== tagId);
}

export function deleteTagGroup(d: PlannerData, groupId: ID) {
  for (const t of d.tags.filter((x) => x.groupId === groupId)) deleteTag(d, t.id);
  d.tagGroups = d.tagGroups.filter((g) => g.id !== groupId);
}

export function deleteRequirement(d: PlannerData, reqId: ID) {
  d.requirements = d.requirements.filter((r) => r.id !== reqId);
  for (const it of d.items) {
    if (it.requirements.some((r) => r.requirementId === reqId)) {
      it.requirements = it.requirements.filter((r) => r.requirementId !== reqId);
    }
  }
}

export function deletePhase(d: PlannerData, phaseId: ID) {
  d.phases = d.phases.filter((p) => p.id !== phaseId);
  for (const it of d.items) if (it.phaseId === phaseId) it.phaseId = null;
}

/** Delete a status, moving its items to `replacementId`. The last status can't be deleted. */
export function deleteStatus(d: PlannerData, statusId: ID, replacementId: ID) {
  if (d.statuses.length <= 1) throw new EditError('At least one status is required.');
  if (statusId === replacementId || !d.statuses.some((s) => s.id === replacementId)) {
    throw new EditError('Choose a different status to move items to.');
  }
  d.statuses = d.statuses.filter((s) => s.id !== statusId);
  for (const it of d.items) if (it.statusId === statusId) it.statusId = replacementId;
}

/** Move an element of an ordered list (phases, statuses) up or down, renumbering `order`. */
export function reorder<T extends { id: ID; order: number }>(list: T[], id: ID, dir: -1 | 1) {
  const sorted = [...list].sort((a, b) => a.order - b.order);
  const i = sorted.findIndex((x) => x.id === id);
  const j = i + dir;
  if (i < 0 || j < 0 || j >= sorted.length) return;
  [sorted[i], sorted[j]] = [sorted[j], sorted[i]];
  sorted.forEach((x, k) => {
    const target = list.find((y) => y.id === x.id)!;
    target.order = k;
  });
}

/* ---------- Scenarios ---------- */

export function duplicateScenario(d: PlannerData, scenarioId: ID, name: string): Scenario {
  let overrides: Scenario['overrides'] = {};
  let notes = '';
  if (scenarioId !== MASTER_ID) {
    const s = scenarioOf(d, scenarioId);
    overrides = JSON.parse(JSON.stringify(s.overrides));
    notes = s.notes;
  }
  const copy = newScenario({ name, notes, overrides });
  d.scenarios.push(copy);
  return copy;
}

export function deleteScenario(d: PlannerData, scenarioId: ID) {
  if (scenarioId === MASTER_ID) throw new EditError("The master plan can't be deleted.");
  d.scenarios = d.scenarios.filter((s) => s.id !== scenarioId);
}

/**
 * Apply a scenario's overrides to the master plan, then clear them (the
 * scenario now matches the master plan). Other scenarios keep their own
 * overrides; an override that now equals the master value is dropped.
 */
export function promoteScenario(d: PlannerData, scenarioId: ID) {
  const s = scenarioOf(d, scenarioId);
  for (const [itemId, ov] of Object.entries(s.overrides)) {
    const it = d.items.find((i) => i.id === itemId);
    if (!it) continue;
    if (ov.included !== undefined) it.included = ov.included;
    if (ov.quantity !== undefined) it.quantity = ov.quantity;
    if (ov.selectedOfferId !== undefined) {
      for (const o of d.offers) if (o.itemId === itemId) o.selected = o.id === ov.selectedOfferId;
    }
  }
  s.overrides = {};
  for (const other of d.scenarios) {
    for (const [itemId, ov] of Object.entries(other.overrides)) {
      const it = d.items.find((i) => i.id === itemId);
      if (!it) continue;
      if (ov.included === it.included) setOverride(other, itemId, 'included', undefined);
      if (ov.quantity === it.quantity) setOverride(other, itemId, 'quantity', undefined);
      if (ov.selectedOfferId !== undefined && ov.selectedOfferId === masterSelectedOfferId(d, itemId)) {
        setOverride(other, itemId, 'selectedOfferId', undefined);
      }
    }
  }
}
