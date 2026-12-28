import { alpha, content, expect, signIn, STAFF, test } from "./harness";

const routes = [
  ["students", "Amira Hassan"],
  ["students?q=amira", "Amira Hassan"],
  ["students?q=omar", "Omar Khaled"],
  ["students?q=dina", "Dina Mostafa"],
  ["students?q=bassem", "Bassem Fawzy"],
  ["students?q=salma", "Salma Adel"],
  ["assessments", "Algebra homework"],
  ["assessments?type=all", "Geometry worksheet"],
  ["assessments?type=exams", "Midterm exam"],
  ["announcements", "No announcements yet"],
];
for (const [path, ready] of routes) {
  test(`operations route ${path} renders ${ready}`, async ({ page }) => {
    await signIn(page, `/${alpha.slug}/${path}`);
    await expect(
      content(page).getByText(ready, { exact: true }).first(),
    ).toBeVisible();
  });
}
for (const path of [
  "/",
  "/students",
  "/assessments",
  "/announcements",
  "/students/new",
  "/students?q=omar",
  "/students?q=dina",
  "/assessments?type=exams",
  "/assessments?type=assignments",
  "/assessments?search=geometry",
]) {
  test(`operations URL remains scoped for ${path}`, async ({ page }) => {
    await signIn(page, `/${alpha.slug}${path}`);
    const expectedPath = path === "/" ? "" : path;
    await expect(page).toHaveURL(`${STAFF}/${alpha.slug}${expectedPath}`);
    await expect(
      page.getByRole("button", { name: "Toggle Sidebar" }),
    ).toBeVisible();
  });
}
