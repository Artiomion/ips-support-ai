import { defineConfig } from "@playwright/test";
import { apiOrigin, apiPort, panelOrigin, panelPort, widgetOrigin, widgetPort } from "./tests/e2e/origins";

export default defineConfig({
  testDir: "./tests/e2e",
  testMatch: ["tenants.spec.ts", "core.spec.ts", "extensions.spec.ts"],
  fullyParallel: false,
  workers: 1,
  retries: 0,
  timeout: 30_000,
  reporter: "list",
  use: { baseURL: apiOrigin },
  projects: [
    { name: "api", grepInvert: /@browser/ },
    { name: "desktop", grep: /@browser/, use: { browserName: "chromium", channel: process.env.E2E_BROWSER_CHANNEL, viewport: { width: 1280, height: 800 } } },
    { name: "mobile", grep: /@browser/, use: { browserName: "chromium", channel: process.env.E2E_BROWSER_CHANNEL, viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true } },
  ],
  webServer: [{
    command: `uv run --frozen uvicorn ips.main:app --host 127.0.0.1 --port ${apiPort}`,
    cwd: "./backend",
    url: `${apiOrigin}/health/ready`,
    reuseExistingServer: false,
    timeout: 30_000,
    env: { WEB_ORIGIN: panelOrigin, WIDGET_ORIGIN: widgetOrigin, AI_PROVIDER: "fake", AI_RUNNER_ENABLED: "true" },
  }, {
    command: `npm run dev --workspace @ips/web -- --host 127.0.0.1 --port ${panelPort} --strictPort`,
    url: panelOrigin,
    reuseExistingServer: false,
    timeout: 30_000,
    env: { VITE_API_BASE_URL: apiOrigin, VITE_WIDGET_ORIGIN: widgetOrigin },
  }, {
    command: `npm run dev --workspace @ips/widget -- --host 127.0.0.1 --port ${widgetPort} --strictPort`,
    url: widgetOrigin,
    reuseExistingServer: false,
    timeout: 30_000,
  }],
});
