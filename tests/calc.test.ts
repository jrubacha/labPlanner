import { describe, expect, it } from 'vitest';
import { computeScenario, inactiveReason, checkAddParent } from '../src/logic/calc';
import {
  addParent,
  deleteItem,
  duplicateScenario,
  EditError,
  promoteScenario,
  selectOffer,
  setIncluded,
  setQuantity,
} from '../src/logic/ops';
import { groupActive, vendorOrderLines, vendorSummaries, requirementTotals } from '../src/logic/summary';
import { seedPlanner } from '../src/model/seed';
import { newItem } from '../src/model/factory';
import type { PlannerData } from '../src/model/types';
import { MASTER_ID } from '../src/model/types';

function fixture() {
  const d = seedPlanner();
  const id = (prefix: string) => d.items.find((i) => i.name.startsWith(prefix))!.id;
  const scenarioId = duplicateScenario(d, MASTER_ID, 'Test').id;
  return {
    d,
    scenarioId,
    lathe: id('Metal lathe'),
    chuck: id('4-jaw'),
    kit: id('Lathe tooling'),
    router: id('CNC router'),
    saw: id('Cabinet table saw'),
    dust: id('Cyclone dust'),
    blades: id('Router bits'),
    laser: id('CO₂ laser'),
    fume: id('Laser fume'),
  };
}

describe('active rule', () => {
  it('excluding the lathe greys out its chuck and tooling; total drops by its removal cost; re-including restores', () => {
    const f = fixture();
    const before = computeScenario(f.d, f.scenarioId);
    expect(before.active.get(f.chuck)).toBe(true);
    const removal = before.removalCost(f.lathe);
    const ownTotal = before.eff.get(f.lathe)!.total;
    expect(removal).toBe(ownTotal + before.eff.get(f.chuck)!.total + before.eff.get(f.kit)!.total);

    setIncluded(f.d, f.scenarioId, f.lathe, false);
    const after = computeScenario(f.d, f.scenarioId);
    expect(after.active.get(f.lathe)).toBe(false);
    expect(after.active.get(f.chuck)).toBe(false);
    expect(after.active.get(f.kit)).toBe(false);
    expect(before.total - after.total).toBe(removal);
    expect(inactiveReason(after, f.chuck)).toBe('Out because Metal lathe 14×40 is excluded');
    // Child's own setting is untouched
    expect(after.eff.get(f.chuck)!.included).toBe(true);
    // Master plan is unaffected
    expect(computeScenario(f.d, MASTER_ID).active.get(f.lathe)).toBe(true);

    setIncluded(f.d, f.scenarioId, f.lathe, true);
    const restored = computeScenario(f.d, f.scenarioId);
    expect(restored.total).toBe(before.total);
    expect(restored.active.get(f.chuck)).toBe(true);
    // Setting it back to the master value removes the override entirely
    expect(f.d.scenarios.find((s) => s.id === f.scenarioId)!.overrides[f.lathe]).toBeUndefined();
  });

  it('a child excluded on its own stays out when the parent is re-included', () => {
    const f = fixture();
    setIncluded(f.d, f.scenarioId, f.chuck, false);
    setIncluded(f.d, f.scenarioId, f.lathe, false);
    setIncluded(f.d, f.scenarioId, f.lathe, true);
    const c = computeScenario(f.d, f.scenarioId);
    expect(c.active.get(f.kit)).toBe(true);
    expect(c.active.get(f.chuck)).toBe(false);
    expect(inactiveReason(c, f.chuck)).toBe('Excluded in this scenario');
  });

  it('shared dust collector stays while either the router or saw is active', () => {
    const f = fixture();
    const base = computeScenario(f.d, f.scenarioId);
    // Removal cost of router excludes the shared dust collector
    expect(base.removalSet(f.router)).toEqual([f.router]);
    setIncluded(f.d, f.scenarioId, f.router, false);
    let c = computeScenario(f.d, f.scenarioId);
    expect(c.active.get(f.dust)).toBe(true);
    expect(c.active.get(f.blades)).toBe(true);
    // Now the saw is the only parent, so its removal cost includes the dust collector
    expect(new Set(c.removalSet(f.saw))).toEqual(new Set([f.saw, f.dust, f.blades]));
    setIncluded(f.d, f.scenarioId, f.saw, false);
    c = computeScenario(f.d, f.scenarioId);
    expect(c.active.get(f.dust)).toBe(false);
    expect(inactiveReason(c, f.dust)).toBe('Out because CNC router 4×8 and Cabinet table saw (flesh-sensing) are excluded');
  });

  it('counts a shared child once in every total', () => {
    const f = fixture();
    const c = computeScenario(f.d, MASTER_ID);
    const sum = f.d.items.filter((i) => c.active.get(i.id)).reduce((s, i) => s + c.eff.get(i.id)!.total, 0);
    expect(c.total).toBe(sum);
    const byRoom = groupActive(c, 'room').reduce((s, b) => s + b.total, 0);
    const byPhase = groupActive(c, 'phase').reduce((s, b) => s + b.total, 0);
    const byVendor = groupActive(c, 'vendor').reduce((s, b) => s + b.total, 0);
    expect(byRoom).toBe(c.total);
    expect(byPhase).toBe(c.total);
    expect(byVendor).toBe(c.total);
    expect(groupActive(c, 'room').flatMap((b) => b.ids).filter((x) => x === f.dust)).toHaveLength(1);
  });

  it('grandchildren name the root-cause ancestor', () => {
    const f = fixture();
    const insert = newItem({ name: 'Chuck key', parentIds: [f.chuck], statusId: f.d.statuses[0].id, unitCost: 1000 });
    f.d.items.push(insert);
    setIncluded(f.d, MASTER_ID, f.lathe, false);
    const c = computeScenario(f.d, MASTER_ID);
    expect(inactiveReason(c, insert.id)).toBe('Out because Metal lathe 14×40 is excluded');
  });
});

