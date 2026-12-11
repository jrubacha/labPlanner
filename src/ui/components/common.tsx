import type { ComponentChildren } from 'preact';
import { useState } from 'preact/hooks';
import type { Calc } from '../../logic/calc';
import { inactiveReason } from '../../logic/calc';
import type { ID, PlannerData } from '../../model/types';
import { openItemId } from '../../store/store';
import { money } from '../../model/money';

export function ItemLink({ id, calc, showReason = false }: { id: ID; calc: Calc; showReason?: boolean }) {
  const it = calc.itemById.get(id);
  if (!it) return <span class="muted">?</span>;
  const reason = inactiveReason(calc, id);
  return (
    <span class={`item-link-wrap ${reason ? 'inactive' : ''}`} title={reason ?? undefined}>
      <a
        href="#"
        class="item-link"
        onClick={(e) => {
          e.preventDefault();
          openItemId.value = id;
        }}
      >
        {it.name}
      </a>
      {showReason && reason && <span class="reason">{reason}</span>}
    </span>
  );
}

export function TagChips({ data, tagIds }: { data: PlannerData; tagIds: ID[] }) {
  return (
    <span class="chips">
      {tagIds.map((t) => {
        const tag = data.tags.find((x) => x.id === t);
        if (!tag) return null;
        const g = data.tagGroups.find((x) => x.id === tag.groupId);
        return (
          <span key={t} class="chip" style={{ '--chip': g?.color ?? '#6b7280' }} title={g?.name}>
            {tag.name}
          </span>
        );
      })}
    </span>
  );
}

export function ExportButtons({ onExport, label = 'Export' }: { onExport: (f: 'csv' | 'xlsx') => void; label?: string }) {
  return (
    <span class="btn-group" title={label}>
      <button class="btn small" onClick={() => onExport('csv')}>
        {label} CSV
      </button>
      <button class="btn small" onClick={() => onExport('xlsx')}>
        XLSX
      </button>
    </span>
  );
}

export function Section({ title, actions, children }: { title: ComponentChildren; actions?: ComponentChildren; children: ComponentChildren }) {
  return (
    <section class="section">
      <div class="section-head">
        <h2>{title}</h2>
        {actions && <div class="actions">{actions}</div>}
      </div>
      {children}
    </section>
  );
}

export function Collapsible({ title, children, open: initial = true }: { title: ComponentChildren; children: ComponentChildren; open?: boolean }) {
  const [open, setOpen] = useState(initial);
  return (
    <div class={`collapsible ${open ? 'open' : ''}`}>
      <button class="collapsible-head" onClick={() => setOpen(!open)}>
        <span class="caret">{open ? '▾' : '▸'}</span> {title}
      </button>
      {open && <div class="collapsible-body">{children}</div>}
    </div>
  );
}

/** Horizontal bar of a value against a maximum. */
export function Bar({ value, max, over }: { value: number; max: number; over?: boolean }) {
  const pct = max > 0 ? Math.min(100, (value / max) * 100) : 0;
  return (
    <span class={`bar ${over ? 'over' : ''}`}>
      <span style={{ width: `${pct}%` }} />
    </span>
  );
}

export function Stat({ label, value, sub, tone }: { label: string; value: number; sub?: ComponentChildren; tone?: 'bad' | 'good' }) {
  return (
    <div class={`stat ${tone ?? ''}`}>
      <div class="stat-label">{label}</div>
      <div class="stat-value">{money(value)}</div>
      {sub && <div class="stat-sub">{sub}</div>}
    </div>
  );
}

export function Empty({ children }: { children: ComponentChildren }) {
  return <div class="empty">{children}</div>;
}
