import { scenarioName } from '../../logic/calc';
import type { GroupDim } from '../../logic/summary';
import { budgetAmount, committedSplit, dimLabel, groupActive } from '../../logic/summary';
import { money } from '../../model/money';
import { calc, update } from '../../store/store';
import { Bar, Section, Stat } from '../components/common';
import { MoneyInput, TextInput } from '../components/inputs';

function Breakdown({ dim, total }: { dim: GroupDim; total: number }) {
  const c = calc.value!;
  const buckets = groupActive(c, dim);
  const isTag = dim.startsWith('tagGroup:');
  return (
    <div class="card">
      <h3>By {dimLabel(c.data, dim).toLowerCase()}</h3>
      {isTag && <p class="small muted">Items with several tags in this group count under each tag.</p>}
      <table class="mini breakdown">
        <tbody>
          {buckets.map((b) => (
            <tr key={b.key}>
              <td>{b.label}</td>
              <td class="num muted small">{b.count}</td>
              <td class="bar-cell">
                <Bar value={b.total} max={total} />
              </td>
              <td class="num money">{money(b.total)}</td>
            </tr>
          ))}
          {buckets.length === 0 && (
            <tr>
              <td class="muted">No active items.</td>
            </tr>
          )}
        </tbody>
      </table>
    </div>
  );
}

export function BudgetView() {
  const c = calc.value!;
  const d = c.data;
  const b = d.budgets[0];
  const budget = budgetAmount(d);
  const left = budget - c.total;
  const over = left < 0;
  const { committed, planned } = committedSplit(c);
  const committedNames = d.statuses.filter((s) => s.committed).map((s) => s.name);
  const editBudget = (fn: (x: typeof b) => void) =>
    update((dd) => {
      if (!dd.budgets[0]) return;
      fn(dd.budgets[0]);
    });
  return (
    <div class="page">
      <Section title={<>Budget · <span class="muted">{scenarioName(d, c.scenarioId)}</span></>}>
        {over && (
          <div class="alert bad" role="alert">
            <strong>Over budget by {money(-left)}.</strong> This scenario’s total is {money(c.total)} against a budget of {money(budget)}.
          </div>
        )}
        <div class="stats">
          <div class="stat editable">
            <div class="stat-label">Budget</div>
            <MoneyInput class="stat-input" value={budget} onCommit={(v) => editBudget((x) => (x.amount = v))} />
            <div class="stat-sub">
              <TextInput value={b.name} onCommit={(v) => editBudget((x) => (x.name = v))} class="plain" />
            </div>
          </div>
          <Stat label="Scenario total" value={c.total} sub={`${[...c.active.values()].filter(Boolean).length} active items`} />
          <Stat label={over ? 'Over budget' : 'Remaining'} value={Math.abs(left)} tone={over ? 'bad' : 'good'} sub={budget ? `${((c.total / budget) * 100).toFixed(1)}% of budget used` : 'Set a budget amount'} />
        </div>
        <div class="budget-meter">
          <div class="meter">
            <span class="committed" style={{ width: `${budget ? Math.min(100, (committed / Math.max(budget, c.total)) * 100) : 0}%` }} />
            <span class="planned" style={{ width: `${budget ? Math.min(100, (planned / Math.max(budget, c.total)) * 100) : 0}%` }} />
            {budget > 0 && c.total > budget && <i class="budget-mark" style={{ left: `${(budget / c.total) * 100}%` }} title="Budget" />}
          </div>
          <div class="meter-legend small">
            <span>
              <i class="key committed" /> Committed {money(committed)}
            </span>
            <span>
              <i class="key planned" /> Planned {money(planned)}
            </span>
            <span class="muted">Committed = {committedNames.join(', ') || 'no statuses (set in Settings)'}</span>
          </div>
        </div>
        <div class="stats">
          <Stat label="One-time costs" value={c.oneTimeTotal} />
          <Stat label="Recurring costs (per year)" value={c.recurringTotal} sub="Consumables & subscriptions; the first year is included in the total" />
        </div>
        <label class="field">
          <span>Budget notes</span>
          <TextInput multiline rows={2} value={b.notes} onCommit={(v) => editBudget((x) => (x.notes = v))} />
        </label>
      </Section>
      <Section title="Subtotals">
        <div class="card-grid">
          {d.tagGroups.map((g) => (
            <Breakdown key={g.id} dim={`tagGroup:${g.id}`} total={c.total} />
          ))}
          <Breakdown dim="room" total={c.total} />
          <Breakdown dim="phase" total={c.total} />
          <Breakdown dim="status" total={c.total} />
        </div>
      </Section>
    </div>
  );
}
