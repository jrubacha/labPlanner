import { useEffect } from 'preact/hooks';
import type { Calc } from '../../logic/calc';
import { scenarioName } from '../../logic/calc';
import { deleteVendor } from '../../logic/ops';
import { vendorOrderLines, vendorSummaries } from '../../logic/summary';
import type { Cell } from '../../export/export';
import { dollars, exportSheets } from '../../export/export';
import { newVendor } from '../../model/factory';
import { money, moneyDelta } from '../../model/money';
import type { ID, Vendor } from '../../model/types';
import { confirmDialog } from '../../store/dialogs';
import { calc, update } from '../../store/store';
import { href, navigate } from '../router';
import { Empty, ExportButtons, ItemLink, Section } from '../components/common';
import { TextInput } from '../components/inputs';
import { Markdown } from '../components/Markdown';

export function VendorsView() {
  const c = calc.value!;
  const sums = vendorSummaries(c);
  const vendors = [...c.data.vendors].sort((a, b) => a.name.localeCompare(b.name));
  const offerCount = (vid: ID) => c.data.offers.filter((o) => o.vendorId === vid).length;
  return (
    <div class="page">
      <Section
        title="Vendors"
        actions={
          <button
            class="btn primary small"
            onClick={() => {
              const v = newVendor();
              update((d) => void d.vendors.push(v));
              navigate('vendors', v.id);
            }}
          >
            + Add vendor
          </button>
        }
      >
        {vendors.length === 0 ? (
          <Empty>No vendors yet.</Empty>
        ) : (
          <table class="data-table">
            <thead>
              <tr>
                <th>Vendor</th>
                <th class="num">Active items selected</th>
                <th class="num">Total</th>
                <th class="num">Offers</th>
                <th>Contact</th>
                <th>Shipping</th>
              </tr>
            </thead>
            <tbody>
              {vendors.map((v) => {
                const s = sums.get(v.id)!;
                return (
                  <tr key={v.id}>
                    <td>
                      <a href={href('vendors', v.id)}>
                        <strong>{v.name}</strong>
                      </a>
                    </td>
                    <td class="num">{s.count}</td>
                    <td class="num money">{money(s.total)}</td>
                    <td class="num">{offerCount(v.id)}</td>
                    <td>{[v.contactName, v.email, v.phone].filter(Boolean).join(' · ')}</td>
                    <td class="small muted truncate">{v.shippingNotes}</td>
                  </tr>
                );
              })}
            </tbody>
            <tfoot>
              <tr>
                <td>All vendors</td>
                <td class="num">{[...sums.values()].reduce((a, s) => a + s.count, 0)}</td>
                <td class="num money">{money([...sums.values()].reduce((a, s) => a + s.total, 0))}</td>
                <td colSpan={3} class="muted small">
                  Items with no selected offer aren't counted here.
                </td>
              </tr>
            </tfoot>
          </table>
        )}
      </Section>
    </div>
  );
}

function orderSheetRows(c: Calc, vendorId: ID, format: 'csv' | 'xlsx'): Cell[][] {
  const lines = vendorOrderLines(c, vendorId);
  const m = (cents: number) => (format === 'xlsx' ? dollars(cents) : money(cents));
  const rows: Cell[][] = [['Item', 'Part number', 'Quantity', 'Unit price', 'Line total', 'Extra costs', 'Total', 'Link']];
  for (const l of lines) rows.push([l.name, l.partNumber, l.quantity, m(l.unitPrice), m(l.lineTotal), m(l.extraCosts), m(l.total), l.url]);
  const sum = (k: 'lineTotal' | 'extraCosts' | 'total') => lines.reduce((s, l) => s + l[k], 0);
  rows.push(['Total', '', '', '', m(sum('lineTotal')), m(sum('extraCosts')), m(sum('total')), '']);
  return rows;
}

export function exportVendorOrder(c: Calc, vendorId: ID, format: 'csv' | 'xlsx') {
  const v = c.data.vendors.find((x) => x.id === vendorId)!;
  return exportSheets(format, `order-${v.name}-${scenarioName(c.data, c.scenarioId)}`, [
    { name: `${v.name} order`, rows: orderSheetRows(c, vendorId, format) },
  ]);
}

