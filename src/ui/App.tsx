import { money } from '../model/money';
import { MASTER_ID } from '../model/types';
import { budgetAmount } from '../logic/summary';
import {
  activeScenarioId,
  calc,
  config,
  dirty,
  doc,
  isConfigured,
  lastSavedAt,
  loadError,
  loadRemote,
  loadState,
  pendingChanges,
  save,
  saving,
  createRemoteFile,
} from '../store/store';
import { DialogHost, Toasts } from './components/Dialogs';
import { href, route } from './router';
import { ItemsView } from './views/ItemsView';
import { ItemPanel } from './views/ItemPanel';
import { VendorsView, VendorPage, VendorPrint } from './views/VendorsView';
import { RoomsView } from './views/RoomsView';
import { TimelineView } from './views/TimelineView';
import { BudgetView } from './views/BudgetView';
import { ScenariosView, CompareView } from './views/ScenariosView';
import { HistoryView } from './views/HistoryView';
import { SettingsView } from './views/SettingsView';

const NAV: Array<[string, string]> = [
  ['items', 'Items'],
  ['vendors', 'Vendors'],
  ['rooms', 'Rooms'],
  ['timeline', 'Timeline'],
  ['budget', 'Budget'],
  ['scenarios', 'Scenarios'],
  ['compare', 'Compare'],
  ['history', 'History'],
  ['settings', 'Settings'],
];

function ScenarioSelect() {
  const d = doc.value!;
  return (
    <label class="scenario-select" title="Every view and total is calculated for the active scenario">
      <span>Scenario</span>
      <select
        value={activeScenarioId.value}
        onChange={(e) => (activeScenarioId.value = (e.target as HTMLSelectElement).value)}
        class={activeScenarioId.value !== MASTER_ID ? 'is-scenario' : ''}
      >
        <option value={MASTER_ID}>Master plan</option>
        {d.scenarios.map((s) => (
          <option key={s.id} value={s.id}>
            {s.name}
          </option>
        ))}
      </select>
    </label>
  );
}

function BudgetPill() {
  const c = calc.value!;
  const budget = budgetAmount(c.data);
  const left = budget - c.total;
  return (
    <a class={`budget-pill ${left < 0 ? 'over' : ''}`} href={href('budget')} title="Active scenario total vs. budget">
      <span>
        Total <strong>{money(c.total)}</strong>
      </span>
      <span>
        {left < 0 ? 'Over by' : 'Left'} <strong>{money(Math.abs(left))}</strong>
      </span>
    </a>
  );
}

function SaveControls() {
  const isDirty = dirty.value;
  const n = pendingChanges.value.length;
  return (
    <div class="save-controls">
      {isDirty ? (
        <span class="unsaved" title={pendingChanges.value.slice(0, 10).join('\n')}>
          <span class="dot" /> Unsaved changes{n ? ` (${n})` : ''}
        </span>
      ) : (
        <span class="saved muted">
          {lastSavedAt.value ? `Saved ${new Date(lastSavedAt.value).toLocaleTimeString([], { timeStyle: 'short' })}` : 'All changes saved'}
        </span>
      )}
      <button class="btn primary" disabled={!isDirty || saving.value} onClick={() => save()} title="Save to GitHub (Ctrl+S)">
        {saving.value ? 'Saving…' : 'Save'}
      </button>
    </div>
  );
}

function Header() {
  const ready = loadState.value === 'ready' && doc.value;
  const current = route.value[0];
  return (
    <header class="app-header">
      <div class="brand">
        <a href={href('items')}>Innovation Lab Planner</a>
      </div>
      {ready && <ScenarioSelect />}
      {ready && <BudgetPill />}
      <div class="spacer" />
      {ready && <SaveControls />}
      <nav class="app-nav">
        {NAV.map(([key, label]) =>
          !ready && key !== 'settings' ? null : (
            <a key={key} href={href(key)} class={current === key ? 'active' : ''}>
              {label}
            </a>
          ),
        )}
      </nav>
    </header>
  );
}

function StatusScreen() {
  const st = loadState.value;
  if (!isConfigured.value) {
    return (
      <div class="center-screen">
        <h1>Welcome</h1>
        <p>Connect a private GitHub repository to store your plan. Your data is saved there as one JSON file.</p>
        <SettingsView connectOnly />
      </div>
    );
  }
  if (st === 'loading' || st === 'idle') return <div class="center-screen muted">Loading {config.value.path}…</div>;
  if (st === 'missing') {
    const c = config.value;
    return (
      <div class="center-screen">
        <h1>No data file yet</h1>
        <p>
          Couldn't find <code>{c.path}</code> on branch <code>{c.branch}</code> of{' '}
          <code>
            {c.owner}/{c.repo}
          </code>
          .
        </p>
        <p class="muted">{loadError.value}</p>
        <p>If the repository and branch are right, create the file now:</p>
        <div class="row gap">
          <button class="btn primary" onClick={() => createRemoteFile('seed')}>
            Create with sample data
          </button>
          <button class="btn" onClick={() => createRemoteFile('empty')}>
            Create empty plan
          </button>
          <a class="btn" href={href('settings')}>
            Check settings
          </a>
          <button class="btn" onClick={() => loadRemote()}>
            Retry
          </button>
        </div>
        <p class="muted small">The repository must already exist and have at least one commit (initialize it with a README).</p>
      </div>
    );
  }
  if (st === 'error') {
    return (
      <div class="center-screen">
        <h1>Couldn't load the plan</h1>
        <p class="error-text">{loadError.value}</p>
        <div class="row gap">
          <button class="btn primary" onClick={() => loadRemote()}>
            Retry
          </button>
          <a class="btn" href={href('settings')}>
            Settings
          </a>
        </div>
      </div>
    );
  }
  return null;
}

function Main() {
  const [view, id, sub] = route.value;
  if (view === 'settings') return <SettingsView />;
  if (loadState.value !== 'ready' || !doc.value) return <StatusScreen />;
  switch (view) {
    case 'vendors':
      if (id && sub === 'print') return <VendorPrint vendorId={id} />;
      return id ? <VendorPage vendorId={id} /> : <VendorsView />;
    case 'rooms':
      return <RoomsView />;
    case 'timeline':
      return <TimelineView />;
    case 'budget':
      return <BudgetView />;
    case 'scenarios':
      return <ScenariosView />;
    case 'compare':
      return <CompareView />;
    case 'history':
      return <HistoryView />;
    default:
      return <ItemsView />;
  }
}

export function App() {
  const isPrint = route.value[0] === 'vendors' && route.value[2] === 'print';
  if (isPrint && loadState.value === 'ready') {
    return (
      <>
        <Main />
        <DialogHost />
      </>
    );
  }
  return (
    <div class="app">
      <Header />
      <main class="app-main">
        <Main />
      </main>
      {loadState.value === 'ready' && <ItemPanel />}
      <DialogHost />
      <Toasts />
    </div>
  );
}
