import { createRequire } from "node:module";
import { test, expect } from "@playwright/test";
import type { Page } from "@playwright/test";
import type { AxeResults } from "axe-core";
import { isolate } from "./isolate";
const require = createRequire(import.meta.url);
// WCAG rules only: the harness has no app header, so page-level best practices (h1, landmarks) don't apply to it.
async function accessibility(page: Page, skip: string[] = []): Promise<AxeResults> {
  await page.addScriptTag({ path: require.resolve("axe-core/axe.min.js") });
  return page.evaluate(skip => (window as unknown as { axe: { run: (context: Document, options: object) => Promise<AxeResults> } }).axe
    .run(document, { runOnly: { type: "tag", values: ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"] }, rules: Object.fromEntries(skip.map(id => [id, { enabled: false }])) }), skip);
}

test.beforeEach(async ({ page }) => {
  await page.clock.setFixedTime(new Date("2026-10-28T12:00:00Z"));
  await isolate(page);
});

const INBOX_KNOWN = ["aria-required-children", "aria-required-parent", "list", "nested-interactive", "color-contrast"];
const fitsWidth = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth <= innerWidth);
const panel = (page: Page) => page.locator("[data-concern-panel]");
const inbox = (page: Page) => panel(page).getByRole("listbox", { name: "Concerns" });
const chat = (page: Page, title: RegExp) => inbox(page).getByRole("button", { name: title });
const messages = (page: Page) => panel(page).locator("[data-concern-message]");
const sends = (page: Page) => page.evaluate(() => (window as unknown as { concernSends?: unknown[] }).concernSends ?? []);
async function openPanel(page: Page, width: number, state = "ready", theme = "dark") {
  await page.setViewportSize({ width, height: 900 });
  await page.goto(`/?view=concerns&state=${state}&theme=${theme}`);
  await page.getByRole("button", { name: "Open concerns" }).click();
  await expect(panel(page)).toBeVisible();
}

for (const width of [360, 1440]) for (const theme of ["light", "dark"]) {
  test(`concerns ${width} ${theme}: inbox is responsive and accessible`, async ({ page }, info) => {
    await page.setViewportSize({ width, height: 900 });
    await page.goto(`/?view=concerns&theme=${theme}`);
    // Unread messages are counted on the launcher before the panel opens.
    await expect(page.getByLabel("2 unread messages")).toBeVisible();
    await page.getByRole("button", { name: "Open concerns" }).click();
    await expect(chat(page, /^Staff room/)).toBeVisible();
    // The pinned staff room leads; chats follow by latest activity, and settled or private chats stay under their filters.
    await expect(inbox(page).getByRole("option")).toHaveCount(2);
    await expect(inbox(page).getByRole("option").first()).toContainText("Staff room");
    await expect(chat(page, /^Attendance follow-up · متابعة الحضور/).getByLabel("2 unread messages")).toBeVisible();
    await expect(chat(page, /^Staff room/).getByLabel(/unread messages/)).toHaveCount(0);
    await expect(panel(page).getByRole("button", { name: "Ongoing" })).toHaveAttribute("aria-pressed", "true");
    expect(await fitsWidth(page)).toBe(true);
    const box = (await panel(page).boundingBox())!;
    expect(box.x).toBeGreaterThanOrEqual(0);
    expect(box.x + box.width).toBeLessThanOrEqual(width);
    // The inbox's known failures are recorded below; every other WCAG rule must pass.
    expect((await accessibility(page, INBOX_KNOWN)).violations).toEqual([]);
    await page.screenshot({ path: info.outputPath(`concerns-inbox-${width}-${theme}.png`), fullPage: true });
  });
}

for (const theme of ["light", "dark"]) test(`concerns inbox ${theme} meets every WCAG rule`, async ({ page }) => {
  // Known failures (INBOX_KNOWN): role=listbox wraps a <ul> of role=option items that contain buttons, and its feedback is role=status/alert
  // (aria-required-children/-parent, list, nested-interactive);
  // dark unread badges are green-800 on the sheet (2.51:1); light muted text on the keyboard-selected row's accent fill is 4.34:1.
  // Remove test.fail and INBOX_KNOWN once the inbox passes.
  test.fail();
  await openPanel(page, 1440, "ready", theme);
  await expect(chat(page, /^Staff room/)).toBeVisible();
  expect((await accessibility(page)).violations).toEqual([]);
});

for (const width of [360, 1440]) {
  test.describe(`concerns ${width}`, () => {
    test("a thread groups runs, quotes replies and shows reactions and receipts", async ({ page }, info) => {
      await openPanel(page, width);
      await chat(page, /^Attendance follow-up/).click();
      await expect(panel(page).locator("header").getByText("Attendance follow-up · متابعة الحضور", { exact: true })).toBeVisible();
      await expect(messages(page)).toHaveCount(5);
      // Consecutive messages from one author share a single name and time.
      await expect(messages(page).nth(0).getByRole("button", { name: "Mona Adel" })).toBeVisible();
      await expect(messages(page).nth(1).getByRole("button", { name: "Mona Adel" })).toHaveCount(0);
      await expect(messages(page).nth(2)).toContainText("You");
      await expect(messages(page).nth(2).getByRole("button", { name: "👍, 1 reactions" })).toBeVisible();
      await expect(messages(page).nth(2).getByRole("button", { name: "Read by Mona Adel" })).toBeVisible();
      await expect(messages(page).nth(3).getByRole("button", { name: "Go to replied message from You" })).toBeVisible();
      await expect(messages(page).nth(4).getByRole("button", { name: "Omar Hassan" })).toHaveCount(0);
      // Long mixed-direction text wraps inside the sheet.
      expect(await fitsWidth(page)).toBe(true);
      const last = (await messages(page).nth(4).boundingBox())!, sheet = (await panel(page).boundingBox())!;
      expect(last.x + last.width).toBeLessThanOrEqual(sheet.x + sheet.width);
      expect((await accessibility(page)).violations).toEqual([]);
      await page.screenshot({ path: info.outputPath(`concerns-thread-${width}.png`), fullPage: true });
    });

    test("the composer sends with Enter, clears and updates the inbox", async ({ page }) => {
      await openPanel(page, width);
      await chat(page, /^Attendance follow-up/).click();
      const box = panel(page).getByRole("textbox", { name: "Message" });
      const send = panel(page).getByRole("button", { name: "Send message" });
      await expect(send).toBeDisabled();
      await box.click();
      await page.keyboard.type("Bus times confirmed · تم تأكيد المواعيد");
      await expect(send).toBeEnabled();
      await page.keyboard.press("Enter");
      await expect(messages(page)).toHaveCount(6);
      await expect(messages(page).last()).toContainText("Bus times confirmed · تم تأكيد المواعيد");
      await expect(box).toHaveText("");
      await expect(send).toBeDisabled();
      await expect(box).toBeFocused();
      expect(await sends(page)).toEqual([expect.objectContaining({ concernId: "attendance", body: "Bus times confirmed · تم تأكيد المواعيد", replyToId: null })]);
      await panel(page).getByRole("button", { name: "Back to concerns" }).click();
      await expect(chat(page, /^Attendance follow-up/)).toContainText("You: Bus times confirmed");
      await expect(chat(page, /^Attendance follow-up/).getByLabel(/unread messages/)).toHaveCount(0);
    });

    test("filters show settled and private chats; a new private chat invites the first message", async ({ page }) => {
      await openPanel(page, width);
      await panel(page).getByRole("button", { name: "Settled" }).click();
      await expect(inbox(page).getByRole("option")).toHaveCount(1);
      await expect(chat(page, /^October fee reminders/)).toBeVisible();
      await panel(page).getByRole("button", { name: "Individuals" }).click();
      await expect(inbox(page).getByRole("option")).toHaveCount(1);
      await inbox(page).getByRole("option").getByRole("button").click();
      await expect(panel(page).getByText("Be the first to message!")).toBeVisible();
      await expect(messages(page)).toHaveCount(0);
      expect(await fitsWidth(page)).toBe(true);
    });
  });
}

test("Escape closes the panel and returns focus to the launcher", async ({ page }) => {
  await openPanel(page, 1440);
  await page.keyboard.press("Escape");
  await expect(panel(page)).toBeHidden();
  await expect(page.getByRole("button", { name: "Open concerns" })).toBeFocused();
});

test("an empty inbox shows each filter's empty state", async ({ page }) => {
  await openPanel(page, 360, "empty");
  await expect(page.getByLabel(/unread messages/)).toHaveCount(0);
  await expect(panel(page).getByText("No ongoing concerns", { exact: true })).toBeVisible();
  await expect(inbox(page).getByRole("option")).toHaveCount(0);
  await panel(page).getByRole("button", { name: "Individuals" }).click();
  await expect(panel(page).getByText("No individual chats", { exact: true })).toBeVisible();
  await panel(page).getByRole("button", { name: "Settled" }).click();
  await expect(panel(page).getByText("No settled concerns", { exact: true })).toBeVisible();
  expect(await fitsWidth(page)).toBe(true);
});

test("the empty inbox meets WCAG rules apart from its known listbox structure", async ({ page }) => {
  await openPanel(page, 1440, "empty");
  await expect(panel(page).getByText("No ongoing concerns", { exact: true })).toBeVisible();
  expect((await accessibility(page, INBOX_KNOWN)).violations).toEqual([]);
});

test("a failed inbox read retries without a false empty state", async ({ page }) => {
  await openPanel(page, 1440, "error");
  await expect(panel(page).getByText("Could not load concerns", { exact: true })).toBeVisible();
  await expect(panel(page).getByText("No ongoing concerns", { exact: true })).toHaveCount(0);
  await panel(page).getByRole("button", { name: "Retry" }).click();
  await expect(chat(page, /^Attendance follow-up/)).toBeVisible();
  await expect(panel(page).getByText("Could not load concerns", { exact: true })).toHaveCount(0);
});

test("a slow inbox shows its loading state, not an empty one", async ({ page }) => {
  await openPanel(page, 1440, "loading");
  await expect(panel(page).getByRole("status", { name: "Loading concerns…" })).toBeVisible();
  await expect(panel(page).getByText("No ongoing concerns", { exact: true })).toHaveCount(0);
});