describe('cycle checks', () => {
  it('rejects making an item its own ancestor', () => {
    const f = fixture();
    const err = checkAddParent(f.d.items, f.lathe, f.chuck);
    expect(err).toMatch(/its own ancestor/);
    expect(() => addParent(f.d, f.lathe, f.chuck)).toThrow(EditError);
    expect(checkAddParent(f.d.items, f.lathe, f.lathe)).toMatch(/own parent/);
  });

  it('rejects indirect cycles', () => {
    const f = fixture();
    const key = newItem({ name: 'Key', parentIds: [f.chuck], statusId: f.d.statuses[0].id });
    f.d.items.push(key);
    expect(checkAddParent(f.d.items, f.lathe, key.id)).toMatch(/its own ancestor/);
    expect(checkAddParent(f.d.items, f.dust, f.laser)).toBeNull();
  });
});

describe('offers and prices', () => {
  it('a price change flows into item, vendor, room, phase and budget totals in every scenario using it', () => {
    const f = fixture();
    const offer = f.d.offers.find((o) => o.itemId === f.laser && o.selected)!;
    const before = [MASTER_ID, f.scenarioId].map((s) => computeScenario(f.d, s));
    offer.unitPrice += 10_000;
    for (const [i, s] of [MASTER_ID, f.scenarioId].entries()) {
      const c = computeScenario(f.d, s);
      expect(c.eff.get(f.laser)!.unitCost).toBe(offer.unitPrice);
      expect(c.total - before[i].total).toBe(10_000);
      const v = vendorSummaries(c).get(offer.vendorId)!;
      expect(v.total - vendorSummaries(before[i]).get(offer.vendorId)!.total).toBe(10_000);
      const room = (x: typeof c) => groupActive(x, 'room').find((b) => b.ids.includes(f.laser))!.total;
      expect(room(c) - room(before[i])).toBe(10_000);
      const phase = (x: typeof c) => groupActive(x, 'phase').find((b) => b.ids.includes(f.laser))!.total;
      expect(phase(c) - phase(before[i])).toBe(10_000);
    }
  });

  it('scenarios can pick a different offer without changing the master', () => {
    const f = fixture();
    const other = f.d.offers.find((o) => o.itemId === f.lathe && !o.selected)!;
    selectOffer(f.d, f.scenarioId, f.lathe, other.id);
    expect(computeScenario(f.d, f.scenarioId).eff.get(f.lathe)!.offer!.id).toBe(other.id);
    expect(computeScenario(f.d, MASTER_ID).eff.get(f.lathe)!.offer!.id).not.toBe(other.id);
    selectOffer(f.d, MASTER_ID, f.lathe, other.id);
    expect(f.d.offers.filter((o) => o.itemId === f.lathe && o.selected)).toHaveLength(1);
  });

  it('manual unit cost is used when no offer is selected', () => {
    const f = fixture();
    selectOffer(f.d, f.scenarioId, f.lathe, null);
    const c = computeScenario(f.d, f.scenarioId);
    expect(c.eff.get(f.lathe)!.offer).toBeNull();
    expect(c.eff.get(f.lathe)!.unitCost).toBe(f.d.items.find((i) => i.id === f.lathe)!.unitCost);
  });

  it('vendor order list contains only active items for that vendor and matches the vendor summary', () => {
    const f = fixture();
    const vendor = f.d.vendors.find((v) => v.name === 'Precision Tools Inc.')!;
    setIncluded(f.d, f.scenarioId, f.lathe, false);
    const c = computeScenario(f.d, f.scenarioId);
    const lines = vendorOrderLines(c, vendor.id);
    expect(lines.every((l) => c.active.get(l.itemId))).toBe(true);
    expect(lines.find((l) => l.itemId === f.chuck)).toBeUndefined();
    expect(lines.reduce((s, l) => s + l.total, 0)).toBe(vendorSummaries(c).get(vendor.id)!.total);
  });
});

