import { useEffect, useState } from 'preact/hooks';
import type { Calc } from '../../logic/calc';
import { checkAddParent, descendants, inactiveReason, scenarioName } from '../../logic/calc';
import { addParent, clearOverride, deleteItem, deleteOffer, removeParent, selectOffer, setIncluded, setQuantity } from '../../logic/ops';
import { newOffer, newVendor } from '../../model/factory';
import { uuid } from '../../model/ids';
import { money, moneyDelta } from '../../model/money';
import type { ID, Item, ItemOverride, Offer, PlannerData } from '../../model/types';
import { MASTER_ID, PRIORITIES } from '../../model/types';
import { confirmDialog, promptDialog } from '../../store/dialogs';
import { activeScenarioId, calc, openItemId, update } from '../../store/store';
import { href } from '../router';
import { Markdown } from '../components/Markdown';
import { DateInput, MoneyInput, NumberInput, Select, TextInput } from '../components/inputs';
import { ItemLink } from '../components/common';

function editItem(id: ID, fn: (it: Item, d: PlannerData) => void) {
  update((d) => {
    const it = d.items.find((x) => x.id === id);
    if (it) fn(it, d);
  });
}

function ResetOverride({ id, k, ov }: { id: ID; k: keyof ItemOverride; ov: ItemOverride | null }) {
  const sid = activeScenarioId.value;
  if (sid === MASTER_ID || ov?.[k] === undefined) return null;
  return (
    <button class="btn tiny link" title="Use the master plan value" onClick={() => update((d) => clearOverride(d, sid, id, k))}>
      reset to master
    </button>
  );
}

function ScenarioFields({ c, id }: { c: Calc; id: ID }) {
  const e = c.eff.get(id)!;
  const sid = activeScenarioId.value;
  const inScenario = sid !== MASTER_ID;
  return (
    <div class="panel-block scenario-fields">
      <div class="block-title">
        {inScenario ? (
          <>
            In scenario <strong>{scenarioName(c.data, sid)}</strong>
          </>
        ) : (
          'In the master plan'
        )}
      </div>
      <div class="grid2">
        <label class="field check">
          <input type="checkbox" checked={e.included} onChange={(ev) => update((d) => setIncluded(d, sid, id, (ev.target as HTMLInputElement).checked))} />
          Included
          {e.override?.included !== undefined && <span class="override-dot" />}
          <ResetOverride id={id} k="included" ov={e.override} />
        </label>
        <label class="field">
          <span>
            Quantity {e.override?.quantity !== undefined && <span class="override-dot" />}
            <ResetOverride id={id} k="quantity" ov={e.override} />
          </span>
          <NumberInput value={e.quantity} onCommit={(v) => update((d) => setQuantity(d, sid, id, v))} />
        </label>
      </div>
      {inScenario && e.override && (
        <p class="small muted">
          Master plan: {e.item.included ? 'included' : 'excluded'}, qty {e.item.quantity}.
        </p>
      )}
    </div>
  );
}

