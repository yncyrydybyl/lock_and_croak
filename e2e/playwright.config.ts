import { defineConfig, devices } from "@playwright/test";

/*
 * Standalone Playwright suite (not part of the npm workspace, never collected by vitest).
 * It starts the widget's Vite dev server itself (dev build: window.lockcroak and the dev-only
 * ?dev=evil-* flag exist there) and stops it at the end. Screenshots go to e2e/results/.
 *
 *   cd e2e && npm install && npx playwright test             # local, practice, sizes
 *   LC_ELEMENT=1 ... npx playwright test element.spec.ts      # real Element (see the spec)
 */
const PORT = Number(process.env.LC_PORT ?? 5186);

export default defineConfig({
  testDir: "./tests",
  outputDir: "./test-results",
  timeout: 120_000,
  expect: { timeout: 20_000 },
  fullyParallel: true,
  workers: process.env.CI ? 2 : 3,
  reporter: [["list"]],
  use: {
    baseURL: `http://localhost:${PORT}/`,
    ...devices["Desktop Chrome"],
    viewport: { width: 420, height: 820 },
    trace: "retain-on-failure",
    // several tabs of one context play together: keep timers in background tabs at full speed, and
    // draw with the real GPU (software WebGL makes three Pixi tabs crawl). LC_SWGL=1 forces SwiftShader.
    launchOptions: { args: ["--disable-background-timer-throttling", ...(process.env.LC_SWGL ? [] : ["--enable-gpu", "--use-angle=vulkan"])] },
  },
  webServer: {
    command: `npx vite --port ${PORT} --strictPort`,
    cwd: "../apps/widget",
    url: `http://localhost:${PORT}/`,
    reuseExistingServer: false,
    timeout: 60_000,
  },
});
