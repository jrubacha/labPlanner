import { useState } from 'preact/hooks';
import * as gh from '../../github/api';
import type { RepoConfig } from '../../github/api';
import { deletePhase, deleteRequirement, deleteRoom, deleteStatus, deleteTag, deleteTagGroup, reorder } from '../../logic/ops';
import { downloadJSON } from '../../export/export';
import { newPhase, newRequirement, newRoom, newStatus, newTag, newTagGroup } from '../../model/factory';
import { migrate } from '../../model/migrations';
import type { ID, PlannerData } from '../../model/types';
import { confirmDialog, openDialog, toast } from '../../store/dialogs';
import { KEYS, remove } from '../../store/prefs';
import { ChangeList, config, dirty, doc, loadRemote, loadState, replaceRemote, saveConfig, serialize, update } from '../../store/store';
import { describeChanges } from '../../logic/changes';
import { Section } from '../components/common';
import { DateInput, TextInput } from '../components/inputs';

function ConnectionForm() {
  const [form, setForm] = useState<RepoConfig>({ ...config.value });
  const [showToken, setShowToken] = useState(false);
  const [check, setCheck] = useState<gh.ConnectionCheck | null>(null);
  const [busy, setBusy] = useState(false);
  const set = (k: keyof RepoConfig) => (e: Event) => setForm({ ...form, [k]: (e.target as HTMLInputElement).value });
  const changed = JSON.stringify(form) !== JSON.stringify(config.value);
  return (
    <form
      class="connection-form"
      autocomplete="off"
      onSubmit={async (e) => {
        e.preventDefault();
        if (dirty.value) {
          const ok = await confirmDialog({
            title: 'Discard unsaved changes?',
            body: 'Reconnecting reloads the data file. Unsaved changes will be lost.',
            confirm: 'Discard and reconnect',
            danger: true,
          });
          if (!ok) return;
          remove(KEYS.draft);
        }
        saveConfig(form);
        doc.value = null;
        await loadRemote();
        if (loadState.value === 'ready') location.hash = '#/items';
      }}
    >
      <div class="grid2">
        <label class="field">
          <span>Repository owner (user or org)</span>
          <input type="text" value={form.owner} onInput={set('owner')} placeholder="your-github-username" required />
        </label>
        <label class="field">
          <span>Data repository name (private)</span>
          <input type="text" value={form.repo} onInput={set('repo')} placeholder="lab-planner-data" required />
        </label>
        <label class="field">
          <span>Branch</span>
          <input type="text" value={form.branch} onInput={set('branch')} placeholder="main" required />
        </label>
        <label class="field">
          <span>File path</span>
          <input type="text" value={form.path} onInput={set('path')} placeholder="planner.json" required />
        </label>
      </div>
      <label class="field">
        <span>Fine-grained personal access token</span>
        <span class="row gap">
          <input
            type={(showToken ? 'text' : 'password') as 'text'}
            value={form.token}
            onInput={set('token')}
            placeholder="github_pat_…"
            autocomplete="new-password"
            spellcheck={false}
            required
            class="grow"
          />
          <button type="button" class="btn small" onClick={() => setShowToken(!showToken)}>
            {showToken ? 'Hide' : 'Show'}
          </button>
        </span>
        <span class="small muted">
          Create one at GitHub → Settings → Developer settings → Fine-grained tokens. Repository access: only the data repo. Permissions:
          Contents read and write. It is stored only in this browser’s local storage and sent only to api.github.com.
        </span>
      </label>
      <div class="row gap">
        <button type="submit" class="btn primary" disabled={busy}>
          {changed ? 'Save and connect' : 'Reconnect'}
        </button>
        <button
          type="button"
          class="btn"
          disabled={busy || !form.token || !form.owner || !form.repo}
          onClick={async () => {
            setBusy(true);
            setCheck(await gh.checkConnection(form));
            setBusy(false);
          }}
        >
          Test connection
        </button>
        <button
          type="button"
          class="btn danger-text"
          onClick={async () => {
            if (await confirmDialog({ title: 'Forget the token?', body: 'The token is removed from this browser.', confirm: 'Forget token', danger: true })) {
              saveConfig({ ...config.value, token: '' });
              setForm({ ...form, token: '' });
              doc.value = null;
              loadState.value = 'idle';
            }
          }}
        >
          Forget token
        </button>
      </div>
      {check && <p class={check.ok ? (check.private === false || !check.canWrite ? 'warn' : 'good-text') : 'error-text'}>{check.message}</p>}
    </form>
  );
}

