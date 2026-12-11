/**
 * Application state: the planner document, its sync state with GitHub,
 * the local draft, and the active scenario.
 */
import { batch, computed, effect, signal } from '@preact/signals';
import { produce } from 'immer';
import * as gh from '../github/api';
import type { RepoConfig } from '../github/api';
import { computeScenario } from '../logic/calc';
import { commitMessage, describeChanges } from '../logic/changes';
import { EditError } from '../logic/ops';
import { emptyPlanner } from '../model/factory';
import { migrate } from '../model/migrations';
import { seedPlanner } from '../model/seed';
import type { ID, PlannerData } from '../model/types';
import { MASTER_ID } from '../model/types';
import { alertDialog, confirmDialog, openDialog, toast } from './dialogs';
import { KEYS, readJSON, remove, writeJSON } from './prefs';

/* ---------- Connection settings ---------- */

export const DEFAULT_CONFIG: RepoConfig = { token: '', owner: '', repo: 'lab-planner-data', branch: 'main', path: 'planner.json' };

export const config = signal<RepoConfig>({ ...DEFAULT_CONFIG, ...readJSON<Partial<RepoConfig>>(KEYS.config, {}) });
export const isConfigured = computed(() => {
  const c = config.value;
  return !!(c.token && c.owner && c.repo && c.branch && c.path);
});

export function saveConfig(c: RepoConfig) {
  const clean = {
    token: c.token.trim(),
    owner: c.owner.trim(),
    repo: c.repo.trim(),
    branch: c.branch.trim() || 'main',
    path: c.path.trim().replace(/^\/+/, '') || 'planner.json',
  };
  config.value = clean;
  writeJSON(KEYS.config, clean);
}

function repoKey(c: RepoConfig = config.value): string {
  return `${c.owner}/${c.repo}@${c.branch}:${c.path}`;
}

/* ---------- Document state ---------- */

export type LoadState = 'idle' | 'loading' | 'ready' | 'missing' | 'error';

export const doc = signal<PlannerData | null>(null);
/** The version last loaded from or saved to GitHub. */
export const base = signal<PlannerData | null>(null);
export const sha = signal<string | null>(null);
export const loadState = signal<LoadState>('idle');
export const loadError = signal<string>('');
export const saving = signal(false);
export const lastSavedAt = signal<string | null>(null);

export function serialize(d: PlannerData): string {
  return JSON.stringify(d, null, 2) + '\n';
}

const baseText = computed(() => (base.value ? serialize(base.value) : null));
export const dirty = computed(() => {
  if (!doc.value) return false;
  if (!base.value) return true;
  return serialize(doc.value) !== baseText.value;
});
export const pendingChanges = computed(() =>
  doc.value && base.value && dirty.value ? describeChanges(base.value, doc.value) : [],
);

/* ---------- Active scenario ---------- */

export const activeScenarioId = signal<ID>(readJSON<ID>(KEYS.activeScenario, MASTER_ID));
effect(() => {
  writeJSON(KEYS.activeScenario, activeScenarioId.value);
});
/** Fall back to the master plan if the active scenario disappears. */
effect(() => {
  const d = doc.value;
  if (d && activeScenarioId.value !== MASTER_ID && !d.scenarios.some((s) => s.id === activeScenarioId.value)) {
    activeScenarioId.value = MASTER_ID;
  }
});

export const calc = computed(() => (doc.value ? computeScenario(doc.value, activeScenarioId.value) : null));

/** Item shown in the detail panel. */
export const openItemId = signal<ID | null>(null);

/* ---------- Editing ---------- */

/**
 * Apply an edit to the document. EditErrors (like a dependency cycle) are
 * shown to the user and the document is left unchanged.
 */
export function update(recipe: (d: PlannerData) => void): boolean {
  const cur = doc.value;
  if (!cur) return false;
  try {
    doc.value = produce(cur, recipe);
    return true;
  } catch (e) {
    if (e instanceof EditError) {
      alertDialog("Can't make that change", e.message);
      return false;
    }
    throw e;
  }
}

/* ---------- Local draft ---------- */

interface Draft {
  repoKey: string;
  baseSha: string | null;
  updatedAt: string;
  data: PlannerData;
}

let draftSuspended = false;
effect(() => {
  const d = doc.value;
  const isDirty = dirty.value;
  if (draftSuspended || !d || loadState.peek() !== 'ready') return;
  if (isDirty) {
    const draft: Draft = { repoKey: repoKey(), baseSha: sha.peek(), updatedAt: new Date().toISOString(), data: d };
    if (!writeJSON(KEYS.draft, draft)) toast('Could not write the local draft (browser storage full?)', 'error');
  } else {
    remove(KEYS.draft);
  }
});

function readDraft(): Draft | null {
  const d = readJSON<Draft | null>(KEYS.draft, null);
  if (!d || d.repoKey !== repoKey() || !d.data) return null;
  return d;
}

/* ---------- Loading ---------- */

function fmtTime(iso: string | null): string {
  if (!iso) return 'unknown time';
  return new Date(iso).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' });
}

