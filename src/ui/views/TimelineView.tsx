import { useState } from 'preact/hooks';
import type { TimelineBucket } from '../../logic/summary';
import { budgetAmount, monthTimeline, phaseTimeline } from '../../logic/summary';
import { money, moneyShort } from '../../model/money';
import { calc } from '../../store/store';
import { Empty, ItemLink, Section } from '../components/common';

/**
 * Spend per bucket (bars) and cumulative spend (line) against the budget
 * (dashed reference line). One y-axis: everything is dollars.
 */
function SpendChart({ buckets, budget }: { buckets: TimelineBucket[]; budget: number }) {
  const [hover, setHover] = useState<number | null>(null);
  if (!buckets.length) return null;
  const W = 900;
  const H = 260;
  const m = { top: 16, right: 16, bottom: 44, left: 72 };
  const iw = W - m.left - m.right;
  const ih = H - m.top - m.bottom;
  const maxV = Math.max(budget, ...buckets.map((b) => b.cumulative), 1) * 1.08;
  const y = (v: number) => m.top + ih - (v / maxV) * ih;
  const step = iw / buckets.length;
  const bw = Math.max(6, Math.min(56, step * 0.6));
  const cx = (i: number) => m.left + step * i + step / 2;
  const ticks = 4;
  const tickVals = Array.from({ length: ticks + 1 }, (_, i) => (maxV / ticks) * i);
  const linePts = buckets.map((b, i) => `${cx(i)},${y(b.cumulative)}`).join(' ');
  const over = (v: number) => budget > 0 && v > budget;
  return (
    <div class="chart-wrap viz-root">
      <div class="legend">
        <span>
          <i class="key bar-key" /> Spend in period
        </span>
        <span>
          <i class="key line-key" /> Cumulative spend
        </span>
        <span>
          <i class="key budget-key" /> Budget {money(budget)}
        </span>
      </div>
      <svg viewBox={`0 0 ${W} ${H}`} class="chart" role="img" aria-label="Spend per period and cumulative spend against the budget">
        {tickVals.map((v) => (
          <g key={v}>
            <line x1={m.left} x2={W - m.right} y1={y(v)} y2={y(v)} class="grid" />
            <text x={m.left - 8} y={y(v) + 4} class="axis-label" text-anchor="end">
              {moneyShort(v)}
            </text>
          </g>
        ))}
        {buckets.map((b, i) => {
          const h = Math.max(0, m.top + ih - y(b.total));
          const x = cx(i) - bw / 2;
          const yTop = y(b.total);
          const r = Math.min(4, bw / 2, h);
          // Bar with rounded top corners, square at the baseline.
          const path =
            h <= 0
              ? ''
              : `M${x},${m.top + ih} V${yTop + r} Q${x},${yTop} ${x + r},${yTop} H${x + bw - r} Q${x + bw},${yTop} ${x + bw},${yTop + r} V${m.top + ih} Z`;
          return (
            <g key={b.key}>
              {path && <path d={path} class={`bar-mark ${hover === i ? 'hover' : ''}`} />}
              <text x={cx(i)} y={H - m.bottom + 16} class="axis-label" text-anchor="middle">
                {b.label.length > 16 ? b.label.slice(0, 15) + '…' : b.label}
              </text>
            </g>
          );
        })}
        {budget > 0 && (
          <g>
            <line x1={m.left} x2={W - m.right} y1={y(budget)} y2={y(budget)} class="budget-line" />
          </g>
        )}
        <line x1={m.left} x2={W - m.right} y1={m.top + ih} y2={m.top + ih} class="baseline" />
        <polyline points={linePts} class="cum-line" />
        {buckets.map((b, i) => (
          <circle key={b.key} cx={cx(i)} cy={y(b.cumulative)} r={hover === i ? 6 : 4} class={`cum-dot ${over(b.cumulative) ? 'over' : ''}`} />
        ))}
        {buckets.map((b, i) => (
          <rect
            key={`hit-${b.key}`}
            x={m.left + step * i}
            y={m.top}
            width={step}
            height={ih}
            fill="transparent"
            onMouseEnter={() => setHover(i)}
            onMouseLeave={() => setHover(null)}
          />
        ))}
        {hover !== null && <line x1={cx(hover)} x2={cx(hover)} y1={m.top} y2={m.top + ih} class="crosshair" />}
      </svg>
      {hover !== null && (
        <div class="chart-tooltip" style={{ left: `${(cx(hover) / W) * 100}%` }}>
          <strong>{buckets[hover].label}</strong>
          <div>
            Spend: <span class="money">{money(buckets[hover].total)}</span> ({buckets[hover].count} items)
          </div>
          <div>
            Cumulative: <span class="money">{money(buckets[hover].cumulative)}</span>
          </div>
          {budget > 0 && (
            <div class={over(buckets[hover].cumulative) ? 'bad-text' : ''}>
              {over(buckets[hover].cumulative) ? 'Over budget by ' : 'Budget left '}
              <span class="money">{money(Math.abs(budget - buckets[hover].cumulative))}</span>
            </div>
          )}
        </div>
      )}
    </div>
  );
}

export function TimelineView() {
  const c = calc.value!;
  const [mode, setMode] = useState<'phase' | 'month'>('phase');
  const budget = budgetAmount(c.data);
  const buckets = mode === 'phase' ? phaseTimeline(c) : monthTimeline(c);
  const phaseInfo = (key: string) => c.data.phases.find((p) => p.id === key);
  return (
    <div class="page">
      <Section
        title="Timeline"
        actions={
          <div class="seg">
            <button class={mode === 'phase' ? 'on' : ''} onClick={() => setMode('phase')}>
              By phase
            </button>
            <button class={mode === 'month' ? 'on' : ''} onClick={() => setMode('month')}>
              By month
            </button>
          </div>
        }
      >
        <p class="muted small">
          Active items only. {mode === 'month' ? 'Months come from each item’s target date.' : 'Columns follow the phase order set in Settings.'}{' '}
          Cumulative spend runs left to right{mode === 'month' ? ', with undated items last' : ', with unscheduled items last'}.
        </p>
        {buckets.length === 0 ? <Empty>No active items.</Empty> : <SpendChart buckets={buckets} budget={budget} />}
        <div class="timeline-columns">
          {buckets.map((b) => {
            const p = mode === 'phase' ? phaseInfo(b.key) : null;
            const over = budget > 0 && b.cumulative > budget;
            return (
              <div key={b.key} class="timeline-col">
                <div class="timeline-col-head">
                  <h3>{b.label}</h3>
                  {p && (p.startDate || p.endDate) && (
                    <div class="small muted">
                      {p.startDate ?? '…'} → {p.endDate ?? '…'}
                    </div>
                  )}
                  <div class="money big">{money(b.total)}</div>
                  <div class={`small ${over ? 'bad-text' : 'muted'}`}>
                    Cumulative {money(b.cumulative)}
                    {budget > 0 && (over ? ` · over by ${money(b.cumulative - budget)}` : ` · ${money(budget - b.cumulative)} left`)}
                  </div>
                </div>
                <ul class="timeline-items">
                  {b.ids.map((id) => (
                    <li key={id}>
                      <ItemLink id={id} calc={c} />
                      <span class="money small">{money(c.eff.get(id)!.total)}</span>
                    </li>
                  ))}
                  {b.ids.length === 0 && <li class="muted small">Nothing scheduled</li>}
                </ul>
              </div>
            );
          })}
        </div>
      </Section>
    </div>
  );
}