/* ---------- List editors ---------- */

function OrderButtons({ onMove }: { onMove: (dir: -1 | 1) => void }) {
  return (
    <span class="order-buttons">
      <button class="btn tiny" title="Move up" onClick={() => onMove(-1)}>
        ▲
      </button>
      <button class="btn tiny" title="Move down" onClick={() => onMove(1)}>
        ▼
      </button>
    </span>
  );
}

function usage(d: PlannerData, pred: (it: PlannerData['items'][number]) => boolean): number {
  return d.items.filter(pred).length;
}

async function confirmDelete(what: string, count: number, consequence: string): Promise<boolean> {
  return confirmDialog({
    title: `Delete ${what}?`,
    body: count ? `${count} item(s) use it. ${consequence}` : 'No items use it.',
    confirm: 'Delete',
    danger: true,
  });
}

function TagsEditor({ d }: { d: PlannerData }) {
  return (
    <Section
      title="Tag groups and tags"
      actions={
        <button class="btn small" onClick={() => update((dd) => void dd.tagGroups.push(newTagGroup()))}>
          + Tag group
        </button>
      }
    >
      <div class="card-grid">
        {d.tagGroups.map((g) => (
          <div key={g.id} class="card">
            <div class="row gap">
              <input
                type="color"
                value={g.color}
                title="Group color"
                onChange={(e) => update((dd) => void (dd.tagGroups.find((x) => x.id === g.id)!.color = (e.target as HTMLInputElement).value))}
              />
              <TextInput class="grow strong" value={g.name} onCommit={(v) => update((dd) => void (dd.tagGroups.find((x) => x.id === g.id)!.name = v.trim() || g.name))} />
              <button
                class="btn tiny danger-text"
                title="Delete group"
                onClick={async () => {
                  const tagIds = new Set(d.tags.filter((t) => t.groupId === g.id).map((t) => t.id));
                  if (await confirmDelete(`tag group ${g.name} and its tags`, usage(d, (i) => i.tagIds.some((t) => tagIds.has(t))), 'Those tags are removed from items.'))
                    update((dd) => deleteTagGroup(dd, g.id));
                }}
              >
                ✕
              </button>
            </div>
            <ul class="edit-list">
              {d.tags
                .filter((t) => t.groupId === g.id)
                .map((t) => (
                  <li key={t.id}>
                    <span class="chip-dot" style={{ background: g.color }} />
                    <TextInput class="grow" value={t.name} onCommit={(v) => update((dd) => void (dd.tags.find((x) => x.id === t.id)!.name = v.trim() || t.name))} />
                    <span class="small muted">{usage(d, (i) => i.tagIds.includes(t.id))}</span>
                    <button
                      class="btn tiny danger-text"
                      onClick={async () => {
                        if (await confirmDelete(`tag ${t.name}`, usage(d, (i) => i.tagIds.includes(t.id)), 'It is removed from them.')) update((dd) => deleteTag(dd, t.id));
                      }}
                    >
                      ✕
                    </button>
                  </li>
                ))}
            </ul>
            <button class="btn small" onClick={() => update((dd) => void dd.tags.push(newTag({ groupId: g.id })))}>
              + Tag
            </button>
          </div>
        ))}
      </div>
    </Section>
  );
}

