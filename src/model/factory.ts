import { uuid } from './ids';
import type {
  Budget,
  Item,
  Offer,
  Phase,
  PlannerData,
  Requirement,
  Room,
  Scenario,
  Status,
  Tag,
  TagGroup,
  Vendor,
} from './types';
import { SCHEMA_VERSION } from './types';

export function newItem(partial: Partial<Item> = {}): Item {
  return {
    id: uuid(),
    name: 'New item',
    quantity: 1,
    unitCost: 0,
    extraCosts: [],
    costType: 'one-time',
    included: true,
    parentIds: [],
    roomId: null,
    tagIds: [],
    requirements: [],
    phaseId: null,
    targetDate: null,
    statusId: '',
    priority: null,
    specs: [],
    notes: '',
    links: [],
    ...partial,
  };
}

export function newVendor(partial: Partial<Vendor> = {}): Vendor {
  return {
    id: uuid(),
    name: 'New vendor',
    website: '',
    contactName: '',
    email: '',
    phone: '',
    accountNumber: '',
    shippingNotes: '',
    notes: '',
    ...partial,
  };
}

export function newOffer(partial: Partial<Offer> & Pick<Offer, 'itemId' | 'vendorId'>): Offer {
  return {
    id: uuid(),
    unitPrice: 0,
    partNumber: '',
    url: '',
    dateChecked: null,
    selected: false,
    notes: '',
    ...partial,
  };
}

export function newRoom(partial: Partial<Room> = {}): Room {
  return { id: uuid(), name: 'New room', notes: '', ...partial };
}

export function newTagGroup(partial: Partial<TagGroup> = {}): TagGroup {
  return { id: uuid(), name: 'New group', color: '#6b7280', ...partial };
}

export function newTag(partial: Partial<Tag> & Pick<Tag, 'groupId'>): Tag {
  return { id: uuid(), name: 'New tag', ...partial };
}

export function newRequirement(partial: Partial<Requirement> = {}): Requirement {
  return { id: uuid(), name: 'New requirement', unit: '', ...partial };
}

export function newPhase(partial: Partial<Phase> = {}): Phase {
  return { id: uuid(), name: 'New phase', order: 0, startDate: null, endDate: null, ...partial };
}

export function newStatus(partial: Partial<Status> = {}): Status {
  return { id: uuid(), name: 'New status', order: 0, committed: false, ...partial };
}

export function newBudget(partial: Partial<Budget> = {}): Budget {
  return { id: uuid(), name: 'Lab budget', amount: 0, notes: '', ...partial };
}

export function newScenario(partial: Partial<Scenario> = {}): Scenario {
  return { id: uuid(), name: 'New scenario', notes: '', overrides: {}, ...partial };
}

export const DEFAULT_STATUSES: Array<[string, boolean]> = [
  ['Idea', false],
  ['Planned', false],
  ['Quoted', false],
  ['Ordered', true],
  ['Received', true],
  ['Installed', true],
];

export const DEFAULT_TAG_GROUPS: Array<[string, string]> = [
  ['Category', '#2563eb'],
  ['Infrastructure', '#d97706'],
  ['Area', '#059669'],
];

export const DEFAULT_REQUIREMENTS: Array<[string, string]> = [
  ['120V dedicated circuit', 'circuit'],
  ['220V circuit', 'circuit'],
  ['Ventilation / fume extraction', 'drop'],
  ['Dust collection', 'drop'],
  ['Compressed air', 'drop'],
  ['Network drop', 'drop'],
  ['Water / drain', 'connection'],
];

/** A new, empty planner with the default editable lists. */
export function emptyPlanner(): PlannerData {
  return {
    schemaVersion: SCHEMA_VERSION,
    items: [],
    vendors: [],
    offers: [],
    rooms: [],
    tagGroups: DEFAULT_TAG_GROUPS.map(([name, color]) => newTagGroup({ name, color })),
    tags: [],
    requirements: DEFAULT_REQUIREMENTS.map(([name, unit]) => newRequirement({ name, unit })),
    phases: [],
    statuses: DEFAULT_STATUSES.map(([name, committed], i) => newStatus({ name, committed, order: i })),
    budgets: [newBudget()],
    scenarios: [],
  };
}
