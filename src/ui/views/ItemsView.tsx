import { signal } from '@preact/signals';
import { useMemo, useState } from 'preact/hooks';
import type { Calc } from '../../logic/calc';
import { inactiveReason, scenarioName } from '../../logic/calc';
import { selectOffer, setIncluded, setQuantity } from '../../logic/ops';
import { NONE } from '../../logic/summary';
import type { ColKey, Row, TableState } from '../../logic/table';
import { buildRows, COLUMN_BY_KEY, COLUMNS, DEFAULT_TABLE_STATE, dimOptions, exportRows, rowsTotal } from '../../logic/table';
import { exportSheets } from '../../export/export';
import { newItem } from '../../model/factory';
import { money } from '../../model/money';
import type { ID, Item, PlannerData } from '../../model/types';
import { MASTER_ID, PRIORITIES } from '../../model/types';
import { KEYS, readJSON, writeJSON } from '../../store/prefs';
import { activeScenarioId, calc, openItemId, update } from '../../store/store';
import { ExportButtons, TagChips } from '../components/common';
import { DateInput, MoneyInput, NumberInput, Select, TextInput } from '../components/inputs';

const stored = readJSON<Partial<TableState>>(KEYS.itemsView, {});
export const tableState = signal<TableState>({
  ...DEFAULT_TABLE_STATE,
  ...stored,
  filters: { ...DEFAULT_TABLE_STATE.filters, ...(stored.filters ?? {}) },
  columns: (stored.columns ?? DEFAULT_TABLE_STATE.columns).filter((k) => COLUMN_BY_KEY.has(k)),
});

function setState(patch: Partial<TableState>) {
  tableState.value = { ...tableState.value, ...patch };
  writeJSON(KEYS.itemsView, tableState.value);
}

function setFilter(key: keyof TableState['filters'], v: string | null) {
  setState({ filters: { ...tableState.value.filters, [key]: v } });
}

export function defaultStatusId(d: PlannerData): ID {
  return [...d.statuses].sort((a, b) => a.order - b.order)[0]?.id ?? '';
}

export function addItem(partial: Partial<Item> = {}): ID {
  let id = '';
  update((d) => {
    const it = newItem({ statusId: defaultStatusId(d), ...partial });
    id = it.id;
    d.items.push(it);
  });
  openItemId.value = id;
  return id;
}

function ColumnChooser() {
  const [open, setOpen] = useState(false);
  const st = tableState.value;
  return (
    <div class="dropdown">
      <button class="btn small" onClick={() => setOpen(!open)}>
        Columns ▾
      </button>
      {open && (
        <>
          <div class="dropdown-shield" onClick={() => setOpen(false)} />
          <div class="dropdown-menu">
            {COLUMNS.map((col) => (
              <label key={col.key} class="check">
                <input
                  type="checkbox"
                  checked={st.columns.includes(col.key)}
                  disabled={col.key === 'name'}
                  onChange={(e) => {
                    const on = (e.target as HTMLInputElement).checked;
                    const cols = on
                      ? COLUMNS.map((c) => c.key).filter((k) => k === col.key || st.columns.includes(k))
                      : st.columns.filter((k) => k !== col.key);
                    setState({ columns: cols });
                  }}
                />
                {col.label}
              </label>
            ))}
            <button class="btn small" onClick={() => setState({ columns: DEFAULT_TABLE_STATE.columns })}>
              Reset columns
            </button>
          </div>
        </>
      )}
    </div>
  );
}

