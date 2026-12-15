import type { Page } from "@playwright/test";
import { alpha, content, expect, signIn, STAFF, test } from "./harness";

const ALPHA_STUDENTS = ["Amira Hassan", "Bassem Fawzy", "Dina Mostafa", "Omar Khaled", "Salma Adel"];
const studentRows = (page: Page) => content(page).getByRole("table").getByRole("rowgroup").nth(1).getByRole("row");
async function expectStudents(page: Page, names: string[]) {
  await expect(studentRows(page)).toHaveCount(names.length);
  for (const name of names) await expect(content(page).getByRole("cell", { name, exact: true })).toBeVisible();
}

test.describe("students", () => {
  test("search narrows the list, an empty result replaces the table, and clearing restores it", async ({ page }) => {
    await signIn(page, `/${alpha.slug}/students`);
    await expectStudents(page, ALPHA_STUDENTS);

    const search = content(page).getByRole("searchbox", { name: "Search students" });
    await search.fill("omar");
    await expect(page).toHaveURL((url) => url.searchParams.get("q") === "omar");
    await expectStudents(page, ["Omar Khaled"]);

    await search.fill("no-such-student");
    await expect(content(page).getByText("No matching students", { exact: true })).toBeVisible();
    // The empty state replaces the whole table, headers included.
    await expect(content(page).getByRole("table")).toHaveCount(0);
    await expect(search).toBeVisible();

    await content(page).getByRole("button", { name: "Clear search and filters" }).click();
    await expect(search).toHaveValue("");
    await expectStudents(page, ALPHA_STUDENTS);
  });

  test("the level filter is applied, kept in the URL, and survives a reload", async ({ page }) => {
    await signIn(page, `/${alpha.slug}/students`);
    await content(page).getByRole("button", { name: "Filters" }).click();
    await page.getByRole("dialog").getByRole("combobox", { name: "Level" }).click();
    await page.getByRole("option", { name: "Grade 11", exact: true }).click();
    await page.keyboard.press("Escape");
    await expectStudents(page, ["Dina Mostafa", "Omar Khaled"]);
    const filtered = page.url();
    expect(new URL(filtered).search).not.toBe("");

    await page.reload();
    await expectStudents(page, ["Dina Mostafa", "Omar Khaled"]);
    expect(page.url()).toBe(filtered);
  });

  test("a failed first read shows recovery instead of an empty table, and Retry recovers", async ({ page, supabase, guard }) => {
    guard.allowStatus(500, /\/api\/students\?/);
    supabase.fail("rpc:list_student_records");
    await signIn(page, `/${alpha.slug}/students`);
    await expect(content(page).getByText("Couldn’t load students", { exact: true })).toBeVisible();
    await expect(content(page).getByRole("table")).toHaveCount(0);

    supabase.reset();
    await content(page).getByRole("button", { name: "Retry" }).first().click();
    await expectStudents(page, ALPHA_STUDENTS);
  });

  test("add student validates locally, rejects a duplicate phone, and saves a new record", async ({ page, guard }) => {
    guard.allowStatus(400, /\/api\/students/);
    await signIn(page, `/${alpha.slug}/students/new`);
    const form = content(page);
    const posted: string[] = [];
    page.on("request", (request) => { if (request.method() !== "GET" && request.url().includes("/api/students")) posted.push(request.url()); });

    await form.getByRole("button", { name: "Save student" }).click();
    for (const message of ["Enter the student’s name.", "Choose a level.", "Choose the student type."]) {
      await expect(form.getByRole("alert").filter({ hasText: message })).toBeVisible();
    }
    await expect(form.getByRole("alert").filter({ hasText: "Phone number is required" })).toHaveCount(2);
    await expect(form.getByRole("textbox", { name: "Full name" })).toHaveAttribute("aria-invalid", "true");
    expect(posted, "invalid input must not reach the server").toEqual([]);

    await form.getByRole("textbox", { name: "Full name" }).fill("Nour Samir");
    // Amira Hassan's phone in the seed: the database's uniqueness rule answers with a field error.
    await form.getByRole("textbox", { name: "Student phone" }).fill("1010000000");
    await form.getByRole("textbox", { name: "Parent phone" }).fill("1220009999");
    await form.getByRole("combobox", { name: "Level" }).click();
    await page.getByRole("option", { name: "Grade 11", exact: true }).click();
    await form.getByRole("radiogroup", { name: "Student type" }).getByText("Online only", { exact: true }).click();
    await expect(form.getByRole("radio", { name: "Online only" })).toBeChecked();
    await expect(form.getByRole("alert")).toHaveCount(0);
    await form.getByRole("button", { name: "Save student" }).click();
    const duplicate = "Another student this year already uses this student phone number.";
    await expect(form.getByRole("alert").filter({ hasText: "Couldn’t save the student" })).toContainText(duplicate);
    const phone = form.getByRole("textbox", { name: "Student phone" });
    await expect(phone).toHaveAttribute("aria-invalid", "true");
    // The field's own error, beside the form-level alert.
    await expect(form.getByRole("alert").filter({ hasText: duplicate, hasNotText: "Couldn’t save" })).toHaveText(duplicate);
    await expect(page).toHaveURL(`${STAFF}/${alpha.slug}/students/new`);

    await form.getByRole("textbox", { name: "Student phone" }).fill("1010009999");
    await form.getByRole("button", { name: "Save student" }).click();
    await expect(page).not.toHaveURL(`${STAFF}/${alpha.slug}/students/new`);
    await page.goto(`/${alpha.slug}/students?q=nour`);
    await expectStudents(page, ["Nour Samir"]);
    await expect(content(page).getByRole("row").filter({ hasText: "Nour Samir" })).toContainText("Grade 11");
  });
});

