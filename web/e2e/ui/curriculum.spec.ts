import { createRequire } from "node:module";
import { test, expect } from "@playwright/test";
import type { Locator, Page } from "@playwright/test";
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

const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const fitsWidth = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth <= innerWidth);
const WIDTHS = [360, 1440];

/** Visible curriculum rows as indented names: two spaces per section level, read from the row's own inset. */
function outline(page: Page) {
  return page.locator("[data-curriculum-row]").evaluateAll(rows => rows.map(row => {
    const names = row.querySelectorAll("[dir=auto]");
    // 1.5rem per level; lessons add 0.5rem, which rounds away.
    const depth = Math.floor((parseFloat((row as HTMLElement).style.paddingInlineStart) - 0.75) / 1.5);
    return "  ".repeat(depth) + names[names.length - 1].textContent;
  }));
}
const AUTHORED = ["Welcome", "Unit 1 · Basics", "  Variables", "  Loops", "  Practice", "    Revision quiz", "Unit 2 · Collections", "  Arrays · المصفوفات", "Final project"];
const row = (page: Page, name: string) => page.locator("[data-curriculum-row]").filter({ has: page.getByText(name, { exact: true }) });
const moves = (page: Page) => page.evaluate(() => (window as unknown as { curriculumMoves?: unknown[] }).curriculumMoves ?? []);
async function openStaff(page: Page, width: number, state = "ready") {
  await page.setViewportSize({ width, height: 900 });
  await page.goto(`/?view=curriculum&state=${state}`);
}