function setLoaded(data: PlannerData, newSha: string | null) {
  draftSuspended = true;
  batch(() => {
    base.value = data;
    doc.value = data;
    sha.value = newSha;
    loadState.value = 'ready';
    loadError.value = '';
  });
  draftSuspended = false;
}

/** Load planner.json from GitHub; offer to restore a local draft if there is one. */
export async function loadRemote(opts: { skipDraft?: boolean } = {}) {
  if (!isConfigured.value) {
    loadState.value = 'idle';
    return;
  }
  loadState.value = 'loading';
  let file: gh.LoadedFile;
  try {
    file = await gh.getFile(config.value);
  } catch (e) {
    if (e instanceof gh.NotFoundError) {
      // Might be the file, or the repo/branch. The "missing" screen explains both.
      loadState.value = 'missing';
      loadError.value = e.message;
      return;
    }
    loadState.value = 'error';
    loadError.value = (e as Error).message;
    return;
  }
  let data: PlannerData;
  try {
    data = migrate(JSON.parse(file.text));
  } catch (e) {
    loadState.value = 'error';
    loadError.value = `Couldn't read ${config.value.path}: ${(e as Error).message}`;
    return;
  }
  // Keep the draft aside before setLoaded (which would otherwise clear it).
  const draft = opts.skipDraft ? null : readDraft();
  setLoaded(data, file.sha);
  if (draft) await offerDraft(draft, data, file.sha);
}

async function offerDraft(draft: Draft, remote: PlannerData, remoteSha: string) {
  let restoredData: PlannerData;
  try {
    restoredData = migrate(draft.data);
  } catch {
    remove(KEYS.draft);
    return;
  }
  if (serialize(restoredData) === serialize(remote)) {
    remove(KEYS.draft);
    return;
  }
  let remoteDate: string | null = null;
  try {
    remoteDate = await gh.latestCommitDate(config.value);
  } catch {
    /* not essential */
  }
  const newer = !remoteDate || new Date(draft.updatedAt) > new Date(remoteDate);
  const changes = describeChanges(remote, restoredData);
  const baseChanged = draft.baseSha !== remoteSha;
  const r = await openDialog<'restore' | 'discard'>({
    title: 'Restore unsaved changes?',
    body: (
      <div>
        <p>
          This browser has unsaved changes from <strong>{fmtTime(draft.updatedAt)}</strong>.{' '}
          {newer ? (
            <>They are newer than the version on GitHub (saved {fmtTime(remoteDate)}).</>
          ) : (
            <strong>
              They are older than the version on GitHub (saved {fmtTime(remoteDate)}).
            </strong>
          )}
        </p>
        {baseChanged && (
          <p class="warn">
            The file on GitHub has been saved since these changes were made. Restoring and then saving will replace
            the GitHub version with this draft.
          </p>
        )}
        <ChangeList changes={changes} />
      </div>
    ),
    buttons: [
      { label: 'Discard draft', value: 'discard', kind: 'danger' },
      { label: 'Restore draft', value: 'restore', kind: 'primary' },
    ],
  });
  if (r.value === 'restore') {
    doc.value = restoredData;
    toast('Draft restored. Save to commit it.', 'success');
  } else if (r.value === 'discard') {
    const ok = await confirmDialog({
      title: 'Discard draft?',
      body: 'The unsaved changes in this browser will be lost.',
      confirm: 'Discard',
      danger: true,
    });
    if (ok) remove(KEYS.draft);
    else {
      doc.value = restoredData;
      toast('Draft restored. Save to commit it.', 'success');
    }
  } else {
    // Dismissed: keep the draft for next time, show the remote version.
  }
}

export function ChangeList({ changes, max = 12 }: { changes: string[]; max?: number }) {
  if (!changes.length) return <p class="muted">No differences.</p>;
  return (
    <ul class="change-list">
      {changes.slice(0, max).map((c, i) => (
        <li key={i}>{c}</li>
      ))}
      {changes.length > max && <li class="muted">…and {changes.length - max} more</li>}
    </ul>
  );
}

/** Create the data file in the repo, from sample data or empty. */
export async function createRemoteFile(kind: 'seed' | 'empty') {
  const data = kind === 'seed' ? seedPlanner() : emptyPlanner();
  saving.value = true;
  try {
    const res = await gh.putFile(
      config.value,
      serialize(data),
      null,
      kind === 'seed' ? 'Create planner data with sample data' : 'Create planner data',
    );
    setLoaded(data, res.sha);
    lastSavedAt.value = res.commitDate ?? new Date().toISOString();
    toast(`Created ${config.value.path}`, 'success');
  } catch (e) {
    alertDialog('Could not create the file', (e as Error).message);
  } finally {
    saving.value = false;
  }
}

/* ---------- Saving ---------- */

function blurActive() {
  const el = document.activeElement as HTMLElement | null;
  if (el && el !== document.body && typeof el.blur === 'function') el.blur();
}

