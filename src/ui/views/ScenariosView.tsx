import { signal } from '@preact/signals';
import { computeScenario, scenarioName } from '../../logic/calc';
import { deleteScenario, duplicateScenario, promoteScenario, clearOverride } from '../../logic/ops';
import type { Comparison } from '../../logic/summary';
import { budgetAmount, compareScenarios } from '../../logic/summary';
import type { Cell } from '../../export/export';
import { dollars, exportSheets } from '../../export/export';
import { newScenario } from '../../model/factory';
import { money, moneyDelta } from '../../model/money';
import type { ID, PlannerData, Scenario } from '../../model/types';
import { MASTER_ID } from '../../model/types';
import { confirmDialog, promptDialog } from '../../store/dialogs';
import { activeScenarioId, doc, update } from '../../store/store';
import { Collapsible, ExportButtons, Section } from '../components/common';
import { TextInput } from '../components/inputs';
import { navigate } from '../router';

function overrideLines(d: PlannerData, s: Scenario): string[] {
  const out: string[] = [];
  for (const [itemId, ov] of Object.entries(s.overrides)) {
    const it = d.items.find((i) => i.id === itemId);
    if (!it) continue;
    if (ov.included !== undefined) out.push(`${ov.included ? 'Includes' : 'Excludes'} ${it.name}`);
    if (ov.quantity !== undefined) out.push(`${it.name}: quantity ${ov.quantity} (master ${it.quantity})`);
    if (ov.selectedOfferId !== undefined) {
      const o = d.offers.find((x) => x.id === ov.selectedOfferId);
      const v = o ? d.vendors.find((x) => x.id === o.vendorId)?.name : null;
      out.push(`${it.name}: ${v ? `buy from ${v}` : 'manual price'}`);
    }
  }
  return out;
}

async function duplicate(id: ID) {
  const d = doc.value!;
  const name = await promptDialog({ title: 'Duplicate scenario', label: 'Name', value: `${scenarioName(d, id)} (copy)`, confirm: 'Duplicate' });
  if (!name?.trim()) return;
  let newId = '';
  update((dd) => (newId = duplicateScenario(dd, id, name.trim()).id));
  if (newId) activeScenarioId.value = newId;
}

