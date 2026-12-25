import { defineConfig, devices } from '@playwright/test'

/**
 * Browser smoke tests: load real pages in Chromium and check that the WebGL renderer actually draws a graph.
 * Vitest (happy-dom) covers logic but has no WebGL, so nothing else verifies rendering.
 *
 * - umd:    e2e/umd.html loads the built dist/index.umd.js (`npm run build` first) via a plain <script> tag;
 *           e2e/renderer/* drive the same bundle through e2e/fixtures/harness.html
 * - native: examples/native served by its own vite config
 * - react:  examples/react served by its own vite config
 */
const UMD_PORT = 5181
const NATIVE_PORT = 5182
const REACT_PORT = 5183

export default defineConfig({
  testDir: 'e2e',
  testMatch: '**/*.e2e.ts',
  fullyParallel: true,
  // every test drives a software-rendered WebGL canvas; more than a couple of concurrent pages starve each other's
  // render loop and turn 4s tests into 25s timeouts (measured: 5 workers locally)
  workers: 2,
  // a pixel poll takes a full screenshot per attempt; under load one screenshot alone can take seconds, so give polls
  // room for several attempts (measured: a 10s poll managed a single screenshot during a loaded 5x repeat run)
  expect: { timeout: 15_000 },
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 1 : 0,
  reporter: process.env.CI ? [['github'], ['list']] : 'list',
  use: {
    ...devices['Desktop Chrome'],
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure'
  },
  webServer: [
    {
      // plain static server over the repo root: the fixture loads /dist/index.umd.js byte-for-byte as built, with no
      // dev-server transforms, the way a consumer loads it from unpkg
      command: `python3 -m http.server ${UMD_PORT} --bind 127.0.0.1`,
      url: `http://127.0.0.1:${UMD_PORT}/e2e/umd.html`,
      reuseExistingServer: !process.env.CI,
      // http.server logs every request to stderr; keep the test output readable
      stderr: 'ignore'
    },
    {
      command: `npm run dev --workspace=examples/native -- --port ${NATIVE_PORT} --strictPort`,
      url: `http://localhost:${NATIVE_PORT}/`,
      reuseExistingServer: !process.env.CI
    },
    {
      command: `npm run dev --workspace=examples/react -- --port ${REACT_PORT} --strictPort`,
      url: `http://localhost:${REACT_PORT}/`,
      reuseExistingServer: !process.env.CI
    }
  ],
  projects: [
    { name: 'umd', testMatch: ['umd.e2e.ts', 'renderer/**/*.e2e.ts'], use: { baseURL: `http://127.0.0.1:${UMD_PORT}` } },
    { name: 'native', testMatch: 'native.e2e.ts', use: { baseURL: `http://localhost:${NATIVE_PORT}` } },
    { name: 'react', testMatch: 'react.e2e.ts', use: { baseURL: `http://localhost:${REACT_PORT}` } }
  ]
})
