import { scenarioName } from '../../logic/calc';
import { NONE, formatReqs, groupActive, requirementTotals, fmtQty } from '../../logic/summary';
import type { Cell } from '../../export/export';
import { dollars, exportSheets } from '../../export/export';
import { money } from '../../model/money';
import type { ID } from '../../model/types';
import { calc } from '../../store/store';
import { Empty, ExportButtons, ItemLink, Section } from '../components/common';
import { href } from '../router';
import { addItem } from './ItemsView';

export function RoomsView() {
  const c = calc.value!;
  const d = c.data;
  // All items (active and not) per room; totals and requirements use active items only.
  const roomKeys = [...d.rooms.map((r) => r.id), NONE];
  const itemsIn = (key: string) => d.items.filter((it) => (it.roomId ?? NONE) === key).map((it) => it.id);
  const totals = new Map(groupActive(c, 'room', true).map((b) => [b.key, b.total]));

  const doExport = (format: 'csv' | 'xlsx') => {
    const m = (cents: number) => (format === 'xlsx' ? dollars(cents) : money(cents));
    const sheets = roomKeys
      .filter((k) => k !== NONE || itemsIn(k).length)
      .map((key) => {
        const name = key === NONE ? 'Unassigned' : d.rooms.find((r) => r.id === key)!.name;
        const ids = itemsIn(key).filter((id) => c.active.get(id));
        const rows: Cell[][] = [['Item', 'Quantity', 'Total', 'Requirements (per unit)']];
        for (const id of ids) {
          const e = c.eff.get(id)!;
          rows.push([
            e.item.name,
            e.quantity,
            m(e.total),
            e.item.requirements
              .map((r) => `${fmtQty(r.qty)}× ${d.requirements.find((q) => q.id === r.requirementId)?.name ?? ''}${r.note ? ` (${r.note})` : ''}`)
              .join('; '),
          ]);
        }
        rows.push(['Room total', '', m(totals.get(key) ?? 0), '']);
        rows.push([]);
        rows.push(['Infrastructure requirement', 'Total quantity', 'Unit', '']);
        for (const r of requirementTotals(c, ids)) rows.push([r.name, r.qty, r.unit, '']);
        return { name, rows };
      });
    return exportSheets(format, `rooms-${scenarioName(d, c.scenarioId)}`, sheets);
  };

  return (
    <div class="page">
      <Section
        title="Rooms"
        actions={
          <>
            <ExportButtons label="Room list" onExport={doExport} />
            <a class="btn small" href={href('settings')}>
              Edit rooms
            </a>
          </>
        }
      >
        {d.rooms.length === 0 && <Empty>No rooms yet. Add them in Settings.</Empty>}
        <div class="card-grid">
          {roomKeys.map((key) => {
            const ids = itemsIn(key);
            if (key === NONE && ids.length === 0) return null;
            const room = d.rooms.find((r) => r.id === key);
            const reqs = requirementTotals(c, ids);
            return (
              <RoomCard key={key} roomId={key === NONE ? null : key} name={room?.name ?? 'Unassigned'} notes={room?.notes ?? ''} ids={ids} total={totals.get(key) ?? 0} reqText={formatReqs(reqs)} reqs={reqs} />
            );
          })}
        </div>
      </Section>
    </div>
  );
}

function RoomCard(props: {
  roomId: ID | null;
  name: string;
  notes: string;
  ids: ID[];
  total: number;
  reqText: string;
  reqs: ReturnType<typeof requirementTotals>;
}) {
  const c = calc.value!;
  const activeCount = props.ids.filter((id) => c.active.get(id)).length;
  return (
    <div class="card room-card">
      <div class="card-head">
        <h3>{props.name}</h3>
        <span class="money big">{money(props.total)}</span>
      </div>
      {props.notes && <p class="small muted">{props.notes}</p>}
      <div class="req-summary">
        <div class="sub-title">Infrastructure needed</div>
        {props.reqs.length === 0 ? (
          <span class="muted small">None</span>
        ) : (
          <ul class="req-list">
            {props.reqs.map((r) => (
              <li key={r.requirementId}>
                <strong>{fmtQty(r.qty)}×</strong> {r.name}
              </li>
            ))}
          </ul>
        )}
      </div>
      <div class="sub-title">
        Items ({activeCount} active{props.ids.length > activeCount ? `, ${props.ids.length - activeCount} out` : ''})
      </div>
      <table class="mini">
        <tbody>
          {props.ids.map((id) => {
            const e = c.eff.get(id)!;
            return (
              <tr key={id} class={c.active.get(id) ? '' : 'inactive'}>
                <td>
                  <ItemLink id={id} calc={c} showReason />
                </td>
                <td class="num">{e.quantity}×</td>
                <td class="num money">{money(e.total)}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
      <button class="btn small link" onClick={() => addItem({ roomId: props.roomId })}>
        + Add item here
      </button>
    </div>
  );
}
