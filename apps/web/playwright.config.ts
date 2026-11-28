import { defineConfig, devices } from '@playwright/test';
import type { TestOptions } from './tests/e2e/helpers/test-fixture';

const webRoot = __dirname;
const realAuthState = process.env['TOBU_REAL_AUTH_STATE'];
const webPort = Number(process.env['WEB_PORT'] || 4200);
const baseURL = `http://localhost:${webPort}`;
const requestedWorkers = process.env['TOBU_PLAYWRIGHT_WORKERS'];
const workers =
  requestedWorkers === undefined ? undefined : Number(requestedWorkers);
if (workers !== undefined && (!Number.isSafeInteger(workers) || workers < 1)) {
  throw new Error('TOBU_PLAYWRIGHT_WORKERS must be a positive integer');
}

export default defineConfig<TestOptions>({
  testDir: './tests/e2e',
  fullyParallel: true,
  workers,
  outputDir: process.env['TOBU_E2E_OUTPUT_DIR'] ?? 'test-results/mock',
  // Allow slower hosts to render while parallel browsers record video.
  // These are upper bounds, not sleeps; successful steps continue immediately.
  timeout: 60000,
  expect: { timeout: 15000 },
  retries: 0,
  reporter: 'list',
  use: {
    baseURL,
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
    video:
      process.env['PLAYWRIGHT_VIDEO'] === 'off' ? 'off' : 'retain-on-failure',
    ...(process.env['PLAYWRIGHT_CHANNEL']
      ? { channel: process.env['PLAYWRIGHT_CHANNEL'] }
      : {}),
  },
  projects: [
    {
      name: 'chromium',
      testIgnore: ['**/*.real.spec.ts', '**/*.setup.ts'],
      use: { ...devices['Desktop Chrome'] },
    },
    {
      name: 'real-api-setup',
      testMatch: '**/auth.setup.ts',
    },
    {
      name: 'chromium-real-api',
      testMatch: '**/*.real.spec.ts',
      dependencies: ['real-api-setup'],
      use: {
        ...devices['Desktop Chrome'],
        useMocks: false,
        // Restores the httpOnly refresh-token cookie written by global-setup.
        // The app's APP_INITIALIZER calls POST /api/auth/refresh with
        // withCredentials:true — the restored cookie makes the real backend
        // issue a real access token, so no auth mock is needed.
        storageState: realAuthState,
      },
    },
  ],
  webServer: {
    command: `"${process.execPath}" "${require.resolve('@angular/cli/bin/ng.js')}" serve --port ${webPort} --host 127.0.0.1`,
    cwd: webRoot,
    url: baseURL,
    reuseExistingServer: false,
    timeout: 180000,
  },
});