function Toolbar({ c, rows }: { c: Calc; rows: Row[] }) {
  const st = tableState.value;
  const d = c.data;
  const f = st.filters;
  const anyFilter = Object.values(f).some(Boolean) || st.search;
  const tagOptions = d.tagGroups.flatMap((g) =>
    d.tags.filter((t) => t.groupId === g.id).map((t) => ({ value: t.id, label: `${g.name}: ${t.name}` })),
  );
  return (
    <div class="toolbar">
      <input
        type="search"
        class="search"
        placeholder="Search items, notes, vendors, part #…"
        value={st.search}
        onInput={(e) => setState({ search: (e.target as HTMLInputElement).value })}
      />
      <Select value={f.tagId} empty="Any tag" options={[...tagOptions, { value: NONE, label: 'No tags' }]} onChange={(v) => setFilter('tagId', v)} />
      <Select
        value={f.roomId}
        empty="Any room"
        options={[...d.rooms.map((r) => ({ value: r.id, label: r.name })), { value: NONE, label: 'Unassigned' }]}
        onChange={(v) => setFilter('roomId', v)}
      />
      <Select
        value={f.vendorId}
        empty="Any vendor"
        options={[...d.vendors.map((v) => ({ value: v.id, label: v.name })), { value: NONE, label: 'No vendor' }]}
        onChange={(v) => setFilter('vendorId', v)}
      />
      <Select
        value={f.statusId}
        empty="Any status"
        options={[...d.statuses].sort((a, b) => a.order - b.order).map((s) => ({ value: s.id, label: s.name }))}
        onChange={(v) => setFilter('statusId', v)}
      />
      <Select
        value={f.phaseId}
        empty="Any phase"
        options={[...[...d.phases].sort((a, b) => a.order - b.order).map((p) => ({ value: p.id, label: p.name })), { value: NONE, label: 'Unscheduled' }]}
        onChange={(v) => setFilter('phaseId', v)}
      />
      <Select
        value={f.priority}
        empty="Any priority"
        options={[...PRIORITIES.map((p) => ({ value: p, label: p })), { value: NONE, label: 'No priority' }]}
        onChange={(v) => setFilter('priority', v)}
      />
      {anyFilter && (
        <button class="btn small link" onClick={() => setState({ search: '', filters: DEFAULT_TABLE_STATE.filters })}>
          Clear filters
        </button>
      )}
      <div class="toolbar-break" />
      <label class="inline">
        Group by
        <Select
          value={st.tree ? 'none' : st.groupBy}
          disabled={st.tree}
          title={st.tree ? 'Grouping is off in tree view' : undefined}
          options={[{ value: 'none', label: 'None' }, ...dimOptions(d)]}
          onChange={(v) => setState({ groupBy: (v ?? 'none') as TableState['groupBy'] })}
        />
      </label>
      <div class="seg">
        <button class={!st.tree ? 'on' : ''} onClick={() => setState({ tree: false })}>
          Flat
        </button>
        <button class={st.tree ? 'on' : ''} onClick={() => setState({ tree: true })}>
          Tree
        </button>
      </div>
      <label class="check inline">
        <input type="checkbox" checked={st.hideInactive} onChange={(e) => setState({ hideInactive: (e.target as HTMLInputElement).checked })} />
        Hide excluded &amp; inactive
      </label>
      <ColumnChooser />
      <div class="spacer" />
      <ExportButtons
        onExport={(fmt) =>
          exportSheets(fmt, `items-${scenarioName(d, c.scenarioId)}`, [{ name: 'Items', rows: exportRows(c, st, rows, fmt) }])
        }
      />
      <button class="btn primary small" onClick={() => addItem()}>
        + Add item
      </button>
    </div>
  );
}

function SortHeader({ k }: { k: ColKey }) {
  const col = COLUMN_BY_KEY.get(k)!;
  const s = tableState.value.sort;
  const on = s?.key === k;
  return (
    <th
      class={`${col.numeric ? 'num' : ''} sortable ${on ? 'sorted' : ''} col-${k}`}
      onClick={() => {
        if (!on) setState({ sort: { key: k, dir: col.numeric ? -1 : 1 } });
        else if (s!.dir === (col.numeric ? -1 : 1)) setState({ sort: { key: k, dir: (s!.dir * -1) as 1 | -1 } });
        else setState({ sort: null });
      }}
      title="Click to sort"
    >
      {col.label}
      {on && <span class="sort-arrow">{s!.dir === 1 ? '▲' : '▼'}</span>}
    </th>
  );
}

function OverrideDot({ on, what }: { on: boolean; what: string }) {
  if (!on) return null;
  return <span class="override-dot" title={`${what} is overridden in this scenario`} />;
}