for (const width of WIDTHS) {
  test.describe(`staff curriculum ${width}`, () => {
    test("shows authored rows in order, nested under their sections", async ({ page }, info) => {
      await openStaff(page, width);
      await expect(page.getByRole("list", { name: "Second Secondary curriculum" })).toBeVisible();
      expect(await outline(page)).toEqual(AUTHORED);
      await row(page, "Unit 2 · Collections").hover();
      await expect(page.getByText("In order", { exact: true })).toHaveCSS("opacity", "1");
      await expect(page.getByLabel("3 lessons")).toBeVisible();
      // Classification badges give way to the title on a phone.
      await expect(page.getByText("Optional review", { exact: true })).toBeVisible({ visible: width > 640 });
      expect(await fitsWidth(page)).toBe(true);
      expect((await accessibility(page)).violations).toEqual([]);
      await page.screenshot({ path: info.outputPath(`staff-curriculum-${width}.png`), fullPage: true });
    });

    test("changes a section's artwork from its tile and offers it from the menu of a section without one", async ({ page }, info) => {
      await openStaff(page, width);
      await page.getByRole("button", { name: "Artwork for Unit 2 · Collections" }).click();
      const picker = page.getByRole("dialog");
      await expect(picker.getByRole("radio", { name: "Atom", exact: true })).toHaveAttribute("aria-checked", "true");
      expect(await fitsWidth(page)).toBe(true);
      expect((await accessibility(page)).violations).toEqual([]);
      await page.screenshot({ path: info.outputPath(`section-artwork-${width}.png`) });
      await picker.getByRole("radio", { name: "Circular motion", exact: true }).click();
      await expect(picker).toBeHidden();
      expect(await moves(page)).toContainEqual(expect.objectContaining({ kind: "artwork", sectionId: id(101), artwork: "physics/orbit", color: null }));
      await row(page, "Unit 1 · Basics").click({ button: "right" });
      await page.getByRole("menuitem", { name: "Add artwork" }).click();
      await expect(page.getByRole("dialog")).toBeVisible();
      await expect(page.getByRole("dialog").getByRole("radio", { name: "None", exact: true })).toHaveAttribute("aria-checked", "true");
    });

    test("collapses a section and keeps its count", async ({ page }) => {
      await openStaff(page, width);
      // The row itself toggles; its expand button is only for screen readers.
      await page.getByText("Unit 1 · Basics", { exact: true }).click();
      expect(await outline(page)).toEqual(["Welcome", "Unit 1 · Basics", "Unit 2 · Collections", "  Arrays · المصفوفات", "Final project"]);
      await expect(page.getByRole("button", { name: "Expand Unit 1 · Basics" })).toHaveAttribute("aria-expanded", "false");
      await expect(page.getByLabel("3 lessons")).toBeVisible();
      // Collapsed sections are remembered across a reload.
      await page.reload();
      await expect.poll(() => outline(page)).toEqual(["Welcome", "Unit 1 · Basics", "Unit 2 · Collections", "  Arrays · المصفوفات", "Final project"]);
    });

    test("search shows matches with their section path and clears back to the tree", async ({ page }) => {
      await openStaff(page, width);
      const search = page.getByRole("searchbox", { name: "Search lessons and sections" });
      await search.fill("quiz");
      expect(await outline(page)).toEqual(["Revision quiz"]);
      await expect(row(page, "Revision quiz").getByText("Unit 1 · Basics › Practice ›")).toBeVisible();
      await search.fill("unit");
      expect(await outline(page)).toEqual(["Unit 1 · Basics", "Unit 2 · Collections"]);
      // Search results are not a place to move rows.
      expect(await row(page, "Unit 1 · Basics").getAttribute("draggable")).toBe("false");
      await search.fill("nothing like this");
      await expect(page.getByText("No matching lessons", { exact: true })).toBeVisible();
      await expect(page.getByRole("list", { name: "Second Secondary curriculum" })).toHaveCount(0);
      await page.getByRole("button", { name: "Clear filters" }).click();
      await expect(search).toHaveValue("");
      expect(await outline(page)).toEqual(AUTHORED);
      expect(await fitsWidth(page)).toBe(true);
    });

    test("an empty curriculum replaces the tree", async ({ page }) => {
      await openStaff(page, width, "empty");
      await expect(page.getByText("No lessons yet", { exact: true })).toBeVisible();
      await expect(page.getByRole("button", { name: "Clear filters" })).toHaveCount(0);
      await expect(page.locator("[data-curriculum-row]")).toHaveCount(0);
      expect(await fitsWidth(page)).toBe(true);
    });

    test("keyboard moves a selected row up, out, in and keeps focus", async ({ page }) => {
      await openStaff(page, width);
      const loops = row(page, "Loops");
      await loops.focus();
      const bar = page.getByRole("region", { name: "Selected row" });
      await expect(bar).toBeVisible();
      await page.keyboard.press("ArrowUp");
      await expect.poll(() => outline(page)).toEqual(["Welcome", "Unit 1 · Basics", "  Loops", "  Variables", "  Practice", "    Revision quiz", "Unit 2 · Collections", "  Arrays · المصفوفات", "Final project"]);
      await expect(loops).toBeFocused();
      await expect(bar.getByRole("button", { name: "Move up" })).toBeDisabled();
      await page.keyboard.press("ArrowLeft");
      await expect.poll(() => outline(page)).toEqual(["Welcome", "Unit 1 · Basics", "  Variables", "  Practice", "    Revision quiz", "Loops", "Unit 2 · Collections", "  Arrays · المصفوفات", "Final project"]);
      await expect(loops).toBeFocused();
      await page.keyboard.press("ArrowRight");
      await expect.poll(() => outline(page)).toEqual(["Welcome", "Unit 1 · Basics", "  Variables", "  Practice", "    Revision quiz", "  Loops", "Unit 2 · Collections", "  Arrays · المصفوفات", "Final project"]);
      expect(await moves(page)).toEqual([
        expect.objectContaining({ kind: "move", itemKind: "lesson", itemId: id(3), parentId: id(100), position: 0, revision: 1 }),
        expect.objectContaining({ itemId: id(3), parentId: null, position: 2, revision: 2 }),
        expect.objectContaining({ itemId: id(3), parentId: id(100), position: 2, revision: 3 }),
      ]);
      await page.keyboard.press("Escape");
      await expect(bar).toHaveCount(0);
      // The reload after the writes keeps the moved order.
      await expect.poll(() => outline(page)).toEqual(["Welcome", "Unit 1 · Basics", "  Variables", "  Practice", "    Revision quiz", "  Loops", "Unit 2 · Collections", "  Arrays · المصفوفات", "Final project"]);
    });

    test("the action bar moves a section with its lessons", async ({ page }) => {
      await openStaff(page, width);
      await row(page, "Unit 2 · Collections").focus();
      await page.getByRole("region", { name: "Selected row" }).getByRole("button", { name: "Move up" }).click();
      await expect.poll(() => outline(page)).toEqual(["Welcome", "Unit 2 · Collections", "  Arrays · المصفوفات", "Unit 1 · Basics", "  Variables", "  Loops", "  Practice", "    Revision quiz", "Final project"]);
      expect(await fitsWidth(page)).toBe(true);
    });

    test("Ctrl-click selects several rows; cut and paste moves them into a section together", async ({ page }) => {
      await openStaff(page, width);
      // The row's bottom padding, clear of the title link.
      const edge = async (name: string) => ({ x: 40, y: (await row(page, name).boundingBox())!.height - 3 });
      await row(page, "Welcome").click({ position: await edge("Welcome") });
      await row(page, "Final project").click({ position: await edge("Final project"), modifiers: ["ControlOrMeta"] });
      await expect(page.getByRole("region", { name: "Selected row" })).toContainText("2 selected");
      await page.keyboard.press("ControlOrMeta+x");
      await row(page, "Unit 2 · Collections").focus();
      await page.keyboard.press("ControlOrMeta+v");
      await expect.poll(() => outline(page)).toEqual(["Unit 1 · Basics", "  Variables", "  Loops", "  Practice", "    Revision quiz", "Unit 2 · Collections", "  Arrays · المصفوفات", "  Welcome", "  Final project"]);
    });

    test("the actions button opens without selecting its lesson", async ({ page }) => {
      await openStaff(page, width);
      await row(page, "Welcome").hover();
      await page.getByRole("button", { name: "Actions for Welcome" }).click();
      await expect(page.getByRole("menu")).toBeVisible();
      await page.keyboard.press("Escape");
      await expect(row(page, "Welcome")).not.toHaveAttribute("data-selected");
      await expect(page.getByRole("region", { name: "Selected row" })).toHaveCount(0);
    });

    test("a section being renamed stays open while the window loses focus", async ({ page }) => {
      await openStaff(page, width);
      await row(page, "Unit 1 · Basics").click({ button: "right", position: { x: 40, y: 10 } });
      await page.getByRole("menuitem", { name: "Rename" }).click();
      const input = page.getByRole("textbox", { name: "Rename Unit 1 · Basics" });
      await input.fill("Unit 1 · Foundations");
      // Switching tabs blurs the field while the document has no focus.
      await page.evaluate(() => { Object.defineProperty(document, "hasFocus", { value: () => false, configurable: true }); (document.activeElement as HTMLElement).blur(); });
      await expect(input).toHaveValue("Unit 1 · Foundations");
      expect(await moves(page)).toEqual([]);
    });

    test("mouse drag places a row beside another or inside a section", async ({ page }) => {
      await openStaff(page, width);
      // Sources sit above the floating selection bar, which can cover the last row on a phone (known failure below).
      const welcome = row(page, "Welcome"), practice = row(page, "Practice");
      await row(page, "Loops").dragTo(welcome, { targetPosition: { x: 40, y: 3 } });
      await expect.poll(() => outline(page)).toEqual(["Loops", "Welcome", "Unit 1 · Basics", "  Variables", "  Practice", "    Revision quiz", "Unit 2 · Collections", "  Arrays · المصفوفات", "Final project"]);
      const middle = { x: 40, y: (await practice.boundingBox())!.height / 2 };
      await row(page, "Arrays · المصفوفات").dragTo(practice, { targetPosition: middle });
      await expect.poll(() => outline(page)).toEqual(["Loops", "Welcome", "Unit 1 · Basics", "  Variables", "  Practice", "    Revision quiz", "    Arrays · المصفوفات", "Unit 2 · Collections", "Final project"]);
      // A section can't be dropped inside itself.
      await row(page, "Unit 1 · Basics").dragTo(practice, { targetPosition: middle });
      expect(await moves(page)).toEqual([
        expect.objectContaining({ itemKind: "lesson", itemId: id(3), parentId: null, position: 0 }),
        expect.objectContaining({ itemKind: "lesson", itemId: id(4), parentId: id(102), position: 1 }),
      ]);
    });
  });
}

