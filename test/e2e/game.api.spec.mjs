import { stripVTControlCharacters } from 'node:util';
import { expect, test } from './fixture.mjs';

const scope = '/api/game';
const headersFor = (id) => id === undefined ? {} : { 'X-Game-ID': id };

async function json(response, status) {
  expect(response.status()).toBe(status);
  expect(response.headers()['content-type']).toContain('application/json');
  expect(response.headers()['cache-control']).toBe('no-store');
  return response.json();
}

async function create(request, id) {
  const game = await json(await request.post(scope, { headers: headersFor(id) }), 201);
  expect(game).toEqual({
    id: expect.stringMatching(/^[\da-f]{8}(?:-[\da-f]{4}){3}-[\da-f]{12}$/i),
    board: Array(9).fill(null), turn: 0, next: 'X', winner: null, line: null, draw: false,
  });
  return game;
}

const move = (request, id, data) => request.post(`${scope}/move`, { headers: headersFor(id), data });

test('AC-5 TC-API-001 creates, moves on both cell boundaries, and reads the same stored game', async ({ request, app }) => {
  const { id } = await create(request);
  expect(app.rows()).toEqual([{ id, board: '.........' }]);
  const first = await json(await move(request, id, { cell: 0, turn: 0 }), 200);
  expect(first).toMatchObject({ turn: 1, next: 'O', winner: null, line: null, draw: false });
  expect(app.rows()).toEqual([{ id, board: 'X........' }]);
  const second = await json(await move(request, id, { cell: 8, turn: 1 }), 200);
  expect(second).toEqual({
    id, board: ['X', null, null, null, null, null, null, null, 'O'],
    turn: 2, next: 'X', winner: null, line: null, draw: false,
  });
  expect(await json(await request.get(scope, { headers: headersFor(id) }), 200)).toEqual(second);
  expect(app.rows()).toEqual([{ id, board: 'X.......O' }]);
});

test('AC-5 TC-API-002 missing and unknown game IDs never mutate a saved game', async ({ request, app }) => {
  const { id } = await create(request);
  for (const unknown of [undefined, 'unknown-round']) {
    const headers = headersFor(unknown);
    expect(await json(await request.get(scope, { headers }), 404)).toEqual({ error: 'Saved game not found.' });
    expect(await json(await move(request, unknown, { cell: 0, turn: 0 }), 404)).toEqual({ error: 'Saved game not found.' });
    expect(await json(await request.get(`${scope}/history`, { headers }), 200)).toEqual([]);
  }
  expect(app.rows()).toEqual([{ id, board: '.........' }]);
  expect(app.links()).toEqual([]);
});

const invalidMoves = [
  ['missing cell', { turn: 0 }], ['missing turn', { cell: 0 }], ['empty object', {}],
  ['cell below zero', { cell: -1, turn: 0 }], ['cell above eight', { cell: 9, turn: 0 }],
  ['turn below zero', { cell: 0, turn: -1 }], ['turn above eight', { cell: 0, turn: 9 }],
  ['fractional cell', { cell: 0.5, turn: 0 }], ['fractional turn', { cell: 0, turn: 0.5 }],
  ['string cell', { cell: '0', turn: 0 }], ['string turn', { cell: 0, turn: '0' }],
  ['null cell', { cell: null, turn: 0 }], ['boolean turn', { cell: 0, turn: false }],
];

for (const [index, [label, data]] of invalidMoves.entries()) {
  const caseId = String(3 + index).padStart(3, '0');
  test(`AC-5 TC-API-${caseId} rejects ${label} without writing the board`, async ({ request, app }) => {
    const { id } = await create(request);
    expect(await json(await move(request, id, data), 400)).toEqual({ error: 'Invalid move.' });
    expect(app.rows()).toEqual([{ id, board: '.........' }]);
  });
}

test('AC-5 TC-API-016 rejects stale, future and occupied moves without changing the saved turn', async ({ request, app }) => {
  const { id } = await create(request);
  const first = await json(await move(request, id, { cell: 4, turn: 0 }), 200);
  for (const data of [{ cell: 0, turn: 0 }, { cell: 0, turn: 2 }, { cell: 4, turn: 1 }]) {
    expect(await json(await move(request, id, data), 409)).toEqual({ error: 'That move is no longer available.' });
    expect(app.rows()).toEqual([{ id, board: '....X....' }]);
  }
  expect(await json(await request.get(scope, { headers: headersFor(id) }), 200)).toEqual(first);
});

