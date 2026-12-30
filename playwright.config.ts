import { defineConfig } from '@playwright/test';

const live = process.env.FRANK_LIVE === '1';
const livePort = Number(process.env.FRANK_PREVIEW_PORT ?? 4201);
const url = live ? `http://127.0.0.1:${livePort}` : 'http://127.0.0.1:4200';

export default defineConfig({
  testDir: './test/browser',
  testMatch: live
    ? ['**/live.spec.ts', '**/parity.spec.ts', '**/accessibility.spec.ts']
    : [
        '**/shell.spec.ts',
        '**/messages.spec.ts',
        '**/configurations.spec.ts',
        '**/logging.spec.ts',
        '**/scheduling.spec.ts',
        '**/testing.spec.ts',
        '**/advanced.spec.ts',
        '**/overview.spec.ts',
      ],
  use: {
    baseURL: url,
    browserName: 'chromium',
    channel: process.env.CHROME_CHANNEL || 'chrome',
  },
  webServer: {
    command: live ? 'npm start' : 'npm run dev',
    url: url + '/iaf/gui/',
    reuseExistingServer: false,
  },
});
