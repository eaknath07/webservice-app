import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { mkdir, mkdtemp, rm } from 'node:fs/promises';
import { createServer } from 'node:net';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { fileURLToPath } from 'node:url';
import { test as base, expect } from 'playwright/test';

const root = fileURLToPath(new URL('../../', import.meta.url));

async function availablePort() {
  const listener = createServer().listen(0, '127.0.0.1');
  await once(listener, 'listening');
  const { port } = listener.address();
  await new Promise((resolve, reject) => listener.close((err) => err ? reject(err) : resolve()));
  return port;
}

export const test = base.extend({
  app: async ({}, use, info) => {
    const scratch = '/tmp/qe';
    await mkdir(scratch, { recursive: true });
    const dir = await mkdtemp(join(scratch, 'tic-tac-toe-db-'));
    const path = join(dir, 'games.sqlite');
    let child;
    let closed;
    let log = '';

    async function stop() {
      if (!child) return;
      child.kill();
      await closed;
      child = undefined;
    }

    function query(sql, ...params) {
      const db = new DatabaseSync(path, { readOnly: true });
      try {
        return db.prepare(sql).all(...params).map((row) => ({ ...row }));
      } finally {
        db.close();
      }
    }

    try {
      const port = await availablePort();
      async function start() {
        child = spawn(process.execPath, ['--no-warnings', 'build/app.js'], {
          cwd: root,
          env: { ...process.env, PORT: String(port), TICTACTOE_DB: path },
          stdio: ['ignore', 'pipe', 'pipe'],
        });
        // Register before startup so stop() also works when the child exits early.
        closed = new Promise((resolve) => child.once('close', resolve));
        await new Promise((resolve, reject) => {
          let startup = '';
          const timer = setTimeout(() => reject(new Error(`App startup timed out:\n${log}`)), 8_000);
          child.once('error', (error) => { clearTimeout(timer); reject(error); });
          child.once('close', (code) => {
            clearTimeout(timer);
            reject(new Error(`App exited during startup (${code}):\n${log}`));
          });
          child.stderr.on('data', (data) => { log += data; });
          child.stdout.on('data', (data) => {
            log += data;
            startup += data;
            if (startup.includes(`Server running on port ${port}\n`)) {
              clearTimeout(timer);
              resolve();
            }
          });
        });
      }

      await start();
      await use({
        url: `http://127.0.0.1:${port}`,
        restart: async () => { await stop(); await start(); },
        rows: () => query('SELECT id, board FROM games ORDER BY rowid'),
        links: () => query('SELECT game_id, root_id FROM game_series ORDER BY rowid'),
        log: () => log,
      });
    } finally {
      try {
        await stop();
        await info.attach('server-log', { body: log, contentType: 'text/plain' });
      } finally {
        await rm(dir, { recursive: true, force: true });
      }
    }
  },
  baseURL: async ({ app }, use) => { await use(app.url); },
});

export { expect };