const unit = (page: Page, name: string) => page.getByRole("button", { name: new RegExp(`^${name}`) });
/** A lesson's own row, not a row that names it as a blocker. */
const lessonRow = (page: Page, title: string): Locator => page.locator("li > div").filter({ hasText: new RegExp(`^${title}`) });
async function openLessons(page: Page, width: number, state = "ready") {
  await page.setViewportSize({ width, height: 900 });
  await page.goto(`/?view=lessons&state=${state}`);
  await expect(page).toHaveURL(/\/lessons/);
}

for (const width of WIDTHS) {
  test.describe(`student lessons ${width}`, () => {
    test("opens the resume path by default and links a visible blocker", async ({ page }, info) => {
      await openLessons(page, width);
      await expect(unit(page, "Unit 1 · Numbers")).toHaveAttribute("aria-expanded", "true");
      await expect(unit(page, "Unit 2 · Ratios")).toHaveAttribute("aria-expanded", "false");
      await expect(page.getByText("Percentages", { exact: true })).toBeHidden();
      await expect(lessonRow(page, "Fractions · الكسور").getByText("Continue", { exact: true })).toBeVisible();
      await expect(lessonRow(page, "Fractions · الكسور").getByText("1/3")).toBeVisible();
      const blocked = lessonRow(page, "Decimals");
      await expect(blocked.getByText("Finish", { exact: false })).toBeVisible();
      await expect(blocked.getByRole("link", { name: "Fractions · الكسور" })).toHaveAttribute("href", new RegExp(`/lessons/${id(1)}$`));
      await expect(page.getByRole("switch", { name: "Show all" })).not.toBeChecked();
      // My lessons leaves out lessons the student can't open yet.
      await expect(page.getByText("Unit 3 · Shapes")).toHaveCount(0);
      expect(await fitsWidth(page)).toBe(true);
      await page.screenshot({ path: info.outputPath(`student-lessons-${width}.png`), fullPage: true });
    });

    test("restores manual expansion per scope across Show all and reload", async ({ page }) => {
      await openLessons(page, width);
      await unit(page, "Unit 2 · Ratios").click();
      await expect(page.getByRole("link", { name: "Percentages" })).toBeVisible();
      await page.getByRole("switch", { name: "Show all" }).click();
      await expect(page).toHaveURL(/\/lessons\?show=all$/);
      // Show all is its own view, so it opens at its default path.
      await expect(unit(page, "Unit 2 · Ratios")).toHaveAttribute("aria-expanded", "false");
      await page.getByRole("switch", { name: "Show all" }).click();
      await expect(page).toHaveURL(/\/lessons$/);
      await expect(unit(page, "Unit 2 · Ratios")).toHaveAttribute("aria-expanded", "true");
      await expect(page.getByRole("link", { name: "Percentages" })).toBeVisible();
      await page.reload();
      await expect(unit(page, "Unit 2 · Ratios")).toHaveAttribute("aria-expanded", "true");
      await unit(page, "Unit 1 · Numbers").click();
      await expect(page.getByRole("link", { name: "Decimals" })).toBeHidden();
    });

    test("Show all adds locked and upcoming lessons; upcoming has no action", async ({ page }) => {
      await openLessons(page, width);
      await page.getByRole("switch", { name: "Show all" }).click();
      await unit(page, "Unit 2 · Ratios").click();
      const locked = lessonRow(page, "Proportions");
      await expect(locked.getByText("Locked", { exact: true })).toBeVisible();
      await expect(locked.getByText("Finish the earlier lessons first")).toBeVisible();
      await unit(page, "Unit 3 · Shapes").click();
      const upcoming = lessonRow(page, "Triangles");
      await expect(upcoming.getByText(/^Upcoming · /)).toBeVisible();
      await expect(upcoming.getByRole("link")).toHaveCount(0);
      await expect(upcoming.getByText(/^(Start|Resume|Watched|Available|Locked)$/)).toHaveCount(0);
      expect(await fitsWidth(page)).toBe(true);
    });

    test("search opens matching paths and an empty result offers Clear search", async ({ page }) => {
      await openLessons(page, width);
      await page.getByRole("switch", { name: "Show all" }).click();
      const search = page.getByRole("searchbox", { name: "Search lessons" });
      await search.fill("tri");
      await search.press("Enter");
      await expect(page).toHaveURL(/q=tri/);
      await expect(unit(page, "Unit 3 · Shapes")).toHaveAttribute("aria-expanded", "true");
      await expect(page.getByText("Triangles", { exact: true })).toBeVisible();
      await expect(page.getByText("Fractions · الكسور")).toHaveCount(0);
      await search.fill("nothing like this");
      await search.press("Enter");
      await expect(page.getByText("No matching lessons", { exact: true })).toBeVisible();
      await page.getByRole("button", { name: "Clear search" }).last().click();
      await expect(page).toHaveURL(/\/lessons\?(q=&)?show=all$/);
      await expect(unit(page, "Unit 1 · Numbers")).toBeVisible();
    });

    test("an empty My lessons offers Show all", async ({ page }) => {
      await openLessons(page, width, "empty");
      await expect(page.getByText("No lessons to show", { exact: true })).toBeVisible();
      await page.getByRole("button", { name: "Show all", exact: true }).click();
      await expect(page).toHaveURL(/show=all/);
      await expect(unit(page, "Unit 1 · Numbers")).toBeVisible();
      expect(await fitsWidth(page)).toBe(true);
    });
  });
}

test("selecting the last row on a phone leaves it uncovered", async ({ page }) => {
  await openStaff(page, 360);
  const last = row(page, "Final project");
  await last.focus();
  const bar = await page.getByRole("region", { name: "Selected row" }).boundingBox();
  expect((await last.boundingBox())!.y + (await last.boundingBox())!.height).toBeLessThanOrEqual(bar!.y);
});

for (const width of WIDTHS) test(`student lessons ${width} meet WCAG rules with sections open`, async ({ page }) => {
  await openLessons(page, width);
  await page.getByRole("switch", { name: "Show all" }).click();
  await unit(page, "Unit 2 · Ratios").click();
  expect((await accessibility(page)).violations).toEqual([]);
});
