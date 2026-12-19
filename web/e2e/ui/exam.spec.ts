import { createRequire } from "node:module";
import { test, expect } from "@playwright/test";
import type { Page } from "@playwright/test";
import type { AxeResults } from "axe-core";
import { isolate } from "./isolate";
const require = createRequire(import.meta.url);
// WCAG rules only: the harness has no app header, so page-level best practices (h1, landmarks) don't apply to it.
async function accessibility(page: Page): Promise<AxeResults> {
  await page.addScriptTag({ path: require.resolve("axe-core/axe.min.js") });
  return page.evaluate(() => (window as unknown as { axe: { run: (context: Document, options: object) => Promise<AxeResults> } }).axe
    .run(document, { runOnly: { type: "tag", values: ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"] } }));
}

test.beforeEach(async ({ page }) => {
  await page.clock.setFixedTime(new Date("2026-10-28T12:00:00Z"));
  await isolate(page);
});

const fitsWidth = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth <= innerWidth);
const saves = (page: Page) => page.evaluate(() => (window as unknown as { examSaves?: unknown[] }).examSaves ?? []);
const heading = (page: Page, number: number) => page.getByRole("heading", { level: 2, name: `Question ${number}` });
const map = (page: Page) => page.getByRole("navigation", { name: "Questions" });
const saveStatus = (page: Page) => page.getByRole("main").getByRole("status").first();
async function openExam(page: Page, width: number, state = "ready", theme = "dark") {
  await page.setViewportSize({ width, height: 900 });
  await page.goto(`/?view=exam&state=${state}&theme=${theme}`);
}
/** On a phone the question map lives in a sheet opened from the header. */
async function questionMap(page: Page, width: number) {
  if (width < 768) await page.getByRole("button", { name: "Questions", exact: true }).click();
  await expect(map(page)).toBeVisible();
  return map(page);
}

for (const width of [360, 1440]) for (const theme of ["light", "dark"]) {
  test(`exam ${width} ${theme}: answering is responsive and accessible`, async ({ page }, info) => {
    await openExam(page, width, "ready", theme);
    await expect(heading(page, 1)).toBeVisible();
    await expect(page.getByText("1 of 4 answered")).toBeVisible();
    await expect(page.getByRole("radio", { name: "B 0.75" })).toHaveAttribute("aria-checked", "true");
    await expect(page.getByRole("timer", { name: "Time left" })).toBeVisible();
    // The map is beside the question on a desktop and behind Questions on a phone.
    await expect(map(page)).toBeVisible({ visible: width >= 768 });
    await expect(page.getByRole("button", { name: "Questions", exact: true })).toBeVisible({ visible: width < 768 });
    expect(await fitsWidth(page)).toBe(true);
    expect((await accessibility(page)).violations).toEqual([]);
    await page.screenshot({ path: info.outputPath(`exam-${width}-${theme}.png`), fullPage: true });
  });
}

for (const width of [360, 1440]) {
  test.describe(`exam ${width}`, () => {
    test("the map keeps authored numbers and focuses the question it opens", async ({ page }) => {
      await openExam(page, width);
      const questions = await questionMap(page, width);
      // Question 3 was excluded: nothing is renumbered.
      await expect(questions.getByRole("button")).toHaveText(["1", "2", "4", "5"]);
      await expect(questions.getByRole("button", { name: "Question 1, answered" })).toHaveAttribute("aria-current", "step");
      await questions.getByRole("button", { name: "Question 4, unanswered" }).click();
      await expect(heading(page, 4)).toBeFocused();
      await expect(map(page)).toBeVisible({ visible: width >= 768 });
      expect(await fitsWidth(page)).toBe(true);
    });

    test("choosing an answer saves it and marks the map", async ({ page }) => {
      await openExam(page, width);
      await page.getByRole("button", { name: /^Next/ }).click();
      await expect(heading(page, 2)).toBeVisible();
      await expect(page.getByText("Which fraction is equal to 50%? · أي كسر يساوي ٥٠٪؟")).toBeVisible();
      // Typing a choice letter picks it, as in the answer-sheet editor.
      await page.getByRole("radio", { name: "A 1/5" }).focus();
      await page.keyboard.press("b");
      await expect(page.getByRole("radio", { name: "B 1/2" })).toHaveAttribute("aria-checked", "true");
      await expect(page.getByRole("radio", { name: "B 1/2" })).toBeFocused();
      await expect(page.getByText("2 of 4 answered")).toBeVisible();
      await expect.poll(() => saves(page)).toEqual([[{ questionId: "q2", choiceId: "q2-1" }]]);
      await expect(saveStatus(page)).toHaveText("All answers saved");
      const questions = await questionMap(page, width);
      await expect(questions.getByRole("button", { name: "Question 2, answered" })).toBeVisible();
      if (width < 768) await page.keyboard.press("Escape");
      await page.getByRole("button", { name: "Clear answer" }).click();
      await expect(page.getByRole("radio", { checked: true })).toHaveCount(0);
      await expect(page.getByText("1 of 4 answered")).toBeVisible();
      await expect.poll(() => saves(page)).toEqual([[{ questionId: "q2", choiceId: "q2-1" }], [{ questionId: "q2", choiceId: null }]]);
    });

    test("written work saves after typing; the last question offers Submit instead of Next", async ({ page }) => {
      await openExam(page, width);
      const questions = await questionMap(page, width);
      await questions.getByRole("button", { name: "Question 5, unanswered" }).click();
      await expect(heading(page, 5)).toBeVisible();
      await expect(page.getByRole("button", { name: /^Next/ })).toHaveCount(0);
      await expect(page.getByRole("main").getByRole("button", { name: "Submit exam" })).toBeVisible();
      // Written work opens with its files; Write answer adds the text box.
      await page.getByRole("button", { name: "Write answer" }).click();
      await expect(page.getByRole("textbox", { name: "Question 5" })).toBeFocused();
      await page.getByRole("textbox", { name: "Question 5" }).fill("2/3 = 10/15 and 3/5 = 9/15, so 2/3 is larger. ٢/٣ أكبر");
      await expect.poll(() => saves(page)).toEqual([[{ questionId: "q5", text: "2/3 = 10/15 and 3/5 = 9/15, so 2/3 is larger. ٢/٣ أكبر" }]]);
      await expect(saveStatus(page)).toHaveText("All answers saved");
      await page.getByRole("button", { name: "Previous" }).click();
      await expect(heading(page, 4)).toBeVisible();
      expect(await fitsWidth(page)).toBe(true);
    });

    test("flags stay on this device and count in the map and the submit summary", async ({ page }) => {
      await openExam(page, width);
      await page.getByRole("button", { name: "Flag question 1" }).click();
      await expect(page.getByRole("button", { name: "Flag question 1" })).toHaveAttribute("aria-pressed", "true");
      const questions = await questionMap(page, width);
      await expect(questions.getByRole("button", { name: "Question 1, answered, flagged" })).toBeVisible();
      if (width < 768) await page.keyboard.press("Escape");
      // The map's Submit on a desktop; the footer's, beside Next, on a phone.
      await page.getByRole("button", { name: "Submit exam" }).filter({ visible: true }).click();
      const dialog = page.getByRole("alertdialog", { name: "Submit exam?" });
      await expect(dialog).toContainText("3 questions unanswered. 1 question flagged.");
      await dialog.getByRole("button", { name: "Return" }).click();
      await expect(dialog).toBeHidden();
      // Flags are personal: nothing reached the server.
      expect(await saves(page)).toEqual([]);
    });
  });
}

test("submitting ends the session", async ({ page }) => {
  await openExam(page, 1440);
  await expect(heading(page, 1)).toBeVisible();
  await page.getByRole("button", { name: "Submit exam" }).filter({ visible: true }).click();
  await page.getByRole("alertdialog", { name: "Submit exam?" }).getByRole("button", { name: "Submit", exact: true }).click();
  await expect(page.getByText("Exam submitted")).toBeVisible();
  await expect(map(page)).toHaveCount(0);
});

test("an unreachable save is kept on the device, then retried until saved", async ({ page }) => {
  await openExam(page, 1440, "offline");
  await page.getByRole("button", { name: /^Next/ }).click();
  await page.getByRole("radio", { name: "C 2/3" }).click();
  await expect(saveStatus(page)).toHaveText("Offline · Kept on this device");
  // The controller retries the same save after its first backoff.
  await expect(saveStatus(page)).toHaveText("All answers saved");
  expect(await saves(page)).toEqual([[{ questionId: "q2", choiceId: "q2-2" }]]);
});

test("a refused attempt shows why instead of an empty exam", async ({ page }) => {
  await openExam(page, 360, "error");
  await expect(page.getByRole("alert")).toHaveText("This exam isn’t assigned to you.");
  await expect(page.getByRole("heading", { level: 2 })).toHaveCount(0);
  await expect(map(page)).toHaveCount(0);
  expect((await accessibility(page)).violations).toEqual([]);
});

test("a slow attempt shows its loading state", async ({ page }) => {
  await openExam(page, 1440, "loading");
  await expect(page.getByRole("status", { name: "Loading exam" })).toBeVisible();
  await expect(page.getByRole("heading", { level: 2 })).toHaveCount(0);
});
