import { alpha, expect, signIn, test } from "./harness";

for (const width of [1440]) {
  test(`announcement composer preserves content across audience, preview and schedule changes at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 820 });
    await signIn(page, `/${alpha.slug}/announcements`);
    await page.getByRole("button", { name: "New", exact: true }).click();
    const composer = page.getByRole("dialog", { name: "New announcement" });
    const audience = composer.getByRole("combobox", { name: "Audience" });
    await audience.click();
    await page.getByRole("option", { name: /Physics B/ }).click();
    await composer.getByLabel("Title").click();
    // Chosen audiences are chips inside the field, with no count line.
    await expect(composer.getByText("Physics B")).toBeVisible();
    await expect(composer.getByText(/parent reports/)).toHaveCount(0);
    await composer.getByLabel("Title").fill("Room change for today");
    await composer.getByLabel("Message").fill("Today's Physics class moves to Room 4.\n\nBring your workbook.");
    const footer = composer.getByRole("button", { name: "Publish" });
    const schedule = composer.getByRole("button", { name: "Schedule" });
    await expect(schedule).toBeInViewport();
    expect((await schedule.boundingBox())?.y).toEqual((await footer.boundingBox())?.y);
    await audience.click();
    await page.getByRole("option", { name: /All staff/ }).click();
    await expect(composer.getByText("All staff")).toBeVisible();
    await expect(composer.getByText("Physics B")).toHaveCount(0);
    await composer.getByRole("button", { name: "Preview" }).click();
    await expect(composer.getByRole("heading", { name: "Room change for today" })).toBeVisible();
    await composer.getByRole("button", { name: "Preview" }).click();
    await schedule.click();
    await expect(composer.getByLabel("Publish time")).toBeInViewport();
    await composer.getByRole("button", { name: "Back" }).click();
    await expect(composer.getByLabel("Title")).toHaveValue("Room change for today");
    await composer.getByRole("button", { name: "Publish" }).click();
    await expect(page.getByRole("alertdialog")).toContainText("Publish to 2 staff?");
  });
}

test("a composer opened for a session attaches the session and preselects its group", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await signIn(page, `/${alpha.slug}/announcements?compose=1&session=30000000-0000-4000-8000-000000000001`);
  const composer = page.getByRole("dialog", { name: "New announcement" });
  await expect(composer.getByText("Physics B", { exact: true })).toBeVisible();
  await expect(composer.getByText("Physics", { exact: true })).toBeVisible();
  await composer.screenshot({ path: "/tmp/wa-shots/attach.png" });
  await composer.getByRole("button", { name: "Remove Physics" }).click();
  await expect(composer.getByText("Physics", { exact: true })).toHaveCount(0);
});

test("an attached unpublished lesson can hold the announcement until it publishes", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await signIn(page, `/${alpha.slug}/announcements`);
  await page.getByRole("button", { name: "New", exact: true }).click();
  const composer = page.getByRole("dialog", { name: "New announcement" });
  await composer.getByRole("combobox", { name: "Audience" }).click();
  await page.getByRole("option", { name: /Physics B/ }).click();
  await composer.getByLabel("Title").fill("New lesson");
  await composer.getByLabel("Message").fill("Waves and sound is ready.");
  await composer.getByRole("button", { name: "Attach record" }).click();
  await page.getByRole("option", { name: /Waves and sound/ }).click();
  await expect(composer.getByText("Waves and sound", { exact: true })).toBeVisible();
  await expect(composer.getByRole("button", { name: "Schedule" })).toBeVisible();
  await composer.getByRole("combobox", { name: /When to publish/ }).click();
  await page.getByRole("option", { name: "On publish" }).click();
  await expect(composer.getByRole("button", { name: "Schedule" })).toHaveCount(0);
  await expect(composer.getByRole("button", { name: "Publish" })).toHaveCount(0);
  await expect(composer.getByRole("button", { name: "Save draft" })).toHaveCount(1);
  await composer.screenshot({ path: "/tmp/wa-shots/hold.png" });
  await composer.getByRole("combobox", { name: /When to publish/ }).click();
  await page.getByRole("option", { name: "Now" }).click();
  await expect(composer.getByRole("button", { name: "Publish" })).toBeVisible();
  // One attachment: the paperclip returns once the record is removed.
  await expect(composer.getByRole("button", { name: "Attach record" })).toHaveCount(0);
  await composer.getByRole("button", { name: "Remove Waves and sound" }).click();
  await composer.getByRole("button", { name: "Attach record" }).click();
  await page.getByRole("option", { name: /Physics B weekly/ }).click();
  await expect(composer.getByRole("combobox", { name: /When to publish/ })).toHaveCount(0);
  await composer.screenshot({ path: "/tmp/wa-shots/records.png" });
});

test("published announcements fill three bento columns on a wide screen", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 1000 });
  await signIn(page, `/${alpha.slug}/announcements`);
  await page.getByRole("searchbox", { name: "Search announcements" }).fill("bento");
  const headings = ["Room change", "Exam week", "Parent meeting", "Library hours"].map((name) => page.getByRole("heading", { name }));
  await expect(headings[0]).toBeVisible();
  const [a, b, c, d] = await Promise.all(headings.map((heading) => heading.boundingBox()));
  // The first three sit side by side in three lanes on the same top line.
  expect(a!.x).toBeLessThan(b!.x);
  expect(b!.x).toBeLessThan(c!.x);
  expect(Math.abs(c!.y - a!.y)).toBeLessThan(4);
  // The fourth stacks into one of those lanes rather than starting a shared row.
  expect([a!.x, b!.x, c!.x]).toContain(d!.x);
  expect(d!.y).toBeGreaterThan(a!.y);
  await page.screenshot({ path: "/tmp/wa-shots/bento.png" });
});
