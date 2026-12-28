import { defineConfig } from "@playwright/test";
import base from "./playwright.config";
export default defineConfig({
  ...base,
  testMatch: ["api-boundaries.spec.ts"],
  outputDir: "test-results/api",
  reporter: [
    ["line"],
    ["html", { outputFolder: "playwright-report/api", open: "never" }],
  ],
});