test.describe("assessments", () => {
  const rows = (page: Page) => content(page).getByRole("table").getByRole("rowgroup").nth(1).getByRole("row");

  test("type views and search narrow the list and link to each assessment", async ({ page }) => {
    await signIn(page, `/${alpha.slug}/assessments`);
    await expect(rows(page)).toHaveCount(3);
    await expect(content(page).getByRole("link", { name: "Algebra homework" })).toHaveAttribute(
      "href", `/${alpha.slug}/assignments/50000000-0000-4000-8000-000000000011`);
    await expect(content(page).getByRole("link", { name: "Midterm exam" })).toHaveAttribute(
      "href", `/${alpha.slug}/exams/50000000-0000-4000-8000-000000000013`);
    // Another academy's work never appears in this academy's list.
    await expect(page.getByText("Beta-only essay")).toHaveCount(0);

    const view = (name: string) => page.getByRole("radiogroup", { name: "Type" }).getByRole("radio", { name, exact: true });
    await view("Exams").click();
    await expect(view("Exams")).toBeChecked();
    await expect(rows(page)).toHaveCount(1);
    await expect(content(page).getByRole("link", { name: "Midterm exam" })).toBeVisible();

    await view("Assignments").click();
    await expect(rows(page)).toHaveCount(2);
    await expect(content(page).getByRole("link", { name: "Midterm exam" })).toHaveCount(0);

    await view("All").click();
    await content(page).getByRole("searchbox", { name: "Search assessments" }).fill("geometry");
    await expect(rows(page)).toHaveCount(1);
    await expect(content(page).getByRole("link", { name: "Geometry worksheet" })).toBeVisible();
  });

  test("a failed list read offers Retry and recovers", async ({ page, supabase, guard }) => {
    guard.allowStatus(500, /\/rest\/v1\/rpc\/list_assessments$/);
    supabase.fail("rpc:list_assessments");
    await signIn(page, `/${alpha.slug}/assessments`);
    await expect(content(page).getByText("Couldn’t load assessments", { exact: true })).toBeVisible();
    await expect(content(page).getByRole("table")).toHaveCount(0);
    supabase.reset();
    await content(page).getByRole("button", { name: "Retry" }).click();
    await expect(rows(page)).toHaveCount(3);
  });
});