function VendorField({ v, k, label, multiline, type }: { v: Vendor; k: keyof Vendor; label: string; multiline?: boolean; type?: string }) {
  return (
    <label class="field">
      <span>{label}</span>
      <TextInput
        value={v[k]}
        multiline={multiline}
        type={type}
        onCommit={(val) =>
          update((d) => {
            const x = d.vendors.find((y) => y.id === v.id);
            if (x) x[k] = k === 'name' ? val.trim() || x.name : val;
          })
        }
      />
    </label>
  );
}

export function VendorPage({ vendorId }: { vendorId: ID }) {
  const c = calc.value!;
  const v = c.data.vendors.find((x) => x.id === vendorId);
  if (!v) return <Empty>Vendor not found. <a href={href('vendors')}>Back to vendors</a></Empty>;
  const lines = vendorOrderLines(c, vendorId);
  const total = lines.reduce((s, l) => s + l.total, 0);
  // Items where this vendor has an offer that isn't the one in use.
  const others = c.data.offers
    .filter((o) => o.vendorId === vendorId)
    .filter((o) => c.eff.get(o.itemId)?.offer?.id !== o.id)
    .map((o) => ({ o, e: c.eff.get(o.itemId)! }));
  const inactiveSelected = c.data.items.filter((it) => !c.active.get(it.id) && c.eff.get(it.id)!.offer?.vendorId === vendorId);
  return (
    <div class="page">
      <p>
        <a href={href('vendors')}>← Vendors</a>
      </p>
      <Section
        title={v.name}
        actions={
          <>
            <ExportButtons label="Order list" onExport={(f) => exportVendorOrder(c, vendorId, f)} />
            <a class="btn small" href={href('vendors', vendorId, 'print')} target="_blank" rel="noopener">
              Print order list
            </a>
            <button
              class="btn small danger"
              onClick={async () => {
                const n = c.data.offers.filter((o) => o.vendorId === vendorId).length;
                const ok = await confirmDialog({
                  title: `Delete ${v.name}?`,
                  body: `This also deletes its ${n} offer(s). Items that used them fall back to their manual unit cost.`,
                  confirm: 'Delete vendor',
                  danger: true,
                });
                if (ok) {
                  navigate('vendors');
                  update((d) => deleteVendor(d, vendorId));
                }
              }}
            >
              Delete
            </button>
          </>
        }
      >
        <div class="two-col">
          <div>
            <h3>
              Selected from {v.name} <span class="muted small">active items in {scenarioName(c.data, c.scenarioId)}</span>
            </h3>
            {lines.length === 0 ? (
              <Empty>No active items use this vendor's offers.</Empty>
            ) : (
              <table class="data-table">
                <thead>
                  <tr>
                    <th>Item</th>
                    <th>Part #</th>
                    <th class="num">Qty</th>
                    <th class="num">Unit price</th>
                    <th class="num">Line total</th>
                    <th class="num">Extra</th>
                    <th class="num">Total</th>
                  </tr>
                </thead>
                <tbody>
                  {lines.map((l) => (
                    <tr key={l.itemId}>
                      <td>
                        <ItemLink id={l.itemId} calc={c} />
                      </td>
                      <td>{l.url ? <a href={l.url} target="_blank" rel="noopener noreferrer">{l.partNumber || 'link'}</a> : l.partNumber}</td>
                      <td class="num">{l.quantity}</td>
                      <td class="num money">{money(l.unitPrice)}</td>
                      <td class="num money">{money(l.lineTotal)}</td>
                      <td class="num money">{l.extraCosts ? money(l.extraCosts) : ''}</td>
                      <td class="num money">{money(l.total)}</td>
                    </tr>
                  ))}
                </tbody>
                <tfoot>
                  <tr>
                    <td colSpan={6}>Total</td>
                    <td class="num money">{money(total)}</td>
                  </tr>
                </tfoot>
              </table>
            )}
            {inactiveSelected.length > 0 && (
              <p class="small muted">
                Not counted (inactive in this scenario): {inactiveSelected.map((i) => i.name).join(', ')}.
              </p>
            )}
            <h3>Other offers from {v.name}</h3>
            {others.length === 0 ? (
              <Empty>None.</Empty>
            ) : (
              <table class="data-table">
                <thead>
                  <tr>
                    <th>Item</th>
                    <th class="num">This vendor</th>
                    <th>In use</th>
                    <th class="num">In-use price</th>
                    <th class="num">Difference / unit</th>
                  </tr>
                </thead>
                <tbody>
                  {others.map(({ o, e }) => {
                    const diff = o.unitPrice - e.unitCost;
                    return (
                      <tr key={o.id} class={c.active.get(o.itemId) ? '' : 'inactive'}>
                        <td>
                          <ItemLink id={o.itemId} calc={c} />
                        </td>
                        <td class="num money">{money(o.unitPrice)}</td>
                        <td>{e.offer ? (c.data.vendors.find((x) => x.id === e.offer!.vendorId)?.name ?? '?') : 'Manual price'}</td>
                        <td class="num money">{money(e.unitCost)}</td>
                        <td class={`num money ${diff < 0 ? 'good-text' : diff > 0 ? 'bad-text' : ''}`}>
                          {moneyDelta(diff)}
                          {diff < 0 && e.quantity > 1 && <span class="small"> ({moneyDelta(diff * e.quantity)} total)</span>}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            )}
          </div>
          <div class="side-card">
            <h3>Contact</h3>
            <VendorField v={v} k="name" label="Name" />
            <VendorField v={v} k="website" label="Website" />
            {/^https?:\/\//i.test(v.website) && (
              <a href={v.website} target="_blank" rel="noopener noreferrer" class="small">
                Open website ↗
              </a>
            )}
            <VendorField v={v} k="contactName" label="Contact name" />
            <VendorField v={v} k="email" label="Email" type="email" />
            <VendorField v={v} k="phone" label="Phone" />
            <VendorField v={v} k="accountNumber" label="Account number" />
            <VendorField v={v} k="shippingNotes" label="Shipping notes (free-shipping thresholds, freight terms)" multiline />
            <VendorField v={v} k="notes" label="Notes (markdown)" multiline />
            {v.notes && <Markdown text={v.notes} />}
          </div>
        </div>
      </Section>
    </div>
  );
}

export function VendorPrint({ vendorId }: { vendorId: ID }) {
  const c = calc.value!;
  const v = c.data.vendors.find((x) => x.id === vendorId);
  useEffect(() => {
    document.body.classList.add('print-page');
    return () => document.body.classList.remove('print-page');
  }, []);
  if (!v) return <Empty>Vendor not found.</Empty>;
  const lines = vendorOrderLines(c, vendorId);
  const sum = (k: 'lineTotal' | 'extraCosts' | 'total') => lines.reduce((s, l) => s + l[k], 0);
  return (
    <div class="print-sheet">
      <div class="no-print print-actions">
        <button class="btn primary" onClick={() => window.print()}>
          Print
        </button>
        <a class="btn" href={href('vendors', vendorId)}>
          Back
        </a>
      </div>
      <h1>Order list: {v.name}</h1>
      <p>
        Scenario: {scenarioName(c.data, c.scenarioId)} · Prepared {new Date().toLocaleDateString()}
      </p>
      <p class="small">
        {[v.contactName, v.email, v.phone, v.accountNumber && `Account ${v.accountNumber}`].filter(Boolean).join(' · ')}
      </p>
      {v.shippingNotes && <p class="small">Shipping: {v.shippingNotes}</p>}
      <table class="print-table">
        <thead>
          <tr>
            <th>Item</th>
            <th>Part #</th>
            <th class="num">Qty</th>
            <th class="num">Unit price</th>
            <th class="num">Line total</th>
            <th class="num">Extra costs</th>
            <th class="num">Total</th>
            <th>Link</th>
          </tr>
        </thead>
        <tbody>
          {lines.map((l) => (
            <tr key={l.itemId}>
              <td>{l.name}</td>
              <td>{l.partNumber}</td>
              <td class="num">{l.quantity}</td>
              <td class="num">{money(l.unitPrice)}</td>
              <td class="num">{money(l.lineTotal)}</td>
              <td class="num">{l.extraCosts ? money(l.extraCosts) : ''}</td>
              <td class="num">{money(l.total)}</td>
              <td class="link-cell">{l.url}</td>
            </tr>
          ))}
        </tbody>
        <tfoot>
          <tr>
            <td colSpan={4}>Total</td>
            <td class="num">{money(sum('lineTotal'))}</td>
            <td class="num">{money(sum('extraCosts'))}</td>
            <td class="num">{money(sum('total'))}</td>
            <td />
          </tr>
        </tfoot>
      </table>
    </div>
  );
}
