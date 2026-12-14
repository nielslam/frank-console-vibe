import { defineConfig } from '@playwright/test';

const live = process.env.FRANK_LIVE === '1';
// FRANK_CLUSTER=1: alleen de clusterspec, tegen de losse console uit compose.cluster.yml (18090).
const cluster = live && process.env.FRANK_CLUSTER === '1';
const livePort = Number(process.env.FRANK_PREVIEW_PORT ?? 4201);
const url = live ? `http://127.0.0.1:${livePort}` : 'http://127.0.0.1:4200';

export default defineConfig({
  testDir: './test/browser',
  testMatch: cluster
    ? ['**/cluster-live.spec.ts']
    : live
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
          '**/cluster.spec.ts',
          '**/settings.spec.ts',
          '**/investigate.spec.ts',
          '**/watchlist.spec.ts',
          '**/impact.spec.ts',
        ],
  use: {
    baseURL: url,
    // Bestaande specs testen de volledige console: weergave Advanced. Simple-specs zetten dit terug
    // met test.use({ storageState: { cookies: [], origins: [] } }).
    storageState: {
      cookies: [],
      origins: [
        {
          origin: new URL(url).origin,
          localStorage: [
            {
              name: 'frank-console:settings',
              value: JSON.stringify({ version: 1, values: { 'appearance.view': 'advanced' } }),
            },
          ],
        },
      ],
    },
    browserName: 'chromium',
    channel: process.env.CHROME_CHANNEL || 'chrome',
  },
  webServer: {
    command: live ? 'npm start' : 'npm run dev',
    env: cluster ? { FRANK_BACKEND_PORT: process.env.FRANK_BACKEND_PORT ?? '18090' } : {},
    url: url + '/iaf/gui/',
    reuseExistingServer: false,
  },
});
