# Innovation Lab Planner

A single-user desktop web app for planning everything a university innovation lab (makerspace) needs to buy, and tracking it against a budget.

The app is a static site (Vite + TypeScript + Preact) deployed to GitHub Pages. It has no backend: your plan is one JSON file, `planner.json`, in a **separate private GitHub repo** that the app reads and writes through the GitHub REST API. Every save is a commit, so every version can be recovered.

## Setup

### 1. Deploy the app

1. In this repo on GitHub, open **Settings → Pages** and set **Source** to **GitHub Actions**.
2. Merge to `main`. The workflow in `.github/workflows/deploy.yml` runs the tests, builds, and publishes to `https://<owner>.github.io/<repo>/`.

The app repo contains no data and no secrets.

### 2. Create the data repo

1. Create a new **private** repository, for example `lab-planner-data`.
2. Tick **Add a README file** so the repo has a first commit and a `main` branch.

You don't need to add `planner.json` yourself: the app offers to create it (with sample data or empty) the first time it connects. If you'd rather start from a file, commit [`seed/planner.json`](seed/planner.json).

### 3. Create a token

GitHub → **Settings → Developer settings → Personal access tokens → Fine-grained tokens → Generate new token**:

- **Repository access:** Only select repositories → your data repo.
- **Repository permissions:** **Contents: Read and write**. (Metadata: Read-only is added automatically.)
- Pick an expiry you're comfortable with; you'll paste a new token into Settings when it expires.

### 4. Connect

Open the app, fill in the owner, data repo name, branch (`main`), file path (`planner.json`) and the token, then **Save and connect**. **Test connection** checks that the repo is reachable, private and writable.

The token is stored only in this browser's `localStorage` and sent only in the `Authorization` header to `api.github.com`. It is never logged, put in a URL, or written to either repo. Use **Forget token** in Settings to remove it from a browser.

## Using it

- **Save** with the Save button or **Ctrl+S**. The header shows an unsaved-changes indicator. The save dialog proposes a commit message built from what changed (for example “Removed Metal lathe 14×40 from Scenario B; updated price of 4-jaw chuck 8"”), which you can edit.
- **Conflicts:** if the file was saved from another tab or device since you loaded it, the save is rejected and you choose **Reload remote version** (discards your changes) or **Overwrite remote** (the version you replace stays in History). Both ask for confirmation; nothing is ever overwritten silently.
- **Local draft:** unsaved changes are written to `localStorage` on every change. If you close the tab and come back, the app offers to restore them, and tells you whether they're newer than the version on GitHub.
- **Scenario selector** (header): every view and total is calculated for the active scenario. In a scenario, ticking an item in or out, changing its quantity or picking a vendor changes only that scenario (marked with a purple dot; “reset to master” undoes it). Everything else — names, prices, notes, tags, rooms — is shared.
- **Item details:** click **Details →** on a row (or any item link) to open the side panel with offers, dependencies, requirements, extra costs, specs, links and notes.

### Views

| View | What it shows |
| --- | --- |
| Items | Main table: choose and sort columns, search, filter (tag, room, vendor, status, phase, priority), group with subtotals, flat or tree view, inline editing, hide excluded/inactive. Export exactly what's on screen. |
| Vendors | Item count and total of active items selected from each vendor. A vendor page lists selected items, other offers with the price difference, and contact and shipping details; export or print an order list. |
| Rooms | Items, total and summed infrastructure requirements per room, plus Unassigned. |
| Timeline | Spend per phase (or per month) with cumulative spend against the budget line. |
| Budget | Editable budget, total and remaining with an over-budget warning, committed vs. planned, one-time vs. recurring, subtotals by tag group, room, phase and status. |
| Scenarios | Create, duplicate, rename, delete, notes, list of overrides, and **Promote to master**. |
| Compare | 2–4 scenarios side by side: totals, remaining budget, subtotals by room/tag group/phase/vendor, and item differences. |
| History | Commits that touched `planner.json`; view any version read-only with a summary of how the current plan differs, and restore it as a new commit. |
| Settings | Connection and token; editors for rooms, tag groups and tags, requirements, statuses (and which count as committed), phases; backup download and import. |

## How the numbers work

- **Item total** = quantity × unit cost + extra costs. The unit cost comes from the selected offer; with no offer selected, the item's manual unit cost is used. Extra costs (freight, liftgate, installation) are added once per item line, not per unit.
- **Active rule:** an item is active when its own inclusion (master setting or scenario override) is on **and** it has no parents or at least one active parent, applied recursively. Excluding a parent never changes a child's own setting, so re-including the parent brings the children back as they were.
- **Removal cost** = how much the active scenario's total would drop if the item were excluded: the item plus every descendant that would go inactive with it. Shared children that still have another active parent don't count.
- **Totals** count each active item once, however many parents it has. Tag-group subtotals are the one exception by design: an item with two tags in the same group appears under both tags, as the Budget page notes.
- **Recurring items** (consumables, subscriptions) carry an annual cost. Scenario totals include one year of it; the Budget page shows one-time and recurring annual totals separately.
- **Infrastructure requirements** are entered per unit and multiplied by the item's quantity in room totals (4 printers × 1 network drop = 4 drops).
- **Committed spend** is the total of active items whose status is marked “committed” in Settings (by default Ordered, Received and Installed).
- **Promote** applies a scenario's overrides to the master plan, after a confirmation, and clears them from that scenario. Overrides in other scenarios that now match the master plan are dropped, since they no longer change anything.

## Data file

`planner.json` holds `schemaVersion` and arrays of `items`, `vendors`, `offers`, `rooms`, `tagGroups`, `tags`, `requirements`, `phases`, `statuses`, `budgets` (one entry for now) and `scenarios`. Every record has a UUID and refers to others by ID; money is integer cents (USD). The master plan isn't stored as a scenario: it's the items' own `included` and `quantity` and the offers' `selected` flags. A scenario stores only its `overrides` per item ID (`included`, `quantity`, `selectedOfferId`).

Types are in [`src/model/types.ts`](src/model/types.ts). When loading a file with an older `schemaVersion`, the app runs the functions in [`src/model/migrations.ts`](src/model/migrations.ts); to change the schema, bump `SCHEMA_VERSION` and add a migration. A file from a newer app version is refused rather than damaged.

## Development

```bash
npm install
```

```bash
npm run dev        # local dev server
```

```bash
npm test           # unit tests (dependency graph, scenarios, totals, commit messages, migrations)
```

```bash
npm run build      # type-check and build to dist/
```

```bash
npm run seed       # regenerate seed/planner.json from src/model/seed.ts
```

The end-to-end acceptance check runs the built app in Chromium against an in-memory mock of the GitHub API ([`e2e/mock-github.mjs`](e2e/mock-github.mjs)) and walks through the acceptance checks in the brief. It needs the `playwright` package and a Chromium browser:

```bash
npm run build && npx vite preview --port 4173
```

```bash
npm run e2e
```

### Layout

```
src/model/     data types, factories, money, migrations, seed data
src/logic/     pure logic: scenario engine and active rule (calc.ts), edits (ops.ts),
               aggregations (summary.ts), items-table model (table.ts), change descriptions (changes.ts)
src/github/    GitHub REST client for one file
src/store/     app state, load/save/conflict/draft handling, dialogs
src/ui/        Preact views and components
src/export/    CSV and XLSX export (SheetJS, loaded on demand)
tests/         unit tests (Vitest)
e2e/           browser acceptance check with a mock GitHub API
```