function CostBlock({ c, id }: { c: Calc; id: ID }) {
  const e = c.eff.get(id)!;
  const it = e.item;
  const removal = c.removalSet(id);
  return (
    <div class="panel-block">
      <div class="block-title">Cost</div>
      <div class="cost-summary">
        <div>
          <div class="muted small">Own total</div>
          <div class="big money">{money(e.total)}</div>
          <div class="small muted">
            {e.quantity} × {money(e.unitCost)}
            {e.extraTotal ? ` + ${money(e.extraTotal)} extra` : ''}
            {it.costType === 'recurring' ? ' per year' : ''}
          </div>
        </div>
        <div>
          <div class="muted small">Removal cost</div>
          <div class="big money">{c.active.get(id) ? money(c.removalCost(id)) : '—'}</div>
          <div class="small muted">
            {c.active.get(id)
              ? removal.length > 1
                ? `Takes out ${removal.length - 1} dependent item${removal.length > 2 ? 's' : ''}`
                : 'No dependents would drop'
              : 'Not active in this scenario'}
          </div>
        </div>
      </div>
      <div class="grid2">
        <label class="field">
          <span>Manual unit cost {e.offer && <span class="muted">(not used: an offer is selected)</span>}</span>
          <MoneyInput value={it.unitCost} onCommit={(v) => editItem(id, (x) => (x.unitCost = v))} />
        </label>
        <label class="field">
          <span>Cost type</span>
          <Select
            value={it.costType}
            options={[
              { value: 'one-time', label: 'One-time' },
              { value: 'recurring', label: 'Recurring (annual cost)' },
            ]}
            onChange={(v) => editItem(id, (x) => (x.costType = v as Item['costType']))}
          />
        </label>
      </div>
      <div class="sub-title">Extra costs (freight, installation…), added once to the item total</div>
      <table class="mini">
        <tbody>
          {it.extraCosts.map((x) => (
            <tr key={x.id}>
              <td>
                <TextInput value={x.label} placeholder="Label" onCommit={(v) => editItem(id, (i) => (i.extraCosts.find((y) => y.id === x.id)!.label = v))} />
              </td>
              <td class="num">
                <MoneyInput value={x.amount} onCommit={(v) => editItem(id, (i) => (i.extraCosts.find((y) => y.id === x.id)!.amount = v))} />
              </td>
              <td>
                <button class="btn tiny danger-text" title="Remove" onClick={() => editItem(id, (i) => (i.extraCosts = i.extraCosts.filter((y) => y.id !== x.id)))}>
                  ✕
                </button>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      <button class="btn small" onClick={() => editItem(id, (i) => i.extraCosts.push({ id: uuid(), label: 'Freight', amount: 0 }))}>
        + Extra cost
      </button>
    </div>
  );
}

function OffersBlock({ c, id }: { c: Calc; id: ID }) {
  const e = c.eff.get(id)!;
  const d = c.data;
  const sid = activeScenarioId.value;
  const offers = c.offersByItem.get(id) ?? [];
  const cheapest = offers.length ? Math.min(...offers.map((o) => o.unitPrice)) : 0;
  const editOffer = (oid: ID, fn: (o: Offer) => void) =>
    update((dd) => {
      const o = dd.offers.find((x) => x.id === oid);
      if (o) fn(o);
    });
  const addOffer = async (vendorId: string) => {
    let vid = vendorId;
    if (vid === '__new__') {
      const name = await promptDialog({ title: 'New vendor', label: 'Vendor name', confirm: 'Add vendor' });
      if (!name?.trim()) return;
      const v = newVendor({ name: name.trim() });
      vid = v.id;
      update((dd) => void dd.vendors.push(v));
    }
    update((dd) => {
      const hasSelected = dd.offers.some((o) => o.itemId === id && o.selected);
      const it = dd.items.find((x) => x.id === id)!;
      dd.offers.push(
        newOffer({ itemId: id, vendorId: vid, unitPrice: it.unitCost, selected: !hasSelected, dateChecked: new Date().toISOString().slice(0, 10) }),
      );
    });
  };
  return (
    <div class="panel-block">
      <div class="block-title">
        Offers <span class="muted small">compare vendor prices; the selected one sets the unit cost</span>
        <ResetOverride id={id} k="selectedOfferId" ov={e.override} />
      </div>
      {offers.length === 0 && <p class="muted small">No offers yet. The manual unit cost is used.</p>}
      {offers.length > 0 && (
        <table class="offers-table">
          <thead>
            <tr>
              <th title={sid === MASTER_ID ? 'Selected in master plan' : 'Selected in this scenario'}>Use</th>
              <th>Vendor</th>
              <th class="num">Unit price</th>
              <th>Part #</th>
              <th />
            </tr>
          </thead>
          <tbody>
            <tr class={!e.offer ? 'selected' : ''}>
              <td>
                <input type="radio" name={`offer-${id}`} checked={!e.offer} onChange={() => update((dd) => selectOffer(dd, sid, id, null))} />
              </td>
              <td colSpan={4} class="muted">
                None: use manual unit cost ({money(e.item.unitCost)})
              </td>
            </tr>
            {offers.map((o) => {
              const isSel = e.offer?.id === o.id;
              const isCheapest = o.unitPrice === cheapest && offers.length > 1;
              return [
                <tr key={o.id} class={`${isSel ? 'selected' : ''} ${isCheapest ? 'cheapest' : ''}`}>
                  <td>
                    <input type="radio" name={`offer-${id}`} checked={isSel} onChange={() => update((dd) => selectOffer(dd, sid, id, o.id))} />
                  </td>
                  <td>
                    <Select
                      value={o.vendorId}
                      options={d.vendors.map((v) => ({ value: v.id, label: v.name }))}
                      onChange={(v) => v && editOffer(o.id, (x) => (x.vendorId = v))}
                    />
                    <a class="small" href={href('vendors', o.vendorId)}>
                      vendor →
                    </a>
                  </td>
                  <td class="num">
                    <MoneyInput value={o.unitPrice} onCommit={(v) => editOffer(o.id, (x) => (x.unitPrice = v))} />
                    {isCheapest && <span class="badge good">cheapest</span>}
                    {!isCheapest && offers.length > 1 && <span class="small muted">{moneyDelta(o.unitPrice - cheapest)}</span>}
                  </td>
                  <td>
                    <TextInput value={o.partNumber} placeholder="SKU" onCommit={(v) => editOffer(o.id, (x) => (x.partNumber = v))} />
                  </td>
                  <td>
                    <button
                      class="btn tiny danger-text"
                      title="Delete offer"
                      onClick={async () => {
                        const vname = d.vendors.find((v) => v.id === o.vendorId)?.name;
                        if (await confirmDialog({ title: 'Delete offer?', body: `Delete the ${vname} offer for this item?`, confirm: 'Delete', danger: true }))
                          update((dd) => deleteOffer(dd, o.id));
                      }}
                    >
                      ✕
                    </button>
                  </td>
                </tr>,
                <tr key={`${o.id}-2`} class={`offer-sub ${isSel ? 'selected' : ''}`}>
                  <td />
                  <td colSpan={4}>
                    <div class="offer-sub-fields">
                      <TextInput value={o.url} placeholder="Product URL" onCommit={(v) => editOffer(o.id, (x) => (x.url = v.trim()))} />
                      {/^https?:\/\//i.test(o.url) && (
                        <a href={o.url} target="_blank" rel="noopener noreferrer" class="btn tiny">
                          open
                        </a>
                      )}
                      <label class="small muted nowrap" title="Date the price was checked">
                        Checked <DateInput value={o.dateChecked} onCommit={(v) => editOffer(o.id, (x) => (x.dateChecked = v))} />
                      </label>
                    </div>
                    <TextInput value={o.notes} placeholder="Notes: quote #, lead time…" onCommit={(v) => editOffer(o.id, (x) => (x.notes = v))} />
                  </td>
                </tr>,
              ];
            })}
          </tbody>
        </table>
      )}
      <Select
        class="add-select"
        value={null}
        empty="+ Add offer from…"
        options={[...d.vendors.map((v) => ({ value: v.id, label: v.name })), { value: '__new__', label: 'New vendor…' }]}
        onChange={(v) => v && addOffer(v)}
      />
    </div>
  );
}

function DependencyBlock({ c, id }: { c: Calc; id: ID }) {
  const it = c.itemById.get(id)!;
  const d = c.data;
  const [error, setError] = useState('');
  useEffect(() => setError(''), [id]);
  const kids = c.children.get(id) ?? [];
  const desc = descendants(d.items, id);
  const candidates = d.items
    .filter((x) => x.id !== id && !it.parentIds.includes(x.id))
    .sort((a, b) => a.name.localeCompare(b.name));
  return (
    <div class="panel-block">
      <div class="block-title">Dependencies</div>
      <div class="sub-title">Parents (this item stays active while at least one parent is active)</div>
      {it.parentIds.length === 0 && <p class="muted small">None: a top-level item.</p>}
      <ul class="dep-list">
        {it.parentIds.map((p) => (
          <li key={p}>
            <ItemLink id={p} calc={c} />
            {!c.active.get(p) && <span class="badge warn">inactive</span>}
            <button class="btn tiny link" onClick={() => update((dd) => removeParent(dd, id, p))}>
              remove
            </button>
          </li>
        ))}
      </ul>
      <Select
        class="add-select"
        value={null}
        empty="+ Add parent…"
        options={candidates.map((x) => ({ value: x.id, label: desc.has(x.id) ? `${x.name} (descendant: not allowed)` : x.name }))}
        onChange={(v) => {
          if (!v) return;
          const err = checkAddParent(d.items, id, v);
          if (err) {
            setError(err);
            return;
          }
          setError('');
          update((dd) => addParent(dd, id, v));
        }}
      />
      {error && <p class="error-text small">{error}</p>}
      <div class="sub-title">Children (go inactive when all their parents are out)</div>
      {kids.length === 0 && <p class="muted small">None.</p>}
      <ul class="dep-list">
        {kids.map((k) => {
          const child = c.itemById.get(k)!;
          const goes = c.removalSet(id).includes(k);
          return (
            <li key={k}>
              <ItemLink id={k} calc={c} />
              <span class="money small">{money(c.eff.get(k)!.total)}</span>
              {child.parentIds.length > 1 && (
                <span class="badge shared" title={`Also needed by ${child.parentIds.filter((p) => p !== id).map((p) => c.itemById.get(p)?.name).join(', ')}`}>
                  shared
                </span>
              )}
              {c.active.get(id) && !goes && <span class="small muted">stays (another parent is active)</span>}
              {!c.active.get(k) && <span class="small muted">{inactiveReason(c, k)}</span>}
            </li>
          );
        })}
      </ul>
      <select
        class="add-select"
        value=""
        onChange={(ev) => {
          const v = (ev.target as HTMLSelectElement).value;
          (ev.target as HTMLSelectElement).value = '';
          if (!v) return;
          const err = checkAddParent(d.items, v, id);
          if (err) {
            setError(err);
            return;
          }
          setError('');
          update((dd) => addParent(dd, v, id));
        }}
      >
        <option value="">+ Add child…</option>
        {d.items
          .filter((x) => x.id !== id && !x.parentIds.includes(id))
          .sort((a, b) => a.name.localeCompare(b.name))
          .map((x) => (
            <option key={x.id} value={x.id}>
              {x.name}
            </option>
          ))}
      </select>
    </div>
  );
}

function PlanningBlock({ c, id }: { c: Calc; id: ID }) {
  const it = c.itemById.get(id)!;
  const d = c.data;
  return (
    <div class="panel-block">
      <div class="block-title">Planning</div>
      <div class="grid3">
        <label class="field">
          <span>Status</span>
          <Select
            value={it.statusId}
            options={[...d.statuses].sort((a, b) => a.order - b.order).map((s) => ({ value: s.id, label: s.name }))}
            onChange={(v) => v && editItem(id, (x) => (x.statusId = v))}
          />
        </label>
        <label class="field">
          <span>Priority</span>
          <Select value={it.priority} empty="—" options={PRIORITIES.map((p) => ({ value: p, label: p }))} onChange={(v) => editItem(id, (x) => (x.priority = v as Item['priority']))} />
        </label>
        <label class="field">
          <span>Room</span>
          <Select value={it.roomId} empty="Unassigned" options={d.rooms.map((r) => ({ value: r.id, label: r.name }))} onChange={(v) => editItem(id, (x) => (x.roomId = v))} />
        </label>
        <label class="field">
          <span>Phase</span>
          <Select
            value={it.phaseId}
            empty="Unscheduled"
            options={[...d.phases].sort((a, b) => a.order - b.order).map((p) => ({ value: p.id, label: p.name }))}
            onChange={(v) => editItem(id, (x) => (x.phaseId = v))}
          />
        </label>
        <label class="field">
          <span>Target date</span>
          <DateInput value={it.targetDate} onCommit={(v) => editItem(id, (x) => (x.targetDate = v))} />
        </label>
      </div>
      <div class="sub-title">Tags</div>
      {d.tagGroups.map((g) => {
        const tags = d.tags.filter((t) => t.groupId === g.id);
        return (
          <div key={g.id} class="tag-group-row">
            <span class="tag-group-name" style={{ color: g.color }}>
              {g.name}
            </span>
            {tags.length === 0 && <span class="muted small">No tags in this group (add them in Settings).</span>}
            {tags.map((t) => {
              const on = it.tagIds.includes(t.id);
              return (
                <button
                  key={t.id}
                  class={`chip toggle ${on ? 'on' : ''}`}
                  style={{ '--chip': g.color }}
                  onClick={() => editItem(id, (x) => (x.tagIds = on ? x.tagIds.filter((y) => y !== t.id) : [...x.tagIds, t.id]))}
                >
                  {t.name}
                </button>
              );
            })}
          </div>
        );
      })}
    </div>
  );
}

function RequirementsBlock({ c, id }: { c: Calc; id: ID }) {
  const it = c.itemById.get(id)!;
  const d = c.data;
  return (
    <div class="panel-block">
      <div class="block-title">
        Infrastructure requirements <span class="muted small">per unit; multiplied by quantity in room totals</span>
      </div>
      <table class="mini">
        <tbody>
          {it.requirements.map((r) => (
            <tr key={r.id}>
              <td class="num" style={{ width: '70px' }}>
                <NumberInput value={r.qty} step={1} onCommit={(v) => editItem(id, (x) => (x.requirements.find((y) => y.id === r.id)!.qty = v))} />
              </td>
              <td>
                <Select
                  value={r.requirementId}
                  options={d.requirements.map((q) => ({ value: q.id, label: q.name }))}
                  onChange={(v) => v && editItem(id, (x) => (x.requirements.find((y) => y.id === r.id)!.requirementId = v))}
                />
              </td>
              <td>
                <TextInput value={r.note} placeholder="Note, e.g. 30A" onCommit={(v) => editItem(id, (x) => (x.requirements.find((y) => y.id === r.id)!.note = v))} />
              </td>
              <td>
                <button class="btn tiny danger-text" onClick={() => editItem(id, (x) => (x.requirements = x.requirements.filter((y) => y.id !== r.id)))}>
                  ✕
                </button>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      <Select
        class="add-select"
        value={null}
        empty="+ Add requirement…"
        options={d.requirements.map((q) => ({ value: q.id, label: q.name }))}
        onChange={(v) => v && editItem(id, (x) => x.requirements.push({ id: uuid(), requirementId: v, qty: 1, note: '' }))}
      />
    </div>
  );
}

function KeyValueBlock({ id, kind }: { id: ID; kind: 'specs' | 'links' }) {
  const it = calc.value!.itemById.get(id)!;
  if (kind === 'specs') {
    return (
      <div class="panel-block">
        <div class="block-title">Specs</div>
        <table class="mini">
          <tbody>
            {it.specs.map((s) => (
              <tr key={s.id}>
                <td>
                  <TextInput value={s.key} placeholder="e.g. Power" onCommit={(v) => editItem(id, (x) => (x.specs.find((y) => y.id === s.id)!.key = v))} />
                </td>
                <td>
                  <TextInput value={s.value} placeholder="e.g. 220V 1-phase" onCommit={(v) => editItem(id, (x) => (x.specs.find((y) => y.id === s.id)!.value = v))} />
                </td>
                <td>
                  <button class="btn tiny danger-text" onClick={() => editItem(id, (x) => (x.specs = x.specs.filter((y) => y.id !== s.id)))}>
                    ✕
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        <button class="btn small" onClick={() => editItem(id, (x) => x.specs.push({ id: uuid(), key: '', value: '' }))}>
          + Spec
        </button>
      </div>
    );
  }
  return (
    <div class="panel-block">
      <div class="block-title">Links</div>
      <table class="mini">
        <tbody>
          {it.links.map((l) => (
            <tr key={l.id}>
              <td>
                <TextInput value={l.label} placeholder="Label" onCommit={(v) => editItem(id, (x) => (x.links.find((y) => y.id === l.id)!.label = v))} />
              </td>
              <td>
                <TextInput value={l.url} placeholder="https://…" onCommit={(v) => editItem(id, (x) => (x.links.find((y) => y.id === l.id)!.url = v.trim()))} />
              </td>
              <td>
                {/^https?:\/\//i.test(l.url) && (
                  <a href={l.url} target="_blank" rel="noopener noreferrer" class="btn tiny">
                    open
                  </a>
                )}
              </td>
              <td>
                <button class="btn tiny danger-text" onClick={() => editItem(id, (x) => (x.links = x.links.filter((y) => y.id !== l.id)))}>
                  ✕
                </button>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      <button class="btn small" onClick={() => editItem(id, (x) => x.links.push({ id: uuid(), label: 'Product page', url: '' }))}>
        + Link
      </button>
    </div>
  );
}

function NotesBlock({ id }: { id: ID }) {
  const it = calc.value!.itemById.get(id)!;
  const [editing, setEditing] = useState(false);
  return (
    <div class="panel-block">
      <div class="block-title">
        Notes <span class="muted small">markdown</span>
        <button class="btn tiny" onClick={() => setEditing(!editing)}>
          {editing ? 'Preview' : 'Edit'}
        </button>
      </div>
      {editing ? (
        <TextInput multiline rows={8} value={it.notes} onCommit={(v) => editItem(id, (x) => (x.notes = v))} />
      ) : (
        <div onDblClick={() => setEditing(true)} title="Double-click to edit">
          <Markdown text={it.notes} />
        </div>
      )}
    </div>
  );
}

export function ItemPanel() {
  const id = openItemId.value;
  const c = calc.value;
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !document.querySelector('.modal-backdrop')) openItemId.value = null;
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);
  if (!id || !c) return null;
  const it = c.itemById.get(id);
  if (!it) return null;
  const reason = inactiveReason(c, id);
  return (
    <aside class="item-panel" aria-label="Item details">
      <div class="panel-head">
        <TextInput class="panel-title" value={it.name} onCommit={(v) => editItem(id, (x) => (x.name = v.trim() || x.name))} />
        <button class="btn small" title="Close (Esc)" onClick={() => (openItemId.value = null)}>
          ✕
        </button>
      </div>
      <div class={`panel-status ${reason ? 'inactive' : 'active'}`}>
        {reason ? reason : 'Active in this scenario'}
      </div>
      <div class="panel-body">
        <ScenarioFields c={c} id={id} />
        <CostBlock c={c} id={id} />
        <OffersBlock c={c} id={id} />
        <DependencyBlock c={c} id={id} />
        <PlanningBlock c={c} id={id} />
        <RequirementsBlock c={c} id={id} />
        <KeyValueBlock id={id} kind="specs" />
        <KeyValueBlock id={id} kind="links" />
        <NotesBlock id={id} />
        <div class="panel-block danger-zone">
          <button
            class="btn danger small"
            onClick={async () => {
              const kids = c.children.get(id) ?? [];
              const ok = await confirmDialog({
                title: `Delete ${it.name}?`,
                body: (
                  <p>
                    This deletes the item and its offers from every scenario.
                    {kids.length > 0 && ` Its ${kids.length} child item(s) are kept but lose this parent.`} To leave it out of a plan instead,
                    untick Included.
                  </p>
                ),
                confirm: 'Delete item',
                danger: true,
              });
              if (ok) {
                openItemId.value = null;
                update((d) => deleteItem(d, id));
              }
            }}
          >
            Delete item
          </button>
        </div>
      </div>
    </aside>
  );
}
