import { useEffect, useState } from 'preact/hooks';
import * as gh from '../../github/api';
import type { CommitInfo } from '../../github/api';
import type { VersionDiff } from '../../logic/changes';
import { versionDiff } from '../../logic/changes';
import { computeScenario } from '../../logic/calc';
import { money, moneyDelta } from '../../model/money';
import { migrate } from '../../model/migrations';
import type { PlannerData } from '../../model/types';
import { MASTER_ID } from '../../model/types';
import { confirmDialog } from '../../store/dialogs';
import { ChangeList, config, doc, replaceRemote, sha } from '../../store/store';
import { Section } from '../components/common';

function fmtDate(iso: string) {
  return new Date(iso).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' });
}

function stamp(iso: string) {
  const d = new Date(iso);
  const p = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}`;
}

function VersionView({ commit, data, onClose }: { commit: CommitInfo; data: PlannerData; onClose: () => void }) {
  const current = doc.value!;
  const diff: VersionDiff = versionDiff(data, current);
  const c = computeScenario(data, MASTER_ID);
  return (
    <div class="version-view card">
      <div class="card-head">
        <h3>
          Version from {fmtDate(commit.date)} <span class="badge">read-only</span>
        </h3>
        <div class="row gap">
          <button
            class="btn primary small"
            onClick={async () => {
              const ok = await confirmDialog({
                title: 'Restore this version?',
                body: (
                  <p>
                    This writes the version from {fmtDate(commit.date)} as a <strong>new commit</strong>. Nothing is deleted: the current
                    version stays in history and can be restored later.
                  </p>
                ),
                confirm: 'Restore as new commit',
              });
              if (ok && (await replaceRemote(data, `Restore version from ${stamp(commit.date)}`, 'Restore'))) onClose();
            }}
          >
            Restore this version
          </button>
          <button class="btn small" onClick={onClose}>
            Close
          </button>
        </div>
      </div>
      <p class="small muted">{commit.message}</p>
      <h4>How the current plan differs from this version</h4>
      <div class="stats compact">
        <div class="stat">
          <div class="stat-label">Master total then</div>
          <div class="stat-value">{money(diff.totalBefore)}</div>
        </div>
        <div class="stat">
          <div class="stat-label">Master total now</div>
          <div class="stat-value">{money(diff.totalAfter)}</div>
          <div class="stat-sub">{moneyDelta(diff.totalAfter - diff.totalBefore)}</div>
        </div>
      </div>
      <div class="three-col">
        <div>
          <h5>Added since ({diff.added.length})</h5>
          <ul class="change-list">{diff.added.map((n, i) => <li key={i}>{n}</li>)}</ul>
        </div>
        <div>
          <h5>Removed since ({diff.removed.length})</h5>
          <ul class="change-list">{diff.removed.map((n, i) => <li key={i}>{n}</li>)}</ul>
        </div>
        <div>
          <h5>Changed ({diff.changed.length})</h5>
          <ul class="change-list">{diff.changed.map((n, i) => <li key={i}>{n}</li>)}</ul>
        </div>
      </div>
      <details>
        <summary>All changes since this version ({diff.changes.length})</summary>
        <ChangeList changes={diff.changes} max={200} />
      </details>
      <details>
        <summary>Items in this version ({data.items.length})</summary>
        <table class="mini">
          <tbody>
            {data.items.map((it) => (
              <tr key={it.id} class={c.active.get(it.id) ? '' : 'inactive'}>
                <td>{it.name}</td>
                <td class="num">{c.eff.get(it.id)!.quantity}×</td>
                <td class="num money">{money(c.eff.get(it.id)!.total)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </details>
    </div>
  );
}

export function HistoryView() {
  const [commits, setCommits] = useState<CommitInfo[]>([]);
  const [page, setPage] = useState(1);
  const [more, setMore] = useState(true);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [open, setOpen] = useState<{ commit: CommitInfo; data: PlannerData } | null>(null);
  const [opening, setOpening] = useState<string | null>(null);

  const load = async (p: number) => {
    setLoading(true);
    setError('');
    try {
      const list = await gh.listCommits(config.value, p, 30);
      setCommits((prev) => (p === 1 ? list : [...prev, ...list]));
      setMore(list.length === 30);
      setPage(p);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setLoading(false);
    }
  };
  // Reload whenever the remote version changes (after save/restore).
  useEffect(() => {
    void load(1);
  }, [sha.value]);

  const view = async (c: CommitInfo) => {
    setOpening(c.sha);
    try {
      const f = await gh.getFile(config.value, c.sha);
      setOpen({ commit: c, data: migrate(JSON.parse(f.text)) });
    } catch (e) {
      setError(`Couldn't open that version: ${(e as Error).message}`);
    } finally {
      setOpening(null);
    }
  };

  return (
    <div class="page">
      <Section
        title="History"
        actions={
          <button class="btn small" onClick={() => load(1)} disabled={loading}>
            Refresh
          </button>
        }
      >
        <p class="muted small">
          Every save is a commit to <code>{config.value.path}</code> in{' '}
          <code>
            {config.value.owner}/{config.value.repo}
          </code>
          . Restoring adds a new commit; history is never rewritten.
        </p>
        {error && <p class="error-text">{error}</p>}
        {open && <VersionView commit={open.commit} data={open.data} onClose={() => setOpen(null)} />}
        <table class="data-table history-table">
          <thead>
            <tr>
              <th>Date</th>
              <th>Message</th>
              <th />
            </tr>
          </thead>
          <tbody>
            {commits.map((c, i) => (
              <tr key={c.sha} class={open?.commit.sha === c.sha ? 'selected' : ''}>
                <td class="nowrap">
                  {fmtDate(c.date)}
                  {i === 0 && <span class="badge good">latest</span>}
                </td>
                <td>
                  <div class="commit-msg">{c.message.split('\n')[0]}</div>
                  {c.message.includes('\n') && <div class="small muted commit-body">{c.message.split('\n').slice(1).join('\n').trim()}</div>}
                </td>
                <td class="nowrap">
                  <button class="btn small" disabled={opening === c.sha} onClick={() => view(c)}>
                    {opening === c.sha ? 'Opening…' : 'View'}
                  </button>
                </td>
              </tr>
            ))}
            {!loading && commits.length === 0 && !error && (
              <tr>
                <td colSpan={3} class="muted">
                  No history yet.
                </td>
              </tr>
            )}
          </tbody>
        </table>
        {more && commits.length > 0 && (
          <button class="btn small" disabled={loading} onClick={() => load(page + 1)}>
            {loading ? 'Loading…' : 'Load older versions'}
          </button>
        )}
      </Section>
    </div>
  );
}
