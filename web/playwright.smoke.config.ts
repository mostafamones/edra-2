import { defineConfig } from "@playwright/test";
import base from "./playwright.config";
export default defineConfig({
  ...base,
  testMatch: ["smoke.spec.ts"],
  outputDir: "test-results/smoke",
  reporter: [
    ["line"],
    ["html", { outputFolder: "playwright-report/smoke", open: "never" }],
  ],
});