function RequirementsEditor({ d }: { d: PlannerData }) {
  return (
    <Section
      title="Infrastructure requirements"
      actions={
        <button class="btn small" onClick={() => update((dd) => void dd.requirements.push(newRequirement()))}>
          + Requirement
        </button>
      }
    >
      <table class="data-table">
        <thead>
          <tr>
            <th>Name</th>
            <th>Unit (optional)</th>
            <th class="num">Items</th>
            <th />
          </tr>
        </thead>
        <tbody>
          {d.requirements.map((r) => (
            <tr key={r.id}>
              <td>
                <TextInput value={r.name} onCommit={(v) => update((dd) => void (dd.requirements.find((x) => x.id === r.id)!.name = v.trim() || r.name))} />
              </td>
              <td>
                <TextInput value={r.unit} placeholder="e.g. circuit" onCommit={(v) => update((dd) => void (dd.requirements.find((x) => x.id === r.id)!.unit = v))} />
              </td>
              <td class="num">{usage(d, (i) => i.requirements.some((x) => x.requirementId === r.id))}</td>
              <td>
                <button
                  class="btn tiny danger-text"
                  onClick={async () => {
                    if (await confirmDelete(r.name, usage(d, (i) => i.requirements.some((x) => x.requirementId === r.id)), 'It is removed from them.'))
                      update((dd) => deleteRequirement(dd, r.id));
                  }}
                >
                  ✕
                </button>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </Section>
  );
}

function StatusesEditor({ d }: { d: PlannerData }) {
  const sorted = [...d.statuses].sort((a, b) => a.order - b.order);
  return (
    <Section
      title="Statuses"
      actions={
        <button class="btn small" onClick={() => update((dd) => void dd.statuses.push(newStatus({ order: dd.statuses.length })))}>
          + Status
        </button>
      }
    >
      <p class="small muted">“Committed” statuses count as committed spend in the budget summary; the rest count as planned.</p>
      <table class="data-table">
        <thead>
          <tr>
            <th>Order</th>
            <th>Name</th>
            <th>Committed</th>
            <th class="num">Items</th>
            <th />
          </tr>
        </thead>
        <tbody>
          {sorted.map((s) => (
            <tr key={s.id}>
              <td>
                <OrderButtons onMove={(dir) => update((dd) => reorder(dd.statuses, s.id, dir))} />
              </td>
              <td>
                <TextInput value={s.name} onCommit={(v) => update((dd) => void (dd.statuses.find((x) => x.id === s.id)!.name = v.trim() || s.name))} />
              </td>
              <td>
                <input
                  type="checkbox"
                  checked={s.committed}
                  onChange={(e) => update((dd) => void (dd.statuses.find((x) => x.id === s.id)!.committed = (e.target as HTMLInputElement).checked))}
                />
              </td>
              <td class="num">{usage(d, (i) => i.statusId === s.id)}</td>
              <td>
                <button
                  class="btn tiny danger-text"
                  disabled={d.statuses.length <= 1}
                  onClick={async () => {
                    const others = sorted.filter((x) => x.id !== s.id);
                    const r = await openDialog<ID | false>({
                      title: `Delete status ${s.name}?`,
                      body: <p>{usage(d, (i) => i.statusId === s.id)} item(s) have this status. Move them to:</p>,
                      buttons: [{ label: 'Cancel', value: false }, ...others.map((o) => ({ label: o.name, value: o.id as ID | false, kind: 'danger' as const }))],
                    });
                    if (r.value) update((dd) => deleteStatus(dd, s.id, r.value as ID));
                  }}
                >
                  ✕
                </button>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </Section>
  );
}

function PhasesEditor({ d }: { d: PlannerData }) {
  const sorted = [...d.phases].sort((a, b) => a.order - b.order);
  return (
    <Section
      title="Phases"
      actions={
        <button
          class="btn small"
          onClick={() => update((dd) => void dd.phases.push(newPhase({ order: Math.max(-1, ...dd.phases.map((p) => p.order)) + 1, name: `Phase ${dd.phases.length + 1}` })))}
        >
          + Phase
        </button>
      }
    >
      <table class="data-table">
        <thead>
          <tr>
            <th>Order</th>
            <th>Name</th>
            <th>Start</th>
            <th>End</th>
            <th class="num">Items</th>
            <th />
          </tr>
        </thead>
        <tbody>
          {sorted.map((p) => (
            <tr key={p.id}>
              <td>
                <OrderButtons onMove={(dir) => update((dd) => reorder(dd.phases, p.id, dir))} />
              </td>
              <td>
                <TextInput value={p.name} onCommit={(v) => update((dd) => void (dd.phases.find((x) => x.id === p.id)!.name = v.trim() || p.name))} />
              </td>
              <td>
                <DateInput value={p.startDate} onCommit={(v) => update((dd) => void (dd.phases.find((x) => x.id === p.id)!.startDate = v))} />
              </td>
              <td>
                <DateInput value={p.endDate} onCommit={(v) => update((dd) => void (dd.phases.find((x) => x.id === p.id)!.endDate = v))} />
              </td>
              <td class="num">{usage(d, (i) => i.phaseId === p.id)}</td>
              <td>
                <button
                  class="btn tiny danger-text"
                  onClick={async () => {
                    if (await confirmDelete(p.name, usage(d, (i) => i.phaseId === p.id), 'They become unscheduled.')) update((dd) => deletePhase(dd, p.id));
                  }}
                >
                  ✕
                </button>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </Section>
  );
}

function RoomsEditor({ d }: { d: PlannerData }) {
  return (
    <Section
      title="Rooms"
      actions={
        <button class="btn small" onClick={() => update((dd) => void dd.rooms.push(newRoom()))}>
          + Room
        </button>
      }
    >
      <table class="data-table">
        <thead>
          <tr>
            <th>Name</th>
            <th>Notes</th>
            <th class="num">Items</th>
            <th />
          </tr>
        </thead>
        <tbody>
          {d.rooms.map((r) => (
            <tr key={r.id}>
              <td>
                <TextInput value={r.name} onCommit={(v) => update((dd) => void (dd.rooms.find((x) => x.id === r.id)!.name = v.trim() || r.name))} />
              </td>
              <td>
                <TextInput value={r.notes} onCommit={(v) => update((dd) => void (dd.rooms.find((x) => x.id === r.id)!.notes = v))} />
              </td>
              <td class="num">{usage(d, (i) => i.roomId === r.id)}</td>
              <td>
                <button
                  class="btn tiny danger-text"
                  onClick={async () => {
                    if (await confirmDelete(r.name, usage(d, (i) => i.roomId === r.id), 'They become unassigned.')) update((dd) => deleteRoom(dd, r.id));
                  }}
                >
                  ✕
                </button>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </Section>
  );
}

function BackupSection({ d }: { d: PlannerData }) {
  return (
    <Section title="Backup">
      <p class="small muted">
        Download the whole plan as <code>planner.json</code>, or import one. An import replaces the plan and is committed straight away (the
        current version stays in History).
      </p>
      <div class="row gap">
        <button
          class="btn"
          onClick={() => {
            const date = new Date().toISOString().slice(0, 10);
            downloadJSON(`planner-backup-${date}.json`, serialize(d));
            if (dirty.value) toast('Backup includes your unsaved changes.');
          }}
        >
          Download planner.json
        </button>
        <label class="btn">
          Import planner.json…
          <input
            type="file"
            accept=".json,application/json"
            hidden
            onChange={async (e) => {
              const input = e.target as HTMLInputElement;
              const file = input.files?.[0];
              input.value = '';
              if (!file) return;
              let data: PlannerData;
              try {
                data = migrate(JSON.parse(await file.text()));
              } catch (err) {
                toast(`Not a valid planner file: ${(err as Error).message}`, 'error');
                return;
              }
              const changes = describeChanges(d, data);
              const ok = await confirmDialog({
                title: `Import ${file.name}?`,
                body: (
                  <div>
                    <p>
                      {data.items.length} items, {data.vendors.length} vendors, {data.scenarios.length} scenarios. This replaces the current plan
                      and commits it to GitHub.
                    </p>
                    <ChangeList changes={changes} />
                  </div>
                ),
                confirm: 'Import and commit',
                danger: true,
              });
              if (ok) await replaceRemote(data, `Import backup ${file.name}`, 'Import');
            }}
          />
        </label>
      </div>
    </Section>
  );
}

export function SettingsView({ connectOnly = false }: { connectOnly?: boolean }) {
  const d = doc.value;
  return (
    <div class="page settings">
      <Section title="Data repository">
        <ConnectionForm />
      </Section>
      {!connectOnly && d && loadState.value === 'ready' && (
        <>
          <RoomsEditor d={d} />
          <TagsEditor d={d} />
          <RequirementsEditor d={d} />
          <StatusesEditor d={d} />
          <PhasesEditor d={d} />
          <BackupSection d={d} />
        </>
      )}
      {!connectOnly && d && <p class="small muted">Vendors are managed on the Vendors page; the budget on the Budget page.</p>}
      {!connectOnly && !d && <p class="muted">Connect to a data repository to edit lists.</p>}
    </div>
  );
}
