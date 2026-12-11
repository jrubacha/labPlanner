/**
 * The planner.json data model. Every record has a stable UUID and refers to
 * other records by ID. Money is integer cents (USD).
 */

export const SCHEMA_VERSION = 1;

export type Cents = number;
export type ID = string;

/** The master plan is not stored as a scenario; it is this fixed ID. */
export const MASTER_ID = 'master';

export type CostType = 'one-time' | 'recurring';
export type Priority = 'High' | 'Medium' | 'Low';
export const PRIORITIES: Priority[] = ['High', 'Medium', 'Low'];

export interface ExtraCost {
  id: ID;
  label: string;
  amount: Cents;
}

export interface ItemRequirement {
  id: ID;
  requirementId: ID;
  /** Quantity per unit of the item. */
  qty: number;
  note: string;
}

export interface Spec {
  id: ID;
  key: string;
  value: string;
}

export interface Link {
  id: ID;
  label: string;
  url: string;
}

export interface Item {
  id: ID;
  name: string;
  quantity: number;
  /** Manual unit cost, used when the item has no selected offer. */
  unitCost: Cents;
  extraCosts: ExtraCost[];
  costType: CostType;
  /** Whether the item is in the master plan. Scenarios may override. */
  included: boolean;
  parentIds: ID[];
  roomId: ID | null;
  tagIds: ID[];
  requirements: ItemRequirement[];
  phaseId: ID | null;
  /** ISO date (YYYY-MM-DD) */
  targetDate: string | null;
  statusId: ID;
  priority: Priority | null;
  specs: Spec[];
  notes: string;
  links: Link[];
}

export interface Vendor {
  id: ID;
  name: string;
  website: string;
  contactName: string;
  email: string;
  phone: string;
  accountNumber: string;
  shippingNotes: string;
  notes: string;
}

export interface Offer {
  id: ID;
  itemId: ID;
  vendorId: ID;
  unitPrice: Cents;
  partNumber: string;
  url: string;
  /** ISO date */
  dateChecked: string | null;
  /** Selected in the master plan. At most one per item. */
  selected: boolean;
  notes: string;
}

export interface Room {
  id: ID;
  name: string;
  notes: string;
}

export interface TagGroup {
  id: ID;
  name: string;
  color: string;
}

export interface Tag {
  id: ID;
  groupId: ID;
  name: string;
}

export interface Requirement {
  id: ID;
  name: string;
  unit: string;
}

export interface Phase {
  id: ID;
  name: string;
  order: number;
  startDate: string | null;
  endDate: string | null;
}

export interface Status {
  id: ID;
  name: string;
  order: number;
  /** Counts as committed spend (ordered or later). */
  committed: boolean;
}

export interface Budget {
  id: ID;
  name: string;
  amount: Cents;
  notes: string;
}

export interface ItemOverride {
  included?: boolean;
  quantity?: number;
  /** Offer chosen in this scenario. null = no offer (use manual unit cost). */
  selectedOfferId?: ID | null;
}

export interface Scenario {
  id: ID;
  name: string;
  notes: string;
  overrides: Record<ID, ItemOverride>;
}

export interface PlannerData {
  schemaVersion: number;
  items: Item[];
  vendors: Vendor[];
  offers: Offer[];
  rooms: Room[];
  tagGroups: TagGroup[];
  tags: Tag[];
  requirements: Requirement[];
  phases: Phase[];
  statuses: Status[];
  budgets: Budget[];
  scenarios: Scenario[];
}
