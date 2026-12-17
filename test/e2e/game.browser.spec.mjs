import { expect, test } from './fixture.mjs';

const storageKey = 'tic-tac-toe.game';
const board = (page) => page.getByRole('group', { name: 'Game board' });
const cell = (page, index, mark = 'empty') => board(page).getByRole('button', {
  name: `Row ${Math.floor(index / 3) + 1}, column ${index % 3 + 1}: ${mark}`,
  exact: true,
});
const status = (page) => page.getByRole('region', { name: 'Tic tac toe game' }).getByRole('status');
const history = (page) => page.getByRole('region', { name: 'Game history' });
const gameId = (page) => page.evaluate((key) => localStorage.getItem(key), storageKey);

async function openGame(page) {
  await page.goto('/');
  await expect(status(page)).toHaveText('X’s turn');
  await expect(board(page).getByRole('button', { name: /: empty$/ })).toHaveCount(9);
}

async function play(page, cells) {
  for (const [turn, index] of cells.entries()) {
    const mark = turn % 2 === 0 ? 'X' : 'O';
    await cell(page, index).click();
    await expect(cell(page, index, mark)).toHaveText(mark);
  }
}

async function newRound(page) {
  await page.getByRole('button', { name: 'New game' }).click();
  await expect(status(page)).toHaveText('X’s turn');
  await expect(board(page).getByRole('button', { name: /: empty$/ })).toHaveCount(9);
}

async function recordDatabase(info, name, app) {
  await info.attach(name, {
    body: JSON.stringify({ games: app.rows(), game_series: app.links() }, null, 2),
    contentType: 'application/json',
  });
}

test('AC-1 AC-2 TC-UI-001 saves the board and resumes it after refresh and a server restart', async ({ page, app }, info) => {
  await openGame(page);
  await expect(page.getByText('Your latest game is saved automatically.')).toBeVisible();
  const id = await gameId(page);
  expect(typeof id).toBe('string');
  expect(app.rows()).toEqual([{ id, board: '.........' }]);
  for (let tab = 0; tab < 3; tab++) await page.keyboard.press('Tab');
  await expect(cell(page, 0)).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(cell(page, 0, 'X')).toBeDisabled();
  await expect(status(page)).toHaveText('O’s turn');
  expect(app.rows()).toEqual([{ id, board: 'X........' }]);
  await recordDatabase(info, 'sqlite-before-restart', app);

  await page.reload();
  await expect(cell(page, 0, 'X')).toHaveText('X');
  await expect(status(page)).toHaveText('O’s turn');
  expect(await gameId(page)).toBe(id);

  await app.restart();
  const restored = page.waitForResponse((res) => new URL(res.url()).pathname === '/api/game' && res.request().method() === 'GET');
  await page.reload();
  expect((await restored).status()).toBe(200);
  await expect(status(page)).toHaveText('O’s turn');
  await expect(cell(page, 0, 'X')).toHaveText('X');
  expect(await gameId(page)).toBe(id);
  expect(app.rows()).toEqual([{ id, board: 'X........' }]);
  await recordDatabase(info, 'sqlite-after-restart', app);
  await cell(page, 4).click();
  await expect(cell(page, 4, 'O')).toHaveText('O');
  expect(app.rows()).toEqual([{ id, board: 'X...O....' }]);
  await recordDatabase(info, 'sqlite-after-resumed-move', app);
});

test('AC-1 TC-UI-002 highlights only the winning squares and disables the whole board', async ({ page, app }) => {
  await openGame(page);
  await play(page, [0, 3, 1, 4, 2]);
  await expect(status(page)).toHaveText('X wins!');
  for (const index of [0, 1, 2]) await expect(cell(page, index, 'X')).toHaveClass(/\bwinning\b/);
  await expect(board(page).locator('.winning')).toHaveCount(3);
  await expect(board(page).getByRole('button')).toHaveCount(9);
  for (const button of await board(page).getByRole('button').all()) await expect(button).toBeDisabled();
  expect(app.rows()).toEqual([{ id: await gameId(page), board: 'XXXOO....' }]);
});