function Cell({ k, id, c }: { k: ColKey; id: ID; c: Calc }) {
  const e = c.eff.get(id)!;
  const it = e.item;
  const d = c.data;
  const sid = activeScenarioId.value;
  const ov = e.override;
  switch (k) {
    case 'included':
      return (
        <td class="col-included">
          <input
            type="checkbox"
            checked={e.included}
            title={sid === MASTER_ID ? 'Included in the master plan' : 'Included in this scenario'}
            onChange={(ev) => update((dd) => setIncluded(dd, sid, id, (ev.target as HTMLInputElement).checked))}
          />
          <OverrideDot on={ov?.included !== undefined} what="Inclusion" />
        </td>
      );
    case 'name':
      return null; // rendered by the row
    case 'quantity':
      return (
        <td class="num">
          <NumberInput value={e.quantity} step={1} onCommit={(v) => update((dd) => setQuantity(dd, sid, id, v))} class="qty" />
          <OverrideDot on={ov?.quantity !== undefined} what="Quantity" />
        </td>
      );
    case 'unitCost':
      return (
        <td class="num">
          {e.offer ? (
            <span class="money" title="From the selected offer. Edit prices in the item's offers.">
              {money(e.unitCost)}
            </span>
          ) : (
            <MoneyInput
              value={it.unitCost}
              onCommit={(v) =>
                update((dd) => {
                  dd.items.find((x) => x.id === id)!.unitCost = v;
                })
              }
              title="Manual unit cost (no offer selected)"
            />
          )}
        </td>
      );
    case 'total':
      return <td class="num money">{money(e.total)}</td>;
    case 'removal': {
      const r = c.removalCost(id);
      const n = c.removalSet(id).length;
      return (
        <td class="num money" title={n > 1 ? `Includes ${n - 1} dependent item(s)` : undefined}>
          {c.active.get(id) ? money(r) : '—'}
          {n > 1 && <span class="dep-count">+{n - 1}</span>}
        </td>
      );
    }
    case 'vendor': {
      const offers = c.offersByItem.get(id) ?? [];
      if (!offers.length) return <td class="muted">—</td>;
      return (
        <td>
          <Select
            value={e.offer?.id ?? null}
            empty="(manual price)"
            options={offers.map((o) => ({
              value: o.id,
              label: `${d.vendors.find((v) => v.id === o.vendorId)?.name ?? '?'} — ${money(o.unitPrice)}`,
            }))}
            onChange={(v) => update((dd) => selectOffer(dd, sid, id, v))}
          />
          <OverrideDot on={ov?.selectedOfferId !== undefined} what="Vendor" />
        </td>
      );
    }
    case 'room':
      return (
        <td>
          <Select
            value={it.roomId}
            empty="—"
            options={d.rooms.map((r) => ({ value: r.id, label: r.name }))}
            onChange={(v) => update((dd) => void (dd.items.find((x) => x.id === id)!.roomId = v))}
          />
        </td>
      );
    case 'phase':
      return (
        <td>
          <Select
            value={it.phaseId}
            empty="—"
            options={[...d.phases].sort((a, b) => a.order - b.order).map((p) => ({ value: p.id, label: p.name }))}
            onChange={(v) => update((dd) => void (dd.items.find((x) => x.id === id)!.phaseId = v))}
          />
        </td>
      );
    case 'status':
      return (
        <td>
          <Select
            value={it.statusId}
            options={[...d.statuses].sort((a, b) => a.order - b.order).map((s) => ({ value: s.id, label: s.name }))}
            onChange={(v) => v && update((dd) => void (dd.items.find((x) => x.id === id)!.statusId = v))}
          />
        </td>
      );
    case 'priority':
      return (
        <td>
          <Select
            value={it.priority}
            empty="—"
            options={PRIORITIES.map((p) => ({ value: p, label: p }))}
            onChange={(v) => update((dd) => void (dd.items.find((x) => x.id === id)!.priority = v as Item['priority']))}
          />
        </td>
      );
    case 'targetDate':
      return (
        <td>
          <DateInput value={it.targetDate} onCommit={(v) => update((dd) => void (dd.items.find((x) => x.id === id)!.targetDate = v))} />
        </td>
      );
    case 'tags':
      return (
        <td>
          <TagChips data={d} tagIds={it.tagIds} />
        </td>
      );
    case 'costType':
      return (
        <td>
          <Select
            value={it.costType}
            options={[
              { value: 'one-time', label: 'One-time' },
              { value: 'recurring', label: 'Recurring (annual)' },
            ]}
            onChange={(v) => update((dd) => void (dd.items.find((x) => x.id === id)!.costType = v as Item['costType']))}
          />
        </td>
      );
    default: {
      const col = COLUMN_BY_KEY.get(k)!;
      const v = col.text ? col.text(c, id) : col.value(c, id);
      return <td class={col.numeric ? 'num' : ''}>{String(v)}</td>;
    }
  }
}

