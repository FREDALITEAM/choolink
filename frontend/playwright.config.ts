import { defineConfig, devices } from "@playwright/test";

/**
 * End-to-end smoke tests (phase 10). They run against a running app and a local backend:
 *   npm run build && npm start            (or npm run dev)
 *   npm run e2e
 * Settings come from the environment (see e2e/env.ts and README.md "End-to-end tests").
 */
export default defineConfig({
  testDir: "e2e",
  timeout: 120_000,
  expect: { timeout: 20_000 },
  fullyParallel: false,
  workers: 1,
  retries: 0,
  reporter: [["list"]],
  use: {
    baseURL: process.env.E2E_BASE_URL ?? "http://localhost:3001",
    // The installed Google Chrome; set E2E_CHROME_CHANNEL=chromium after `npx playwright install chromium` instead.
    channel: process.env.E2E_CHROME_CHANNEL ?? "chrome",
    trace: "retain-on-failure",
    screenshot: "only-on-failure",
  },
  projects: [
    {
      name: "phone",
      use: { ...devices["Pixel 7"], channel: process.env.E2E_CHROME_CHANNEL ?? "chrome" },
    },
  ],
});