test('AC-1 AC-3 TC-UI-003 shows a draw, orders completed rounds, and preserves SQLite series after restart', async ({ page, request, app }, info) => {
  await openGame(page);
  const root = await gameId(page);
  await page.getByRole('link', { name: 'History' }).click();
  await expect(history(page).getByRole('status')).toHaveText('No completed games yet. Finish a game to see its result here.');
  await expect(page.getByRole('link', { name: 'History' })).toHaveAttribute('aria-current', 'page');
  await expect(history(page)).toBeFocused();
  await page.getByRole('link', { name: 'Play' }).click();
  await expect(status(page)).toHaveText('X’s turn');

  await play(page, [0, 3, 1, 4, 2]);
  await expect(status(page)).toHaveText('X wins!');
  await newRound(page);
  const second = await gameId(page);
  await play(page, [0, 3, 1, 4, 8, 5]);
  await expect(status(page)).toHaveText('O wins!');
  await newRound(page);
  const third = await gameId(page);
  await play(page, [0, 1, 2, 4, 3, 5, 7, 6, 8]);
  await expect(status(page)).toHaveText('It’s a draw!');
  await expect(board(page).locator('.winning')).toHaveCount(0);
  await expect(board(page).getByRole('button')).toHaveCount(9);
  for (const button of await board(page).getByRole('button').all()) await expect(button).toBeDisabled();
  await info.attach('draw-board', { body: await page.screenshot(), contentType: 'image/png' });

  await newRound(page);
  const fourth = await gameId(page);
  await play(page, [8]);
  await app.restart();
  await page.getByRole('link', { name: 'History' }).click();
  await expect(history(page).getByRole('status')).toHaveText('Completed games, newest first.');
  await expect(history(page).getByRole('listitem')).toHaveText(['Draw', 'O won', 'X won']);
  await page.reload();
  await expect(history(page).getByRole('listitem')).toHaveText(['Draw', 'O won', 'X won']);
  const rootHistory = await request.get('/api/game/history', { headers: { 'X-Game-ID': root } });
  expect(rootHistory.status()).toBe(200);
  expect(await rootHistory.json()).toEqual(['draw', 'O', 'X']);
  expect(app.rows()).toEqual([
    { id: root, board: 'XXXOO....' }, { id: second, board: 'XX.OOO..X' },
    { id: third, board: 'XOXXOOOXX' }, { id: fourth, board: '........X' },
  ]);
  expect(app.links()).toEqual([second, third, fourth].map((id) => ({ game_id: id, root_id: root })));
  await recordDatabase(info, 'sqlite-round-history', app);
});

test('AC-2 AC-3 TC-UI-004 replaces an obsolete saved ID and keeps separate browser sessions independent', async ({ page, browser, app }) => {
  const obsolete = 'obsolete-saved-game';
  await page.addInitScript(([key, value]) => localStorage.setItem(key, value), [storageKey, obsolete]);
  const missing = page.waitForResponse((res) => new URL(res.url()).pathname === '/api/game' && res.request().method() === 'GET');
  await openGame(page);
  expect((await missing).status()).toBe(404);
  const first = await gameId(page);
  expect(first).not.toBe(obsolete);
  await play(page, [0, 3, 1, 4, 2]);

  const context = await browser.newContext({ baseURL: app.url });
  try {
    const unrelated = await context.newPage();
    await openGame(unrelated);
    const second = await gameId(unrelated);
    expect(second).not.toBe(first);
    await unrelated.getByRole('link', { name: 'History' }).click();
    await expect(history(unrelated).getByRole('status')).toHaveText('No completed games yet. Finish a game to see its result here.');
    expect(app.rows()).toEqual([{ id: first, board: 'XXXOO....' }, { id: second, board: '.........' }]);
    expect(app.links()).toEqual([]);
  } finally {
    await context.close();
  }
});

test('AC-4 TC-UI-005 reloads the game after an initial network failure', async ({ page, app }) => {
  await page.route('**/api/game', (route) => route.abort(), { times: 1 });
  await page.goto('/');
  await expect(page.getByRole('alert')).toHaveText('Couldn’t load the game. Try reloading it.');
  await expect(cell(page, 0)).toBeDisabled();
  expect(app.rows()).toEqual([]);
  await page.getByRole('button', { name: 'Reload game' }).click();
  await expect(status(page)).toHaveText('X’s turn');
  await expect(page.getByRole('alert')).toBeHidden();
  await expect(cell(page, 0)).toBeEnabled();
  expect(app.rows()).toEqual([{ id: await gameId(page), board: '.........' }]);
});

