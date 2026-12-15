import { alpha, beta, content, expect, fillLogin, gamma, signIn, STAFF, switcher, test } from "./harness";

test.describe("signed-in staff shell", () => {
  test("wrong password stays on login with an actionable error", async ({ page, guard }) => {
    guard.allowStatus(400, /\/auth\/v1\/token\?grant_type=password$/);
    await page.goto("/auth/login");
    await fillLogin(page, "not-the-password");
    await expect(page.getByText(/The phone number or password is incorrect\./)).toBeVisible();
    await expect(page).toHaveURL(`${STAFF}/auth/login`);
    expect((await page.context().cookies()).filter((cookie) => cookie.name.startsWith("edra-auth"))).toEqual([]);
  });

  test("a signed-out deep link returns to its destination after sign-in", async ({ page }) => {
    await page.goto(`/${alpha.slug}/students?q=dina`);
    await expect(page).toHaveURL((url) => url.pathname === "/auth/login" && url.searchParams.get("next") === `/${alpha.slug}/students?q=dina`);
    await fillLogin(page);
    await expect(page).toHaveURL(`${STAFF}/${alpha.slug}/students?q=dina`);
    await expect(content(page).getByRole("cell", { name: "Dina Mostafa", exact: true })).toBeVisible();
    await expect(content(page).getByRole("cell", { name: "Amira Hassan", exact: true })).toHaveCount(0);
  });

  test("the entry route and the login page send a signed-in user to an academy", async ({ page }) => {
    await signIn(page);
    await expect(page).toHaveURL(`${STAFF}/${alpha.slug}`);
    await expect(page.getByText(/^Welcome back, Golden/)).toBeVisible();
    await page.goto("/auth/login");
    await expect(page).toHaveURL(`${STAFF}/${alpha.slug}`);
    await page.goto("/");
    await expect(page).toHaveURL(`${STAFF}/${alpha.slug}`);
  });

  test("sidebar navigation reaches each core area with breadcrumbs", async ({ page }) => {
    await signIn(page);
    const nav = page.getByRole("list").filter({ has: page.getByRole("link", { name: "Students", exact: true }) });
    await nav.getByRole("link", { name: "Students", exact: true }).click();
    await expect(page).toHaveURL(`${STAFF}/${alpha.slug}/students`);
    await expect(page.getByRole("navigation", { name: "breadcrumb" }).getByRole("link", { name: "Students" })).toBeVisible();
    await expect(content(page).getByRole("row")).toHaveCount(6);

    await nav.getByRole("link", { name: "Assessments", exact: true }).click();
    await expect(page).toHaveURL(`${STAFF}/${alpha.slug}/assessments`);
    await expect(content(page).getByRole("link", { name: "Algebra homework" }).or(content(page).getByText("Algebra homework")).first()).toBeVisible();

    await nav.getByRole("link", { name: "Announcements", exact: true }).click();
    await expect(page).toHaveURL(`${STAFF}/${alpha.slug}/announcements`);
    await expect(content(page).getByText("No announcements yet")).toBeVisible();
    await expect(content(page).getByRole("table")).toHaveCount(0);

    await page.getByRole("navigation", { name: "breadcrumb" }).getByRole("link", { name: "Home" }).click();
    await expect(page).toHaveURL(`${STAFF}/${alpha.slug}`);
    await expect(page.getByText(/^Welcome back, Golden/)).toBeVisible();
  });

  test("switching academies rescopes data and is remembered by the entry route", async ({ page }) => {
    await signIn(page, `/${alpha.slug}/students`);
    await expect(content(page).getByRole("cell", { name: "Amira Hassan", exact: true })).toBeVisible();

    await switcher(page).click();
    await page.getByRole("menuitem", { name: new RegExp(beta.name) }).click();
    await expect(page).toHaveURL((url) => url.pathname.split("/")[1] === beta.slug);
    await expect(page.getByRole("button", { name: `Switch academy, current: ${beta.name}`, exact: true })).toBeVisible();

    await page.goto(`/${beta.slug}/students`);
    await expect(content(page).getByRole("cell", { name: "Youssef Beta-Only", exact: true })).toBeVisible();
    await expect(content(page).getByRole("cell", { name: "Amira Hassan", exact: true })).toHaveCount(0);

    await page.goto("/");
    await expect(page).toHaveURL(`${STAFF}/${beta.slug}`);
  });

  test("an academy without membership and an unknown page both 404, and the app recovers", async ({ page, guard }) => {
    guard.allowStatus(404, new RegExp(`/(${gamma.slug}|${alpha.slug}/no-such-page)$`));
    await signIn(page);
    for (const path of [`/${gamma.slug}`, `/${alpha.slug}/no-such-page`]) {
      await test.step(path, async () => {
        const response = await page.goto(path);
        expect(response?.status()).toBe(404);
        await expect(page.getByRole("heading", { name: "This page could not be found.", exact: true })).toBeVisible();
        await expect(page.getByText(gamma.name)).toHaveCount(0);
      });
    }
    await page.goto("/");
    await expect(page).toHaveURL(`${STAFF}/${alpha.slug}`);
    await expect(switcher(page)).toHaveAccessibleName(`Switch academy, current: ${alpha.name}`);
  });

  test("another academy's assignment id is not found and links back to the list", async ({ page }) => {
    await signIn(page);
    // This id belongs to Beta; the Alpha-scoped read must not disclose it.
    await page.goto(`/${alpha.slug}/assignments/50000000-0000-4000-8000-000000000021`);
    await expect(content(page).getByText("Assignment not found", { exact: true })).toBeVisible();
    await expect(page.getByText("Beta-only essay")).toHaveCount(0);
    await content(page).getByRole("link", { name: "Back to assessments" }).click();
    await expect(page).toHaveURL((url) => url.pathname === `/${alpha.slug}/assessments`);
    await expect(content(page).getByText("Algebra homework").first()).toBeVisible();
  });

  test("signing out ends the session and protects staff pages again", async ({ page }) => {
    // KNOWN APP BUG (see KNOWN_FAILURES in harness.ts): the sign-out handler imports the concerns
    // module, whose module-scope `newUuid()` makes workerd answer POST /auth/signout with 500.
    // Remove this marker when the bug is fixed; Playwright fails the run if the test starts passing.
    test.fail(true, "POST /auth/signout returns 500 in the Worker build (use-focus-signal TAB_ID)");
    await signIn(page);
    await page.getByRole("button", { name: "Account menu" }).click();
    const signedOut = page.waitForResponse((response) => new URL(response.url()).pathname === "/auth/signout");
    await page.getByRole("menuitem", { name: "Sign out" }).click();
    expect((await signedOut).status(), "sign-out handler status").toBeLessThan(400);
    await expect(page).toHaveURL((url) => url.pathname === "/auth/login");
    await page.goto(`/${alpha.slug}/students`);
    await expect(page).toHaveURL((url) => url.pathname === "/auth/login" && url.searchParams.get("next") === `/${alpha.slug}/students`);
  });
});
