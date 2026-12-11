import { describe, expect, it } from 'vitest';
import { migrate, SchemaTooNewError } from '../src/model/migrations';
import { seedPlanner } from '../src/model/seed';
import { parseMoney, money } from '../src/model/money';
import { commitMessage, describeChanges, versionDiff } from '../src/logic/changes';
import { setIncluded } from '../src/logic/ops';
import { SCHEMA_VERSION } from '../src/model/types';

describe('migrations', () => {
  it('round-trips the seed unchanged', () => {
    const d = seedPlanner();
    expect(migrate(JSON.parse(JSON.stringify(d)))).toEqual(d);
  });

  it('upgrades a file with no schemaVersion and fills defaults', () => {
    const d = migrate({ items: [{ id: 'a', name: 'Thing', parentIds: ['missing'] }] });
    expect(d.schemaVersion).toBe(SCHEMA_VERSION);
    expect(d.items[0].quantity).toBe(1);
    expect(d.items[0].parentIds).toEqual([]);
    expect(d.statuses.length).toBeGreaterThan(0);
    expect(d.items[0].statusId).toBe(d.statuses[0].id);
    expect(d.budgets).toHaveLength(1);
  });

  it('refuses files from a newer app', () => {
    expect(() => migrate({ schemaVersion: SCHEMA_VERSION + 1 })).toThrow(SchemaTooNewError);
  });

  it('keeps at most one selected offer per item', () => {
    const d = seedPlanner();
    for (const o of d.offers) o.selected = true;
    const m = migrate(JSON.parse(JSON.stringify(d)));
    for (const it of m.items) expect(m.offers.filter((o) => o.itemId === it.id && o.selected).length).toBeLessThanOrEqual(1);
  });
});

describe('money', () => {
  it('parses and formats', () => {
    expect(parseMoney('$1,234.56')).toBe(123456);
    expect(parseMoney('12')).toBe(1200);
    expect(parseMoney('0.1')).toBe(10);
    expect(parseMoney('abc')).toBeNull();
    expect(money(123456)).toBe('$1,234.56');
  });
});

describe('commit messages', () => {
  it('describes scenario and price changes', () => {
    const before = seedPlanner();
    const after = structuredClone(before);
    const lathe = after.items.find((i) => i.name.startsWith('Metal lathe'))!;
    const chuck = after.items.find((i) => i.name.startsWith('4-jaw'))!;
    const scenarioC = after.scenarios[1];
    setIncluded(after, scenarioC.id, lathe.id, false);
    chuck.unitCost = 1234;
    const msg = commitMessage(before, after);
    expect(msg.split('\n')[0]).toBe(`Removed ${lathe.name} from ${scenarioC.name}; updated price of ${chuck.name}`);
  });

  it('summarises long change lists', () => {
    const before = seedPlanner();
    const after = structuredClone(before);
    after.items.forEach((i) => (i.notes += ' x'));
    const msg = commitMessage(before, after);
    const [summary] = msg.split('\n');
    expect(summary.length).toBeLessThanOrEqual(90);
    expect(summary).toMatch(/and \d+ more$/);
    expect(msg.split('\n').filter((l) => l.startsWith('- '))).toHaveLength(after.items.length);
  });

  it('reports no-op as a generic update', () => {
    const d = seedPlanner();
    expect(describeChanges(d, structuredClone(d))).toEqual([]);
  });

  it('version diff lists added, removed and changed items and totals', () => {
    const old = seedPlanner();
    const cur = structuredClone(old);
    cur.items = cur.items.filter((i) => !i.name.startsWith('Workbench'));
    cur.items[0].quantity = 2;
    const v = versionDiff(old, cur);
    expect(v.removed).toEqual(['Workbench (maple top)']);
    expect(v.changed).toContain(cur.items[0].name);
    expect(v.totalAfter).not.toBe(v.totalBefore);
  });
});

describe('seed file', () => {
  it('seed/planner.json is a valid, current planner file', async () => {
    const { readFileSync } = await import('node:fs');
    const raw = JSON.parse(readFileSync(new URL('../seed/planner.json', import.meta.url), 'utf8'));
    const d = migrate(raw);
    expect(d).toEqual(raw);
    expect(d.items.some((i) => i.parentIds.length === 2)).toBe(true);
    expect(d.rooms).toHaveLength(2);
    expect(d.phases).toHaveLength(2);
    expect(d.budgets).toHaveLength(1);
  });
});
