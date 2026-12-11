// End-to-end acceptance check: runs the built app in Chromium against a mock
// GitHub API and walks through the brief's acceptance checks.
//
//   npm run build && npx vite preview --port 4173 &
//   node e2e/acceptance.mjs            (BASE_URL defaults to http://localhost:4173/)
//
// Needs the `playwright` package and a Chromium browser.
import { createRequire } from 'node:module';
import { mkdirSync } from 'node:fs';
import { createMockGitHub } from './mock-github.mjs';

// require() so a globally installed Playwright (NODE_PATH) also works.
const { chromium } = createRequire(import.meta.url)('playwright');

const BASE = process.env.BASE_URL ?? 'http://localhost:4173/';
const SHOTS = process.env.SHOTS ?? '';
const gh = createMockGitHub();
const consoleLines = [];
const results = [];

function check(name, ok, detail = '') {
  results.push({ name, ok, detail });
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? `  (${detail})` : ''}`);
}

const browser = await chromium.launch();
const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1, acceptDownloads: true });
await context.route('https://api.github.com/**', (route) => gh.handle(route));

async function newPage() {
  const page = await context.newPage();
  page.on('console', (m) => consoleLines.push(m.text()));
  page.on('pageerror', (e) => consoleLines.push(`PAGEERROR ${e.message}`));
  page.on('dialog', (d) => d.accept());
  return page;
}
const shot = async (page, name) => {
  if (!SHOTS) return;
  mkdirSync(SHOTS, { recursive: true });
  await page.screenshot({ path: `${SHOTS}/${name}.png`, fullPage: false });
};
const headerTotal = async (page) => (await page.locator('.budget-pill span').first().innerText()).replace(/[^\d.]/g, '');
const money = (s) => Math.round(Number(String(s).replace(/[^\d.-]/g, '')) * 100);
const modal = (page) => page.locator('.modal');
const clickModal = (page, label) => page.locator('.modal').last().getByRole('button', { name: label, exact: true }).click();

// ---------- Connect and create the data file ----------
const page = await newPage();
await page.goto(BASE);
await page.getByPlaceholder('your-github-username').fill(gh.owner);
await page.getByPlaceholder('github_pat_…').fill(gh.token);
await page.getByRole('button', { name: 'Save and connect' }).click();
await page.getByRole('button', { name: 'Create with sample data' }).click();
await page.locator('.items-table').waitFor();
check('Creates planner.json with sample data as a commit', gh.commits.length === 1 && gh.commits[0].message.includes('sample'));
await shot(page, '01-items');

// ---------- Lathe exclusion in a scenario ----------
const latheRow = () => page.locator('tr.item-row[data-name^=\"Metal lathe\"]');
await page.locator('.scenario-select select').selectOption({ label: 'Scenario C: Budget vendors' });
const totalBefore = money(await headerTotal(page));
const removalText = await latheRow().locator('td.num.money').nth(1).innerText();
const removal = money(removalText);
await latheRow().locator('td.col-included input[type=checkbox]').uncheck();
const totalAfter = money(await headerTotal(page));
const chuckRow = page.locator('tr.item-row[data-name^=\"4-jaw chuck\"]');
const kitRow = page.locator('tr.item-row[data-name^=\"Lathe tooling\"]');
check(
  'Excluding the lathe greys out the chuck and tooling with a reason',
  (await chuckRow.getAttribute('class')).includes('inactive') &&
    (await kitRow.getAttribute('class')).includes('inactive') &&
    (await chuckRow.locator('.reason').innerText()).includes('Out because Metal lathe 14×40 is excluded'),
);
check('Scenario total drops by the lathe’s removal cost', totalBefore - totalAfter === removal, `${totalBefore} - ${totalAfter} vs ${removal}`);
await shot(page, '02-lathe-excluded');
await latheRow().locator('td.col-included input[type=checkbox]').check();
check('Re-including the lathe restores everything', money(await headerTotal(page)) === totalBefore && !(await chuckRow.getAttribute('class')).includes('inactive'));

// ---------- Shared dust collector ----------
const rowFor = (prefix) => page.locator(`tr.item-row[data-name^=\"${prefix}\"]`);
await rowFor('CNC router').locator('td.col-included input').uncheck();
const dustActiveAfterRouter = !(await rowFor('Cyclone dust').getAttribute('class')).includes('inactive');
await rowFor('Cabinet table saw').locator('td.col-included input').uncheck();
const dustInactiveAfterBoth = (await rowFor('Cyclone dust').getAttribute('class')).includes('inactive');
check('Excluding the router keeps the dust collector; excluding both drops it', dustActiveAfterRouter && dustInactiveAfterBoth);
await rowFor('CNC router').locator('td.col-included input').check();
await rowFor('Cabinet table saw').locator('td.col-included input').check();

// ---------- Tree view shows shared marker ----------
await page.getByRole('button', { name: 'Tree', exact: true }).click();
const dustRows = await page.locator('tr.item-row[data-name^=\"Cyclone dust\"]').count();
const sharedBadges = await page.locator('tr.item-row[data-name^=\"Cyclone dust\"]').locator('.badge.shared').count();
check('Tree view shows a shared child under each parent with a marker', dustRows === 2 && sharedBadges === 2);
await shot(page, '03-tree');
await page.getByRole('button', { name: 'Flat', exact: true }).click();

// ---------- Cycle rejection ----------
await page.locator('.scenario-select select').selectOption({ label: 'Master plan' });
await latheRow().locator('.open-btn').click({ force: true });
await page.locator('.item-panel').waitFor();
const parentSelect = page.locator('.item-panel select.add-select').filter({ hasText: '+ Add parent…' });
const chuckOption = await parentSelect.locator('option', { hasText: '4-jaw chuck' }).getAttribute('value');
await parentSelect.selectOption(chuckOption);
const err = await page.locator('.item-panel .error-text').innerText();
check('Making an item its own ancestor is rejected with a message', err.includes('its own ancestor'), err);
await shot(page, '04-panel');

// ---------- Offer price change flows everywhere ----------
// Change the laser's selected offer price in the panel and compare totals.
await page.locator('.item-panel').getByRole('button', { name: '✕' }).first().click();
await rowFor('CO₂ laser').locator('.open-btn').click({ force: true });
const masterBefore = money(await headerTotal(page));
const priceInput = page.locator('.offers-table tr.selected .money-input input').first();
const oldPrice = money(await priceInput.inputValue());
await priceInput.fill(String((oldPrice + 10000) / 100));
await priceInput.press('Enter');
const masterAfter = money(await headerTotal(page));
check('Changing an offer price updates the totals', masterAfter - masterBefore === 10000, `${masterAfter - masterBefore}`);
await page.keyboard.press('Escape');

// ---------- Save with Ctrl+S and an auto-generated message ----------
check('Unsaved-changes indicator is visible', await page.locator('.unsaved').isVisible());
await page.keyboard.press('Control+s');
await modal(page).waitFor();
const msg = await page.locator('.modal textarea').inputValue();
check('Save dialog proposes a commit message from the changes', /price/i.test(msg), msg.split('\n')[0]);
await clickModal(page, 'Commit');
await page.locator('.saved').waitFor();
check('Save writes a commit', gh.commits.length === 2 && gh.commits[1].message === msg.trim());

// ---------- Conflict between two tabs ----------
const page2 = await newPage();
await page2.goto(BASE);
await page2.locator('.items-table').waitFor();
// Tab 1 edits and saves
await rowFor('Workbench').locator('td.num input.num').first().fill('7');
await rowFor('Workbench').locator('td.num input.num').first().press('Enter');
await page.keyboard.press('Control+s');
await clickModal(page, 'Commit');
await page.locator('.saved').waitFor();
const commitsBeforeConflict = gh.commits.length;
// Tab 2 edits and saves → conflict
const row2 = page2.locator('tr.item-row[data-name^=\"FDM 3D printer\"]');
await row2.locator('td.num input.num').first().fill('9');
await row2.locator('td.num input.num').first().press('Enter');
await page2.keyboard.press('Control+s');
await clickModal(page2, 'Commit');
await page2.getByText('The file changed on GitHub').waitFor();
check('Second tab’s save triggers the conflict prompt', true);
check('Nothing is overwritten before confirming', gh.commits.length === commitsBeforeConflict);
await shot(page2, '05-conflict');
await clickModal(page2, 'Overwrite remote…');
await clickModal(page2, 'Cancel');
check('Cancelling the overwrite confirmation writes nothing', gh.commits.length === commitsBeforeConflict);
// Retry and actually overwrite
await page2.keyboard.press('Control+s');
await clickModal(page2, 'Commit');
await page2.getByText('The file changed on GitHub').waitFor();
await clickModal(page2, 'Overwrite remote…');
await clickModal(page2, 'Overwrite');
await page2.locator('.saved').waitFor();
check('Overwrite after confirmation commits', gh.commits.length === commitsBeforeConflict + 1);
await page2.close();

// ---------- Draft restore ----------
await page.reload();
await page.getByText('Restore unsaved changes?').waitFor({ timeout: 1500 }).then(
  () => clickModal(page, 'Discard draft').then(() => clickModal(page, 'Discard')),
  () => {},
);
await page.locator('.items-table').waitFor();
await rowFor('Workbench').locator('input.name-input').fill('Workbench (oak top)');
await rowFor('Workbench').locator('input.name-input').press('Enter');
await page.close();
const page3 = await newPage();
await page3.goto(BASE);
await page3.getByText('Restore unsaved changes?').waitFor();
check('Reopening with unsaved changes offers to restore the draft', true);
await shot(page3, '06-draft');
await clickModal(page3, 'Restore draft');
check('Restored draft shows the change', (await page3.locator('tr.item-row[data-name="Workbench (oak top)"]').count()) === 1);

// ---------- Vendor export matches vendor page ----------
await page3.goto(BASE + '#/vendors');
await page3.getByRole('link', { name: 'Precision Tools Inc.' }).click();
await page3.getByRole('heading', { name: /Selected from/ }).waitFor();
const vendorTotal = await page3.locator('.data-table tfoot td.money').first().innerText();
await shot(page3, '07-vendor');
const [dl] = await Promise.all([page3.waitForEvent('download'), page3.getByRole('button', { name: 'Order list CSV' }).click()]);
const csv = await (await import('node:fs/promises')).readFile(await dl.path(), 'utf8');
const lastLine = csv.trim().split('\n').pop();
check('Vendor export total matches the vendor page', lastLine.includes(vendorTotal.replace(/,/g, '')) || lastLine.includes(`"${vendorTotal}"`), `${lastLine} vs ${vendorTotal}`);

// ---------- History restore ----------
await page3.keyboard.press('Control+s');
await clickModal(page3, 'Commit');
await page3.locator('.saved').waitFor();
await page3.goto(BASE + '#/history');
await page3.locator('.history-table tbody tr').nth(2).waitFor();
const countBefore = gh.commits.length;
const replacedSha = gh.head().sha;
await page3.locator('.history-table tbody tr').last().getByRole('button', { name: 'View' }).click();
await page3.locator('.version-view').waitFor();
await shot(page3, '08-history');
await page3.getByRole('button', { name: 'Restore this version' }).click();
await clickModal(page3, 'Restore as new commit');
await page3.waitForFunction((n) => document.querySelectorAll('.history-table tbody tr').length > n, countBefore);
check(
  'Restoring adds a new commit and keeps the replaced version in history',
  gh.commits.length === countBefore + 1 && gh.head().message.startsWith('Restore version from') && gh.commits.some((c) => c.sha === replacedSha),
  gh.head().message,
);

// ---------- Other views render ----------
for (const view of ['rooms', 'timeline', 'budget', 'scenarios', 'compare', 'settings']) {
  await page3.goto(BASE + '#/' + view);
  await page3.locator('.section').first().waitFor();
  await shot(page3, `09-${view}`);
}

// ---------- Token hygiene ----------
const tokenInUrl = gh.requests.some((r) => r.url.includes(gh.token));
const tokenInConsole = consoleLines.some((l) => l.includes(gh.token));
const tokenInData = gh.commits.some((c) => c.text.includes(gh.token) || c.message.includes(gh.token));
check('Token never appears in a URL, the console or the data repo', !tokenInUrl && !tokenInConsole && !tokenInData);
const errors = consoleLines.filter((l) => /PAGEERROR|Error/.test(l));
check('No page errors', errors.length === 0, errors.slice(0, 3).join(' | '));

await browser.close();
const failed = results.filter((r) => !r.ok);
console.log(`\n${results.length - failed.length}/${results.length} checks passed`);
process.exit(failed.length ? 1 : 0);
