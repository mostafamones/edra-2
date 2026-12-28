import { defineConfig } from "@playwright/test";
import base from "./playwright.config";
export default defineConfig({
  ...base,
  testMatch: ["student-portal.spec.ts"],
  outputDir: "test-results/student",
  reporter: [
    ["line"],
    ["html", { outputFolder: "playwright-report/student", open: "never" }],
  ],
});
