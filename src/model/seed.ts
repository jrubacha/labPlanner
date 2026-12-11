import {
  emptyPlanner,
  newItem,
  newOffer,
  newPhase,
  newRoom,
  newScenario,
  newTag,
  newVendor,
} from './factory';
import { uuid } from './ids';
import type { Item, PlannerData } from './types';

/**
 * Test data from the brief: a lathe with a chuck and a tooling kit; a CNC
 * router and a table saw that share a dust collector; a laser cutter with a
 * fume extractor; several vendors with competing offers; two rooms; two
 * phases; one budget.
 */
export function seedPlanner(): PlannerData {
  const d = emptyPlanner();
  const status = (name: string) => d.statuses.find((s) => s.name === name)!.id;
  const group = (name: string) => d.tagGroups.find((g) => g.name === name)!.id;
  const req = (prefix: string) => d.requirements.find((r) => r.name.startsWith(prefix))!.id;

  const machining = newTag({ groupId: group('Category'), name: 'Machining' });
  const woodworking = newTag({ groupId: group('Category'), name: 'Woodworking' });
  const digital = newTag({ groupId: group('Category'), name: 'Digital fabrication' });
  const tooling = newTag({ groupId: group('Category'), name: 'Tooling' });
  const support = newTag({ groupId: group('Infrastructure'), name: 'Support equipment' });
  const consumable = newTag({ groupId: group('Category'), name: 'Consumables' });
  const metalShop = newTag({ groupId: group('Area'), name: 'Metal area' });
  const woodShop = newTag({ groupId: group('Area'), name: 'Wood area' });
  d.tags.push(machining, woodworking, digital, tooling, support, consumable, metalShop, woodShop);

  const shop = newRoom({ name: 'Fabrication Shop', notes: 'Ground floor, roll-up door, 3-phase available.' });
  const studio = newRoom({ name: 'Digital Fab Studio', notes: 'Second floor; exterior wall for venting.' });
  d.rooms.push(shop, studio);

  const p1 = newPhase({ name: 'Phase 1: Core shop', order: 0, startDate: '2027-01-15', endDate: '2027-05-31' });
  const p2 = newPhase({ name: 'Phase 2: Expansion', order: 1, startDate: '2027-06-01', endDate: '2027-12-31' });
  d.phases.push(p1, p2);

  d.budgets[0] = { ...d.budgets[0], name: 'Innovation Lab build-out', amount: 8_000_000, notes: 'FY27 capital allocation.' };

  const toolsInc = newVendor({
    name: 'Precision Tools Inc.',
    website: 'https://example.com/precision-tools',
    contactName: 'Dana Ortiz',
    email: 'sales@example.com',
    phone: '555-0101',
    accountNumber: 'UNI-44821',
    shippingNotes: 'Free shipping over $1,000. Freight quoted per order.',
  });
  const machineDepot = newVendor({
    name: 'Machine Depot',
    website: 'https://example.com/machine-depot',
    contactName: 'Sam Lee',
    email: 'quotes@example.com',
    phone: '555-0144',
    shippingNotes: 'LTL freight; liftgate +$95.',
  });
  const makerSupply = newVendor({
    name: 'Maker Supply Co.',
    website: 'https://example.com/maker-supply',
    email: 'edu@example.com',
    shippingNotes: 'Education discount 10% applied at quote.',
  });
  const airSystems = newVendor({ name: 'Clean Air Systems', website: 'https://example.com/clean-air' });
  d.vendors.push(toolsInc, machineDepot, makerSupply, airSystems);

  const base = { statusId: status('Planned') };
  const mk = (p: Partial<Item>) => {
    const it = newItem({ ...base, ...p });
    d.items.push(it);
    return it;
  };

  const lathe = mk({
    name: 'Metal lathe 14×40',
    roomId: shop.id,
    phaseId: p1.id,
    priority: 'High',
    statusId: status('Quoted'),
    tagIds: [machining.id, metalShop.id],
    requirements: [{ id: uuid(), requirementId: req('220V'), qty: 1, note: '30A single-phase' }],
    extraCosts: [
      { id: uuid(), label: 'Freight', amount: 45_000 },
      { id: uuid(), label: 'Liftgate', amount: 9_500 },
    ],
    specs: [
      { id: uuid(), key: 'Swing over bed', value: '14 in' },
      { id: uuid(), key: 'Distance between centers', value: '40 in' },
      { id: uuid(), key: 'Power', value: '220V 1-phase, 2 HP' },
      { id: uuid(), key: 'Weight', value: '1,980 lb' },
    ],
    notes: 'Needs a **level slab**; check floor loading before delivery.',
    targetDate: '2027-02-15',
  });
  const chuck = mk({
    name: '4-jaw chuck 8"',
    parentIds: [lathe.id],
    roomId: shop.id,
    phaseId: p1.id,
    tagIds: [tooling.id, metalShop.id],
    targetDate: '2027-02-15',
  });
  const latheKit = mk({
    name: 'Lathe tooling kit',
    parentIds: [lathe.id],
    roomId: shop.id,
    phaseId: p1.id,
    unitCost: 68_000,
    tagIds: [tooling.id, metalShop.id],
    notes: 'Carbide insert holders, boring bars, cutoff blade.',
    targetDate: '2027-03-01',
  });

  const router = mk({
    name: 'CNC router 4×8',
    roomId: shop.id,
    phaseId: p1.id,
    priority: 'High',
    tagIds: [woodworking.id, digital.id, woodShop.id],
    requirements: [
      { id: uuid(), requirementId: req('220V'), qty: 1, note: '50A' },
      { id: uuid(), requirementId: req('Dust'), qty: 1, note: '' },
      { id: uuid(), requirementId: req('Network'), qty: 1, note: '' },
    ],
    extraCosts: [
      { id: uuid(), label: 'Freight', amount: 120_000 },
      { id: uuid(), label: 'Installation & training', amount: 250_000 },
    ],
    targetDate: '2027-03-15',
  });
  const saw = mk({
    name: 'Cabinet table saw (flesh-sensing)',
    roomId: shop.id,
    phaseId: p1.id,
    priority: 'High',
    tagIds: [woodworking.id, woodShop.id],
    requirements: [
      { id: uuid(), requirementId: req('220V'), qty: 1, note: '30A' },
      { id: uuid(), requirementId: req('Dust'), qty: 1, note: '' },
    ],
    targetDate: '2027-02-01',
  });
  const dust = mk({
    name: 'Cyclone dust collector 5 HP',
    parentIds: [router.id, saw.id],
    roomId: shop.id,
    phaseId: p1.id,
    tagIds: [support.id, woodShop.id],
    requirements: [{ id: uuid(), requirementId: req('220V'), qty: 1, note: '30A' }],
    extraCosts: [{ id: uuid(), label: 'Ducting install', amount: 180_000 }],
    targetDate: '2027-02-01',
  });
  const blades = mk({
    name: 'Router bits & saw blades',
    parentIds: [router.id, saw.id],
    roomId: shop.id,
    phaseId: p1.id,
    unitCost: 120_000,
    costType: 'recurring',
    tagIds: [consumable.id, woodShop.id],
    notes: 'Annual replacement budget.',
  });

  const laser = mk({
    name: 'CO₂ laser cutter 60W',
    roomId: studio.id,
    phaseId: p2.id,
    priority: 'Medium',
    tagIds: [digital.id],
    requirements: [
      { id: uuid(), requirementId: req('120V'), qty: 1, note: '' },
      { id: uuid(), requirementId: req('Ventilation'), qty: 1, note: 'Exterior exhaust' },
      { id: uuid(), requirementId: req('Network'), qty: 1, note: '' },
    ],
    targetDate: '2027-07-15',
  });
  const fume = mk({
    name: 'Laser fume extractor',
    parentIds: [laser.id],
    roomId: studio.id,
    phaseId: p2.id,
    tagIds: [support.id],
    requirements: [{ id: uuid(), requirementId: req('120V'), qty: 1, note: '' }],
    targetDate: '2027-07-15',
  });
  const printers = mk({
    name: 'FDM 3D printer',
    quantity: 4,
    roomId: studio.id,
    phaseId: p2.id,
    priority: 'Medium',
    tagIds: [digital.id],
    requirements: [{ id: uuid(), requirementId: req('Network'), qty: 1, note: '' }],
    targetDate: '2027-08-01',
  });
  mk({
    name: 'Workbench (maple top)',
    quantity: 6,
    unitCost: 89_000,
    roomId: shop.id,
    phaseId: p1.id,
    priority: 'Low',
    statusId: status('Idea'),
    tagIds: [woodShop.id],
  });

  const offer = (itemId: string, vendorId: string, price: number, selected: boolean, partNumber = '', notes = '') =>
    d.offers.push(
      newOffer({ itemId, vendorId, unitPrice: price, selected, partNumber, notes, dateChecked: '2026-12-01' }),
    );

  offer(lathe.id, toolsInc.id, 1_249_500, true, 'PT-L1440', 'Quote Q-2291, 6–8 week lead time');
  offer(lathe.id, machineDepot.id, 1_189_900, false, 'MD-14X40-G', 'In stock; no install support');
  offer(chuck.id, toolsInc.id, 54_900, true, 'PT-4J8');
  offer(chuck.id, machineDepot.id, 47_500, false, 'MD-CH8-4');
  offer(router.id, machineDepot.id, 2_450_000, true, 'MD-CNC48', 'Includes VFD and vacuum table');
  offer(router.id, makerSupply.id, 2_295_000, false, 'MS-RTR-48', 'Education pricing');
  offer(saw.id, makerSupply.id, 489_900, true, 'MS-PCS-36');
  offer(saw.id, machineDepot.id, 499_000, false, 'MD-TS-SS');
  offer(dust.id, airSystems.id, 395_000, true, 'CAS-CY5');
  offer(dust.id, machineDepot.id, 362_500, false, 'MD-DC5');
  offer(laser.id, makerSupply.id, 1_150_000, true, 'MS-CO2-60');
  offer(laser.id, toolsInc.id, 1_225_000, false, 'PT-LZ60');
  offer(fume.id, airSystems.id, 210_000, true, 'CAS-FX200');
  offer(printers.id, makerSupply.id, 119_900, true, 'MS-FDM-PRO');
  offer(printers.id, toolsInc.id, 109_900, false, 'PT-3DP');

  d.scenarios.push(
    newScenario({
      name: 'Scenario B: No metal lathe',
      notes: 'Defer metalworking; buy cheaper chuck if we keep it later.',
      overrides: { [lathe.id]: { included: false } },
    }),
    newScenario({
      name: 'Scenario C: Budget vendors',
      notes: 'Cheapest offer everywhere, fewer printers.',
      overrides: {
        [router.id]: { selectedOfferId: d.offers.find((o) => o.itemId === router.id && !o.selected)!.id },
        [dust.id]: { selectedOfferId: d.offers.find((o) => o.itemId === dust.id && !o.selected)!.id },
        [printers.id]: { quantity: 2 },
      },
    }),
  );
  void blades;
  void latheKit;
  return d;
}
