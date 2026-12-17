import { defineConfig } from 'playwright/test';

export default defineConfig({
  testDir: '.',
  testMatch: '*.spec.mjs',
  outputDir: process.env.QE_OUTPUT_DIR ?? '/tmp/qe/tic-tac-toe/results',
  forbidOnly: true,
  retries: 0,
  workers: 2,
  use: { browserName: 'chromium', headless: true },
});
