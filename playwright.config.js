import crypto from 'node:crypto';
import { defineConfig, devices } from '@playwright/test';

// The test administrator exists only in the temporary database, with a new password each run.
Object.assign(process.env, {
  E2E_WEB_PORT: process.env.E2E_WEB_PORT ?? '5273',
  E2E_API_PORT: process.env.E2E_API_PORT ?? '4100',
  E2E_GIPHY_PORT: process.env.E2E_GIPHY_PORT ?? '4101',
  E2E_ADMIN_EMAIL: 'e2e@example.test',
  E2E_ADMIN_PASSWORD: process.env.E2E_ADMIN_PASSWORD ?? crypto.randomBytes(16).toString('hex'),
});

// Uses an installed browser on Windows (Edge). Elsewhere: npx playwright install chromium
const channel = process.env.E2E_CHANNEL ?? (process.platform === 'win32' ? 'msedge' : undefined);
const baseURL = `http://localhost:${process.env.E2E_WEB_PORT}`;

export default defineConfig({
  testDir: 'e2e',
  outputDir: 'e2e/.results',
  workers: 1, // one shared feed
  timeout: 30_000,
  forbidOnly: Boolean(process.env.CI),
  reporter: [['list']],
  use: {
    baseURL,
    channel,
    // A made-up camera with a moving test picture.
    launchOptions: { args: ['--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream'] },
    trace: 'retain-on-failure', screenshot: 'only-on-failure',
  },
  projects: [
    { name: 'desktop', use: { ...devices['Desktop Chrome'], channel, viewport: { width: 1280, height: 860 } } },
    { name: 'mobile', use: { ...devices['Pixel 7'], channel } },
  ],
  webServer: {
    // E2E_BUILT: the client is already built, so that two runs on different ports can share it.
    command: `${process.env.E2E_BUILT ? '' : 'npm run build && '}node e2e/stack.mjs`,
    url: `${baseURL}/api/health/ready`,
    timeout: 120_000,
    reuseExistingServer: false,
  },
});
