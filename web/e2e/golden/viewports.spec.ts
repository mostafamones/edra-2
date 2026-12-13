import { devices, type Page } from "@playwright/test";
import { alpha, content, expect, signIn, STAFF, switcher, test } from "./harness";

// Each route names content that only renders once its reads succeeded, so a blank or failed page fails.
const ROUTES = [
  { path: `/${alpha.slug}`, ready: (page: Page) => page.getByText(/^Welcome back, Golden/) },
  { path: `/${alpha.slug}/students`, ready: (page: Page) => content(page).getByText("Amira Hassan", { exact: true }).first() },
  { path: `/${alpha.slug}/assessments`, ready: (page: Page) => content(page).getByText("Algebra homework", { exact: true }).first() },
  { path: `/${alpha.slug}/students/new`, ready: (page: Page) => content(page).getByRole("heading", { name: "Add student", level: 1 }) },
];

/** The document and the shell's scrolling inset never scroll sideways; wide tables scroll inside their own container. */
async function expectNoPageOverflow(page: Page) {
  const overflow = await page.evaluate(() => [document.documentElement, document.querySelector("[data-slot=sidebar-inset]")]
    .filter((element): element is HTMLElement => element instanceof HTMLElement)
    .map((element) => ({ slot: element.dataset.slot ?? "document", extra: element.scrollWidth - element.clientWidth }))
    .filter(({ extra }) => extra > 1));
  expect(overflow, "horizontal page overflow").toEqual([]);
}

// Chromium-only suite: take the device's viewport, touch and user agent without switching browsers.
const { viewport, deviceScaleFactor, isMobile, hasTouch, userAgent } = devices["Pixel 7"];
const pixel = { viewport, deviceScaleFactor, isMobile, hasTouch, userAgent };
for (const [name, options] of [
  ["desktop", { viewport: { width: 1440, height: 900 } }],
  ["mobile", pixel],
] as const) {
  test.describe(`${name} viewport`, () => {
    test.use(options);

    test("authenticated routes render without errors or horizontal overflow", async ({ page }) => {
      await signIn(page);
      for (const route of ROUTES) {
        await test.step(route.path, async () => {
          await page.goto(route.path);
          await expect(route.ready(page)).toBeVisible();
          await expect(page.getByRole("button", { name: "Toggle Sidebar" })).toBeVisible();
          await expectNoPageOverflow(page);
        });
      }
    });
  });
}

test.describe("mobile navigation", () => {
  test.use(pixel);

  test("the collapsed sidebar opens as a sheet, navigates, and closes", async ({ page }) => {
    await signIn(page);
    const students = page.getByRole("link", { name: "Students", exact: true });
    // On small screens the sidebar is off-canvas until the toggle opens it.
    await expect(students).toBeHidden();
    await page.getByRole("button", { name: "Toggle Sidebar" }).click();
    const sheet = page.getByRole("dialog").filter({ has: students });
    await expect(sheet).toBeVisible();
    await expect(sheet.getByRole("button", { name: /^Switch academy, current: / })).toBeVisible();
    await students.click();
    await expect(page).toHaveURL(`${STAFF}/${alpha.slug}/students`);
    await expect(sheet).toBeHidden();
    await expect(content(page).getByText("Amira Hassan", { exact: true }).first()).toBeVisible();
    await expect(switcher(page)).toBeHidden();
  });
});