test('AC-4 TC-UI-006 recovers a failed save without showing or writing an unsaved move', async ({ page, app }) => {
  await openGame(page);
  await play(page, [0]);
  const id = await gameId(page);
  await page.route('**/api/game/move', (route) => route.abort(), { times: 1 });
  await cell(page, 4).click();
  await expect(page.getByRole('alert')).toHaveText('Couldn’t save this move. Reload the game and try again.');
  await expect(cell(page, 4)).toBeDisabled();
  expect(app.rows()).toEqual([{ id, board: 'X........' }]);
  await page.getByRole('button', { name: 'Reload game' }).click();
  await expect(page.getByRole('alert')).toBeHidden();
  await expect(status(page)).toHaveText('O’s turn');
  await cell(page, 4).click();
  await expect(cell(page, 4, 'O')).toHaveText('O');
  expect(app.rows()).toEqual([{ id, board: 'X...O....' }]);
});

test('AC-4 TC-UI-007 retries failed history and renders the real saved result', async ({ page }) => {
  await openGame(page);
  await play(page, [0, 3, 1, 4, 2]);
  await page.route('**/api/game/history', (route) => route.abort(), { times: 1 });
  await page.getByRole('link', { name: 'History' }).click();
  await expect(history(page).getByRole('status')).toHaveText('Couldn’t load game history. Try again.');
  await expect(history(page).getByRole('list')).toBeHidden();
  await history(page).getByRole('button', { name: 'Reload history' }).click();
  await expect(history(page).getByRole('listitem')).toHaveText(['X won']);
  await expect(history(page).getByRole('button', { name: 'Reload history' })).toBeHidden();
});

for (const [caseId, operation] of [['008', 'getItem'], ['010', 'setItem']]) {
  test(`AC-4 TC-UI-${caseId} warns when storage ${operation} is blocked but still saves moves`, async ({ page, app }) => {
    await page.addInitScript((method) => {
      Storage.prototype[method] = () => { throw new DOMException('Blocked by test', 'SecurityError'); };
    }, operation);
    await openGame(page);
    await expect(page.getByText('This browser can’t remember your game after a refresh.')).toBeVisible();
    await play(page, [8]);
    expect(app.rows()).toEqual([{ id: expect.any(String), board: '........X' }]);
  });
}

test('AC-4 TC-UI-011 failed New game keeps the saved round, and the action can be retried', async ({ page, app }) => {
  await openGame(page);
  await play(page, [4]);
  const first = await gameId(page);
  await page.route('**/api/game', (route) => route.abort(), { times: 1 });
  await page.getByRole('button', { name: 'New game' }).click();
  await expect(page.getByRole('alert')).toHaveText('Couldn’t start a new game. Try again.');
  expect(await gameId(page)).toBe(first);
  expect(app.rows()).toEqual([{ id: first, board: '....X....' }]);
  expect(app.links()).toEqual([]);
  await newRound(page);
  await expect(page.getByRole('alert')).toBeHidden();
  const second = await gameId(page);
  expect(second).not.toBe(first);
  expect(app.rows()).toEqual([{ id: first, board: '....X....' }, { id: second, board: '.........' }]);
  expect(app.links()).toEqual([{ game_id: second, root_id: first }]);
});

test.describe('narrow touch viewport', () => {
  test.use({ viewport: { width: 320, height: 640 }, isMobile: true, hasTouch: true });

  test('AC-4 TC-UI-009 keeps the board in the viewport and accepts a tap', async ({ page, app }) => {
    await openGame(page);
    const bounds = await board(page).boundingBox();
    expect(bounds.x).toBeGreaterThanOrEqual(0);
    expect(bounds.x + bounds.width).toBeLessThanOrEqual(320);
    expect(bounds.y + bounds.height).toBeLessThanOrEqual(640);
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(320);
    await cell(page, 8).tap();
    await expect(cell(page, 8, 'X')).toBeVisible();
    await expect(status(page)).toHaveText('O’s turn');
    expect(app.rows()).toEqual([{ id: await gameId(page), board: '........X' }]);
  });
});
