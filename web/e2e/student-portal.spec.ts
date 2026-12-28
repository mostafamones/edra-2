import { expect, test as base, type Page } from "@playwright/test";
import { startSupabase } from "./golden/supabase.mjs";

const port = process.env.EDRA_E2E_PORT ?? "3100";
const LEARN = `http://learn.edra.localhost:${port}`;

// Student pages must enforce the same authenticated boundary as staff pages. Keep this suite
// independent from the staff fixture so it also catches regressions in the student host/router.
const test = base.extend<{ noSupabaseRequests: void }>({
  noSupabaseRequests: [
    async ({ context }, run) => {
      const supabase = await startSupabase();
      await context.route("http://127.0.0.1:54321/**", async (route) => {
        await route.continue();
      });
      try {
        await run();
      } finally {
        await supabase.close();
      }
    },
    { auto: true },
  ],
});

const studentPaths = [
  "/",
  "/lessons",
  "/assignments",
  "/exams",
  "/calendar",
  "/notifications",
  "/profile",
  "/academy/alpha-academy/lessons/lesson-1",
  "/academy/alpha-academy/assignments/assignment-1",
  "/academy/alpha-academy/exams/exam-1",
];

async function expectLogin(page: Page, path: string) {
  await expect(page).toHaveURL(
    (url) =>
      url.origin === LEARN &&
      url.pathname === "/auth/login" &&
      url.searchParams.get("next") === path,
  );
  await expect(
    page.getByRole("heading", { name: "Welcome back", exact: true }),
  ).toBeVisible();
}

async function signInStudent(page: Page, next = "/") {
  await page.goto(`${LEARN}/auth/login?next=${encodeURIComponent(next)}`);
  await page.getByLabel("Mobile number", { exact: true }).fill("01000000002");
  await page.getByLabel("Password", { exact: true }).fill("student-password");
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  await expect(page).toHaveURL(
    (url) => url.origin === LEARN && !url.pathname.startsWith("/auth/"),
  );
}

test.describe("student portal authentication boundary", () => {
  for (const path of studentPaths) {
    test(`protects ${path}`, async ({ page }) => {
      await page.goto(`${LEARN}${path}`);
      await expectLogin(page, path);
    });
  }

  test("preserves a student destination with a query and hash", async ({
    page,
  }) => {
    const path = "/assignments?academy=alpha-academy&status=open";
    await page.goto(`${LEARN}${path}#pending`);
    await expectLogin(page, path);
    // URL fragments stay client-side and must not be trusted as an auth return path.
    expect(new URL(page.url()).hash).toBe("#pending");
  });

  test("student and staff hosts share the login surface without changing the destination", async ({
    page,
  }) => {
    await page.goto(`${LEARN}/calendar`);
    await expectLogin(page, "/calendar");
    await page.goto(`${LEARN}/auth/login`);
    await expect(
      page.getByRole("heading", { name: "Welcome back", exact: true }),
    ).toBeVisible();
    await expect(page).toHaveURL(`${LEARN}/auth/login`);
  });
});

for (const path of [
  "/lessons?academy=alpha-academy",
  "/assignments?academy=alpha-academy",
  "/exams?academy=alpha-academy",
  "/calendar?academy=alpha-academy&view=week",
  "/notifications?unread=1",
  "/profile?tab=preferences",
  "/academy/alpha-academy/lessons/lesson-1?item=2",
  "/academy/alpha-academy/assignments/assignment-1?part=1",
  "/academy/alpha-academy/exams/exam-1?review=1",
  "/search?q=physics",
  "/setup",
  "/join/invite-token",
]) {
  test(`protects student destination ${path}`, async ({ page }) => {
    await page.goto(`${LEARN}${path}`);
    await expectLogin(page, path);
  });
}

for (const [path] of [
  ["/", "Home"],
  ["/lessons", "Lessons"],
  ["/assignments", "Assignments"],
  ["/exams", "Exams"],
  ["/calendar", "Calendar"],
  ["/notifications", "Notifications"],
  ["/profile", "Profile"],
  ["/lessons?academy=alpha-academy", "Lessons"],
  ["/assignments?academy=beta-academy", "Assignments"],
  ["/exams?academy=alpha-academy", "Exams"],
  ["/calendar?view=week", "Calendar"],
  ["/profile?tab=preferences", "Profile"],
] as const) {
  test(`authenticated student portal ${path}`, async ({ page }) => {
    await signInStudent(page, path);
    await expect(
      page.getByRole("button", { name: "Toggle Sidebar" }),
    ).toBeVisible();
    await expect(page).toHaveURL(
      path === "/notifications" ? `${LEARN}/` : `${LEARN}${path}`,
    );
  });
}