export function ScenariosView() {
  const d = doc.value!;
  const budget = budgetAmount(d);
  const master = computeScenario(d, MASTER_ID);
  const rows: Array<{ id: ID; s: Scenario | null }> = [{ id: MASTER_ID, s: null }, ...d.scenarios.map((s) => ({ id: s.id, s }))];
  return (
    <div class="page">
      <Section
        title="Scenarios"
        actions={
          <>
            <button class="btn small" onClick={() => navigate('compare')}>
              Compare…
            </button>
            <button
              class="btn primary small"
              onClick={async () => {
                const name = await promptDialog({ title: 'New scenario', label: 'Name', value: `Scenario ${String.fromCharCode(65 + d.scenarios.length + 1)}`, confirm: 'Create' });
                if (!name?.trim()) return;
                const s = newScenario({ name: name.trim() });
                update((dd) => void dd.scenarios.push(s));
                activeScenarioId.value = s.id;
              }}
            >
              + New scenario
            </button>
          </>
        }
      >
        <p class="muted small">
          A scenario changes only which items are in, their quantities and their chosen vendors. Everything else is shared with the master plan.
        </p>
        <div class="scenario-list">
          {rows.map(({ id, s }) => {
            const c = id === MASTER_ID ? master : computeScenario(d, id);
            const left = budget - c.total;
            const isActive = activeScenarioId.value === id;
            const lines = s ? overrideLines(d, s) : [];
            return (
              <div key={id} class={`card scenario-card ${isActive ? 'active' : ''}`}>
                <div class="card-head">
                  {s ? (
                    <TextInput
                      class="title-input"
                      value={s.name}
                      onCommit={(v) => update((dd) => void (dd.scenarios.find((x) => x.id === id)!.name = v.trim() || s.name))}
                    />
                  ) : (
                    <h3>Master plan</h3>
                  )}
                  {isActive ? <span class="badge good">active</span> : <button class="btn small" onClick={() => (activeScenarioId.value = id)}>Make active</button>}
                </div>
                <div class="scenario-figures">
                  <div>
                    <div class="small muted">Total</div>
                    <div class="money big">{money(c.total)}</div>
                    {id !== MASTER_ID && <div class="small muted">{moneyDelta(c.total - master.total)} vs master</div>}
                  </div>
                  <div>
                    <div class="small muted">{left < 0 ? 'Over budget' : 'Remaining'}</div>
                    <div class={`money big ${left < 0 ? 'bad-text' : ''}`}>{money(Math.abs(left))}</div>
                  </div>
                </div>
                {s ? (
                  <>
                    <label class="field">
                      <span>Reasoning / notes</span>
                      <TextInput multiline rows={2} value={s.notes} onCommit={(v) => update((dd) => void (dd.scenarios.find((x) => x.id === id)!.notes = v))} />
                    </label>
                    <Collapsible title={`${lines.length} override${lines.length === 1 ? '' : 's'}`} open={false}>
                      {lines.length === 0 ? (
                        <p class="muted small">Same as the master plan.</p>
                      ) : (
                        <ul class="override-list">
                          {Object.keys(s.overrides).map((itemId) => {
                            const it = d.items.find((i) => i.id === itemId);
                            if (!it) return null;
                            return (
                              <li key={itemId}>
                                {overrideLines(d, { ...s, overrides: { [itemId]: s.overrides[itemId] } }).join('; ')}
                                <button class="btn tiny link" onClick={() => update((dd) => clearOverride(dd, id, itemId))}>
                                  reset
                                </button>
                              </li>
                            );
                          })}
                        </ul>
                      )}
                    </Collapsible>
                  </>
                ) : (
                  <p class="small muted">The baseline. It always exists and can’t be deleted.</p>
                )}
                <div class="card-actions">
                  <button class="btn small" onClick={() => duplicate(id)}>
                    Duplicate
                  </button>
                  {s && (
                    <>
                      <button
                        class="btn small"
                        disabled={lines.length === 0}
                        onClick={async () => {
                          const ok = await confirmDialog({
                            title: `Promote ${s.name}?`,
                            body: (
                              <div>
                                <p>These overrides will be applied to the master plan, and the scenario will then match it:</p>
                                <ul class="change-list">
                                  {lines.map((l, i) => (
                                    <li key={i}>{l}</li>
                                  ))}
                                </ul>
                                <p>
                                  Master total goes from {money(master.total)} to {money(c.total)}.
                                </p>
                              </div>
                            ),
                            confirm: 'Promote to master',
                          });
                          if (ok) update((dd) => promoteScenario(dd, id));
                        }}
                      >
                        Promote to master
                      </button>
                      <button
                        class="btn small danger"
                        onClick={async () => {
                          if (await confirmDialog({ title: `Delete ${s.name}?`, body: 'Its overrides and notes will be removed. Items are not affected.', confirm: 'Delete', danger: true }))
                            update((dd) => deleteScenario(dd, id));
                        }}
                      >
                        Delete
                      </button>
                    </>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      </Section>
    </div>
  );
}

/* ---------- Compare ---------- */

const compareIds = signal<ID[]>([]);

function comparisonSheets(cmp: Comparison, format: 'csv' | 'xlsx'): Array<{ name: string; rows: Cell[][] }> {
  const m = (c: number) => (format === 'xlsx' ? dollars(c) : money(c));
  const totals: Cell[][] = [['', ...cmp.names]];
  totals.push(['Total', ...cmp.totals.map(m)]);
  totals.push(['Budget', ...cmp.names.map(() => m(cmp.budget))]);
  totals.push(['Remaining', ...cmp.remaining.map(m)]);
  for (const g of cmp.subtotals) {
    totals.push([]);
    totals.push([`By ${g.label.toLowerCase()}`, ...cmp.names]);
    for (const r of g.rows) totals.push([r.label, ...r.totals.map(m)]);
  }
  const diffs: Cell[][] = [['Item', 'Difference', ...cmp.names.flatMap((n) => [`${n}: in`, `${n}: qty`, `${n}: vendor`, `${n}: total`])]];
  for (const x of cmp.diffs) {
    diffs.push([
      x.name,
      x.kinds.join(', '),
      ...x.cells.flatMap((c) => [c.active ? 'Yes' : 'No', c.active ? c.quantity : '', c.active ? c.vendor : '', c.active ? m(c.total) : '']),
    ]);
  }
  return [
    { name: 'Totals', rows: totals },
    { name: 'Item differences', rows: diffs },
  ];
}

export function CompareView() {
  const d = doc.value!;
  const all: ID[] = [MASTER_ID, ...d.scenarios.map((s) => s.id)];
  let ids = compareIds.value.filter((x) => all.includes(x));
  if (ids.length < 2) ids = all.slice(0, Math.min(4, Math.max(2, all.length)));
  const toggle = (id: ID, on: boolean) => {
    const next = on ? [...ids, id] : ids.filter((x) => x !== id);
    compareIds.value = all.filter((x) => next.includes(x));
  };
  if (all.length < 2) {
    return (
      <div class="page">
        <Section title="Compare scenarios">
          <p>
            Create a scenario first to compare it with the master plan. <a href="#/scenarios">Go to Scenarios</a>
          </p>
        </Section>
      </div>
    );
  }
  const cmp = compareScenarios(d, ids);
  const best = Math.min(...cmp.totals);
  return (
    <div class="page">
      <Section
        title="Compare scenarios"
        actions={<ExportButtons label="Comparison" onExport={(f) => exportSheets(f, `compare-${cmp.names.join('-vs-')}`, comparisonSheets(cmp, f))} />}
      >
        <div class="compare-picker">
          <span class="muted small">Choose 2–4:</span>
          {all.map((id) => (
            <label key={id} class="check inline">
              <input
                type="checkbox"
                checked={ids.includes(id)}
                disabled={(!ids.includes(id) && ids.length >= 4) || (ids.includes(id) && ids.length <= 2)}
                onChange={(e) => toggle(id, (e.target as HTMLInputElement).checked)}
              />
              {scenarioName(d, id)}
            </label>
          ))}
        </div>
        <table class="data-table compare-table">
          <thead>
            <tr>
              <th />
              {cmp.names.map((n, i) => (
                <th key={i} class="num">
                  {n}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            <tr class="emph">
              <td>Total</td>
              {cmp.totals.map((t, i) => (
                <td key={i} class={`num money ${t === best && cmp.totals.length > 1 ? 'good-text' : ''}`}>
                  {money(t)}
                </td>
              ))}
            </tr>
            <tr>
              <td>Remaining budget ({money(cmp.budget)})</td>
              {cmp.remaining.map((r, i) => (
                <td key={i} class={`num money ${r < 0 ? 'bad-text' : ''}`}>
                  {r < 0 ? `Over by ${money(-r)}` : money(r)}
                </td>
              ))}
            </tr>
            <tr>
              <td>Difference from {cmp.names[0]}</td>
              {cmp.totals.map((t, i) => (
                <td key={i} class="num money muted">
                  {i === 0 ? '—' : moneyDelta(t - cmp.totals[0])}
                </td>
              ))}
            </tr>
            {cmp.subtotals.map((g) => [
              <tr key={`h-${g.dim}`} class="group-row">
                <td colSpan={ids.length + 1}>
                  <strong>By {g.label.toLowerCase()}</strong>
                </td>
              </tr>,
              ...g.rows.map((r) => (
                <tr key={`${g.dim}-${r.key}`}>
                  <td class="indent">{r.label}</td>
                  {r.totals.map((t, i) => (
                    <td key={i} class={`num money ${i > 0 && t !== r.totals[0] ? 'changed' : ''}`}>
                      {money(t)}
                    </td>
                  ))}
                </tr>
              )),
            ])}
          </tbody>
        </table>
      </Section>
      <Section title={`Item differences (${cmp.diffs.length})`}>
        {cmp.diffs.length === 0 ? (
          <p class="muted">These scenarios contain the same items, quantities and vendors.</p>
        ) : (
          <table class="data-table">
            <thead>
              <tr>
                <th>Item</th>
                {cmp.names.map((n, i) => (
                  <th key={i}>{n}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {cmp.diffs.map((x) => (
                <tr key={x.itemId}>
                  <td>
                    <strong>{x.name}</strong>
                    <div class="small muted">{x.kinds.map((k) => ({ presence: 'in/out', quantity: 'quantity', vendor: 'vendor' })[k]).join(', ')}</div>
                  </td>
                  {x.cells.map((c, i) => (
                    <td key={i} class={c.active ? '' : 'inactive'}>
                      {c.active ? (
                        <>
                          <span class="money">{money(c.total)}</span>
                          <div class="small">
                            {c.quantity}× · {c.vendor}
                          </div>
                        </>
                      ) : (
                        <span class="muted">not included</span>
                      )}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </Section>
    </div>
  );
}
