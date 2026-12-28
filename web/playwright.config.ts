import { defineConfig, devices } from "@playwright/test";

const port = process.env.EDRA_E2E_PORT ?? "3100";
const supabasePort = process.env.EDRA_E2E_SUPABASE_PORT ?? "54321";

export default defineConfig({
  testDir: "./e2e",
  testMatch: ["smoke.spec.ts", "student-portal.spec.ts", "golden/**/*.spec.ts"],
  timeout: 30_000,
  // Build gets 120 seconds in addition to the original startup and suite budgets.
  globalTimeout: 420_000,
  workers: 1,
  retries: 0,
  forbidOnly: !!process.env.CI,
  reporter: [["line"], ["html", { open: "never" }]],
  use: {
    baseURL: `http://app.edra.localhost:${port}`,
    storageState: { cookies: [], origins: [] },
    serviceWorkers: "block",
    screenshot: "only-on-failure",
    trace: "retain-on-failure",
  },
  projects: [{
    name: "chromium",
    use: {
      ...devices["Desktop Chrome"],
      launchOptions: {
        args: ["--host-resolver-rules=MAP edra.localhost 127.0.0.1, MAP *.edra.localhost 127.0.0.1"],
      },
    },
  }],
  webServer: {
    command: "node e2e/server.mjs",
    // The runner probes loopback with the canonical staff Host and warms login.
    wait: { stdout: new RegExp(`E2E login ready on port ${port}`) },
    timeout: 240_000,
    reuseExistingServer: false,
    env: {
      // Keeps the HTTP edra.localhost origins valid, as in the original development-runtime suite.
      NODE_ENV: "development",
      EDRA_E2E_PORT: port,
      VITE_EDRA_MARKETING_ORIGIN: `http://edra.localhost:${port}`,
      VITE_EDRA_APP_ORIGIN: `http://app.edra.localhost:${port}`,
      VITE_EDRA_LEARN_ORIGIN: `http://learn.edra.localhost:${port}`,
      EDRA_MARKETING_ORIGIN: `http://edra.localhost:${port}`,
      EDRA_APP_ORIGIN: `http://app.edra.localhost:${port}`,
      EDRA_LEARN_ORIGIN: `http://learn.edra.localhost:${port}`,
      VITE_EDRA_COOKIE_DOMAIN: "edra.localhost",
      EDRA_DEV_TUNNEL_HOST: "",
      EDRA_E2E_SUPABASE_PORT: supabasePort,
      VITE_SUPABASE_URL: `http://127.0.0.1:${supabasePort}`,
      VITE_SUPABASE_PUBLISHABLE_KEY: "playwright-placeholder-key",
    },
  },
});
