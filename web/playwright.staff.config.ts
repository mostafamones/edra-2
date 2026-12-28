import { defineConfig } from "@playwright/test";
import base from "./playwright.config";
export default defineConfig({
  ...base,
  testMatch: ["golden/**/*.spec.ts"],
  outputDir: "test-results/staff",
  reporter: [
    ["line"],
    ["html", { outputFolder: "playwright-report/staff", open: "never" }],
  ],
});