function ItemRow({ row, c }: { row: Extract<Row, { kind: 'item' }>; c: Calc }) {
  const st = tableState.value;
  const it = c.itemById.get(row.id)!;
  const active = c.active.get(row.id);
  const reason = inactiveReason(c, row.id);
  const kids = c.children.get(row.id)?.length ?? 0;
  return (
    <tr class={`item-row ${active ? '' : 'inactive'} ${openItemId.value === row.id ? 'selected' : ''}`} data-name={it.name}>
      {st.columns.map((k) =>
        k === 'name' ? (
          <td key={k} class="col-name">
            <div class="name-cell" style={{ paddingLeft: `${row.depth * 20}px` }}>
              {row.depth > 0 && <span class="tree-elbow">└</span>}
              <TextInput
                class="name-input"
                value={it.name}
                onCommit={(v) => update((dd) => void (dd.items.find((x) => x.id === row.id)!.name = v.trim() || it.name))}
              />
              {row.shared && (
                <span class="badge shared" title="This item has more than one parent">
                  shared
                </span>
              )}
              {!st.tree && it.parentIds.length > 0 && (
                <span class="badge child" title={`Child of ${it.parentIds.map((p) => c.itemById.get(p)?.name).join(', ')}`}>
                  ↳ {it.parentIds.length === 1 ? c.itemById.get(it.parentIds[0])?.name : `${it.parentIds.length} parents`}
                </span>
              )}
              {kids > 0 && !st.tree && (
                <span class="badge" title="Number of child items">
                  {kids} child{kids > 1 ? 'ren' : ''}
                </span>
              )}
              {it.costType === 'recurring' && (
                <span class="badge recurring" title="Recurring annual cost">
                  /yr
                </span>
              )}
              <button class="open-btn" title="Open details" onClick={() => (openItemId.value = row.id)}>
                Details →
              </button>
            </div>
            {reason && <div class="reason">{reason}</div>}
          </td>
        ) : (
          <Cell key={k} k={k} id={row.id} c={c} />
        ),
      )}
    </tr>
  );
}

export function ItemsView() {
  const c = calc.value!;
  const st = tableState.value;
  const rows = useMemo(() => buildRows(c, st), [c, st]);
  const total = rowsTotal(c, rows);
  const itemCount = new Set(rows.filter((r) => r.kind === 'item').map((r) => (r as { id: ID }).id)).size;
  const cols = st.columns;
  const totalIdx = cols.indexOf('total');
  return (
    <div class="items-view">
      <Toolbar c={c} rows={rows} />
      {activeScenarioId.value !== MASTER_ID && (
        <div class="scenario-banner">
          Editing <strong>{scenarioName(c.data, c.scenarioId)}</strong>: inclusion, quantity and vendor changes apply to this scenario
          only (marked <span class="override-dot" />). Everything else is shared with all scenarios.
        </div>
      )}
      <div class="table-wrap">
        <table class="items-table">
          <thead>
            <tr>
              {cols.map((k) => (
                <SortHeader key={k} k={k} />
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map((r) =>
              r.kind === 'group' ? (
                <tr key={`g-${r.key}`} class="group-row">
                  <td colSpan={totalIdx > 0 ? totalIdx : cols.length}>
                    <strong>{r.label}</strong> <span class="muted">({r.count})</span>
                  </td>
                  {totalIdx > 0 && <td class="num money">{money(r.total)}</td>}
                  {totalIdx > 0 && cols.length - totalIdx - 1 > 0 && <td colSpan={cols.length - totalIdx - 1} />}
                </tr>
              ) : (
                <ItemRow key={r.path} row={r} c={c} />
              ),
            )}
            {rows.length === 0 && (
              <tr>
                <td colSpan={cols.length} class="empty">
                  {c.data.items.length ? 'No items match the filters.' : 'No items yet. Click “Add item” to start.'}
                </td>
              </tr>
            )}
          </tbody>
          <tfoot>
            <tr>
              <td colSpan={totalIdx > 0 ? totalIdx : cols.length}>
                {itemCount} item{itemCount === 1 ? '' : 's'} shown · total of active items
              </td>
              {totalIdx > 0 && <td class="num money">{money(total)}</td>}
              {totalIdx > 0 && cols.length - totalIdx - 1 > 0 && <td colSpan={cols.length - totalIdx - 1} />}
            </tr>
          </tfoot>
        </table>
      </div>
    </div>
  );
}