test('AC-5 TC-API-017 accepts exactly one of two simultaneous moves for the same turn', async ({ request, app }) => {
  const { id } = await create(request);
  const responses = await Promise.all([0, 8].map((cell) => move(request, id, { cell, turn: 0 })));
  expect(responses.map((response) => response.status()).sort()).toEqual([200, 409]);
  const winner = responses.findIndex((response) => response.status() === 200);
  const saved = await json(responses[winner], 200);
  const board = Array(9).fill(null);
  board[winner === 0 ? 0 : 8] = 'X';
  expect(saved).toEqual({ id, board, turn: 1, next: 'O', winner: null, line: null, draw: false });
  expect(app.rows()).toEqual([{ id, board: winner === 0 ? 'X........' : '........X' }]);
  expect(await json(responses[1 - winner], 409)).toEqual({ error: 'That move is no longer available.' });
});

const winningRounds = [
  ['top row', [0, 3, 1, 4, 2], 'X', [0, 1, 2]],
  ['middle row', [0, 3, 1, 4, 8, 5], 'O', [3, 4, 5]],
  ['bottom row', [6, 0, 7, 1, 8], 'X', [6, 7, 8]],
  ['left column', [1, 0, 2, 3, 8, 6], 'O', [0, 3, 6]],
  ['middle column', [1, 0, 4, 2, 7], 'X', [1, 4, 7]],
  ['right column', [0, 2, 1, 5, 7, 8], 'O', [2, 5, 8]],
  ['descending diagonal', [0, 1, 4, 2, 8], 'X', [0, 4, 8]],
  ['ascending diagonal', [0, 2, 1, 4, 8, 6], 'O', [2, 4, 6]],
  ['last cell win', [0, 1, 4, 2, 5, 3, 7, 6, 8], 'X', [0, 4, 8]],
];

for (const [index, [label, cells, winner, line]] of winningRounds.entries()) {
  test(`AC-1 AC-5 TC-API-${18 + index} detects ${winner} winning by ${label} and preserves the terminal board`, async ({ request, app }) => {
    const { id } = await create(request);
    const board = Array(9).fill(null);
    for (const [turn, cell] of cells.entries()) {
      board[cell] = turn % 2 === 0 ? 'X' : 'O';
      const terminal = turn === cells.length - 1;
      expect(await json(await move(request, id, { cell, turn }), 200)).toEqual({
        id, board, turn: turn + 1, next: turn % 2 === 0 ? 'O' : 'X',
        winner: terminal ? winner : null, line: terminal ? line : null, draw: false,
      });
    }
    if (board.includes(null)) {
      expect(await json(await move(request, id, { cell: board.indexOf(null), turn: cells.length }), 409))
        .toEqual({ error: 'That move is no longer available.' });
    }
    expect(app.rows()).toEqual([{ id, board: board.map((mark) => mark ?? '.').join('') }]);
    expect(await json(await request.get(`${scope}/history`, { headers: headersFor(id) }), 200)).toEqual([winner]);
  });
}

test('AC-6 TC-API-027 serves both home URLs, frontend assets, health and application logging', async ({ request, app }) => {
  const home = await request.get('/');
  const alias = await request.get('/index.html');
  for (const response of [home, alias]) {
    expect(response.status()).toBe(200);
    expect(response.headers()['content-type']).toContain('text/html');
    expect(response.headers()['cache-control']).toBe('no-cache');
    expect(await response.text()).toContain('<h1>Tic Tac Toe</h1>');
  }
  expect(await home.text()).toBe(await alias.text());
  for (const [path, type] of [['/style.css', 'text/css'], ['/game.js', /java.cript/i]]) {
    const response = await request.get(path);
    expect(response.status()).toBe(200);
    expect(response.headers()['content-type']).toMatch(type);
    expect(response.headers()['cache-control']).toBe('no-cache');
    expect((await response.body()).length).toBeGreaterThan(0);
  }
  const health = await request.get('/user-vault/health');
  expect(health.status()).toBe(200);
  expect(await health.json()).toEqual({ success: true, env: 'preview' });
  const log = await request.get('/log');
  expect(log.status()).toBe(200);
  expect(await log.text()).toBe('Generated random log');
  const plainLog = () => stripVTControlCharacters(app.log());
  await expect.poll(plainLog).toMatch(/Random value: \d{1,3}\n/);
  await expect.poll(plainLog).toContain('Response sent for /log');
});

test('AC-5 TC-API-028 rejects a move with no body without writing the board', async ({ request, app }) => {
  const { id } = await create(request);
  expect(await json(await move(request, id), 400)).toEqual({ error: 'Invalid move.' });
  expect(app.rows()).toEqual([{ id, board: '.........' }]);
});
