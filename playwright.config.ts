import { defineConfig, devices } from "@playwright/test";

const port = 4180;
export default defineConfig({
  testDir: "tests/e2e",
  fullyParallel: true,
  timeout: 20_000,
  expect: { timeout: 5_000 },
  use: { baseURL: `http://localhost:${port}/`, locale: "de-DE", timezoneId: "Europe/Berlin" },
  projects: [
    { name: "android", use: devices["Pixel 7"] },
    // In WebKit, requests of a page with a service worker bypass Playwright's mock and reach the real Wikidata.
    { name: "iphone", use: { ...devices["iPhone 15"], serviceWorkers: "block" } },
  ],
  // The real build, because offline use and the content security policy only exist there.
  webServer: {
    command: `npm run build && npx vite preview --port ${port} --strictPort`,
    port,
    reuseExistingServer: false,
  },
});