describe('scenarios', () => {
  it('promote applies overrides to the master and clears them', () => {
    const f = fixture();
    setIncluded(f.d, f.scenarioId, f.lathe, false);
    setQuantity(f.d, f.scenarioId, f.saw, 2);
    const scenarioTotal = computeScenario(f.d, f.scenarioId).total;
    promoteScenario(f.d, f.scenarioId);
    expect(computeScenario(f.d, MASTER_ID).total).toBe(scenarioTotal);
    expect(f.d.scenarios.find((s) => s.id === f.scenarioId)!.overrides).toEqual({});
    // The seeded "No metal lathe" scenario's override now equals master and is dropped
    const b = f.d.scenarios.find((s) => s.name.startsWith('Scenario B'))!;
    expect(b.overrides[f.lathe]).toBeUndefined();
  });

  it('deleting an item cleans up offers, children and overrides', () => {
    const f = fixture();
    setQuantity(f.d, f.scenarioId, f.router, 3);
    deleteItem(f.d, f.router);
    expect(f.d.offers.some((o) => o.itemId === f.router)).toBe(false);
    expect(f.d.items.find((i) => i.id === f.dust)!.parentIds).toEqual([f.saw]);
    expect(f.d.scenarios.every((s) => !(f.router in s.overrides))).toBe(true);
  });
});

describe('requirements', () => {
  it('adds up per room, multiplied by quantity, active items only', () => {
    const f = fixture();
    const d: PlannerData = f.d;
    const c = computeScenario(d, MASTER_ID);
    const shop = d.rooms[0];
    const ids = d.items.filter((i) => i.roomId === shop.id).map((i) => i.id);
    const req = requirementTotals(c, ids);
    const v220 = req.find((r) => r.name.startsWith('220V'))!;
    expect(v220.qty).toBe(4); // lathe, router, saw, dust collector
    setIncluded(d, f.scenarioId, f.lathe, false);
    const c2 = computeScenario(d, f.scenarioId);
    expect(requirementTotals(c2, ids).find((r) => r.name.startsWith('220V'))!.qty).toBe(3);
  });
});