/** Save with an editable, auto-generated commit message. */
export async function save() {
  blurActive();
  // Let change handlers triggered by blur run first.
  await Promise.resolve();
  const d = doc.value;
  if (!d || saving.value || loadState.value !== 'ready') return;
  if (!dirty.value) {
    toast('Nothing to save.');
    return;
  }
  const suggested = commitMessage(base.value, d);
  const r = await openDialog<boolean>({
    title: 'Save to GitHub',
    body: <ChangeList changes={pendingChanges.value} />,
    input: { label: 'Commit message', value: suggested, multiline: true },
    buttons: [
      { label: 'Cancel', value: false },
      { label: 'Commit', value: true, kind: 'primary' },
    ],
    wide: true,
  });
  if (!r.value) return;
  const message = r.text.trim() || suggested;
  await commit(d, sha.value, message);
}

async function commit(d: PlannerData, againstSha: string | null, message: string): Promise<boolean> {
  saving.value = true;
  try {
    const res = await gh.putFile(config.value, serialize(d), againstSha, message);
    draftSuspended = true;
    batch(() => {
      base.value = d;
      sha.value = res.sha;
    });
    draftSuspended = false;
    // If edits happened while saving, keep the draft for them; otherwise clear it.
    if (doc.value === d) remove(KEYS.draft);
    lastSavedAt.value = res.commitDate ?? new Date().toISOString();
    toast('Saved to GitHub', 'success');
    return true;
  } catch (e) {
    if (e instanceof gh.ConflictError) {
      saving.value = false;
      await resolveConflict(message);
      return false;
    }
    alertDialog('Save failed', (e as Error).message);
    return false;
  } finally {
    saving.value = false;
  }
}

/** The remote file changed since we loaded it. Never overwrite silently. */
async function resolveConflict(message: string) {
  const r = await openDialog<'reload' | 'overwrite' | 'cancel'>({
    title: 'The file changed on GitHub',
    body: (
      <div>
        <p>
          <strong>{config.value.path}</strong> was saved from somewhere else (another tab or device) after you loaded
          it. Your changes have not been saved.
        </p>
        <p>
          <strong>Reload</strong> fetches the GitHub version and discards your local changes.{' '}
          <strong>Overwrite</strong> replaces the GitHub version with yours (the other version stays in History).
        </p>
      </div>
    ),
    buttons: [
      { label: 'Cancel', value: 'cancel' },
      { label: 'Reload remote version…', value: 'reload', kind: 'danger' },
      { label: 'Overwrite remote…', value: 'overwrite', kind: 'danger' },
    ],
  });
  if (r.value === 'reload') {
    const ok = await confirmDialog({
      title: 'Discard your local changes?',
      body: 'Your unsaved changes will be lost and the GitHub version loaded.',
      confirm: 'Discard and reload',
      danger: true,
    });
    if (ok) {
      remove(KEYS.draft);
      await loadRemote({ skipDraft: true });
      toast('Reloaded the GitHub version', 'success');
    }
  } else if (r.value === 'overwrite') {
    const ok = await confirmDialog({
      title: 'Overwrite the GitHub version?',
      body: 'Your version becomes the latest. The version you replace can still be restored from History.',
      confirm: 'Overwrite',
      danger: true,
    });
    if (!ok) return;
    try {
      const latest = await gh.getFile(config.value);
      const d = doc.value!;
      await commit(d, latest.sha, message);
    } catch (e) {
      alertDialog('Overwrite failed', (e as Error).message);
    }
  }
}

/** Write a whole document as a new commit (restore and import). Local changes are discarded after confirmation. */
export async function replaceRemote(data: PlannerData, message: string, what: string): Promise<boolean> {
  if (dirty.value) {
    const ok = await confirmDialog({
      title: 'Discard unsaved changes?',
      body: `You have unsaved changes. ${what} will discard them.`,
      confirm: 'Discard and continue',
      danger: true,
    });
    if (!ok) return false;
  }
  saving.value = true;
  try {
    const res = await gh.putFile(config.value, serialize(data), sha.value, message);
    remove(KEYS.draft);
    setLoaded(data, res.sha);
    lastSavedAt.value = res.commitDate ?? new Date().toISOString();
    toast(`${what} committed`, 'success');
    return true;
  } catch (e) {
    if (e instanceof gh.ConflictError) {
      alertDialog(
        'The file changed on GitHub',
        'It was saved from somewhere else since you loaded it. Reload the page to get the latest version, then try again.',
      );
    } else {
      alertDialog(`${what} failed`, (e as Error).message);
    }
    return false;
  } finally {
    saving.value = false;
  }
}

/* ---------- Global keyboard and unload handling ---------- */

export function installGlobalHandlers() {
  window.addEventListener('keydown', (e) => {
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's') {
      e.preventDefault();
      if (dialogOpen()) return;
      void save();
    }
  });
  window.addEventListener('beforeunload', (e) => {
    if (dirty.value) {
      e.preventDefault();
      e.returnValue = '';
    }
  });
}

function dialogOpen(): boolean {
  return document.querySelector('.modal-backdrop') !== null;
}
