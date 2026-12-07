// @vitest-environment jsdom
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { LearningLesson } from "../access/types";
const mocks = vi.hoisted(() => ({ loadLearningLesson: vi.fn(), redeemLessonCode: vi.fn(), extendMyLessonAccess: vi.fn(), auth: vi.fn() }));
vi.mock("../access/actions", () => mocks);
vi.mock("@/modules/auth", () => ({ useAuth: mocks.auth }));
vi.mock("./material", () => ({
  StudentMaterial: () => <button>Open protected material</button>,
  StudentMaterialViewer: ({ itemId }: { itemId: string }) => <div aria-label="Playback">{itemId}</div>,
}));
import { StudentLearningLesson } from "./lesson";
vi.mock("@/components/shared/link", () => ({ default: ({ href, children, ...props }: { href: string; children: React.ReactNode }) => <a href={href} {...props}>{children}</a> }));
vi.mock("@/lib/navigation", () => ({ usePathname: () => "/learn/lessons/lesson" }));
const userId = "student", academyId = "academy";
function lesson(): LearningLesson { return { id: "lesson", title: "Revision lesson", description: "", accessDays: 7, extensionAvailable: true, prerequisites: [], prerequisitesMet: true, couponType: null,
  access: { status: "locked", expiresAt: null, grantId: null }, items: [{ id: "material", kind: "document", title: "Notes", available: false, assessmentKind: null }] }; }
function open(initial = lesson(), place?: import("../access/types").LessonPlace) {
  mocks.loadLearningLesson.mockResolvedValue({ ok: true, value: { userId, lesson: initial } });
  const cache = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(<QueryClientProvider client={cache}><StudentLearningLesson academyId={academyId} academySlug="academy" userId={userId} initial={initial} place={place} /></QueryClientProvider>);
}
beforeEach(() => { vi.clearAllMocks(); mocks.auth.mockReturnValue({ user: { id: userId }, loading: false }); });
afterEach(cleanup);
it("shows acknowledged lesson completion and material completion independently of access", async () => {
  const initial = lesson();
  initial.items.push({ id: "video", kind: "explanation", title: "Lesson video", available: false, assessmentKind: null });
  initial.progress = { completed: 1, total: 2, items: [{ itemId: "video", completed: true, watchedSeconds: 90, durationSeconds: 100, positionSeconds: 95 }] };
  open(initial);
  expect(await screen.findByText("1 of 2 completed")).toBeTruthy();
  expect(screen.getByText("Completed")).toBeTruthy();
  expect(screen.getByRole("progressbar", { name: "Lesson completion" }).getAttribute("aria-valuenow")).toBe("50");
  expect(screen.queryByRole("button", { name: "Open protected material" })).toBeNull();
});
it.each(["locked", "revoked"] as const)("locks assignment links when lesson access is %s, even with stale available metadata", async status => {
  const initial = lesson(); initial.access.status = status;
  initial.items = [{ id: "assignment", kind: "assessment", title: "Homework", available: true, assessmentKind: "assignment", assessmentId: "homework" }];
  open(initial);
  expect(await screen.findByText("Homework")).toBeTruthy();
  expect(screen.queryByRole("link", { name: "Open assignment" })).toBeNull();
  expect(screen.queryByRole("button", { name: "Open protected material" })).toBeNull();
  expect(screen.getAllByText("Locked").length).toBeGreaterThan(0);
});
it.each(["active", "expired"] as const)("opens available assignments with %s lesson access", async status => {
  const initial = lesson(); initial.access.status = status;
  initial.items = [{ id: "assignment", kind: "assessment", title: "Homework", available: true, assessmentKind: "assignment", assessmentId: "homework" }];
  open(initial);
  expect((await screen.findByRole("link", { name: "Open assignment" })).getAttribute("href")).toContain("assignments/homework");
});
it("does not link an unavailable assignment even with active lesson access", async () => {
  const initial = lesson(); initial.access.status = "active";
  initial.items = [{ id: "assignment", kind: "assessment", title: "Homework", available: false, assessmentKind: "assignment", assessmentId: "homework" }];
  open(initial);
  expect(await screen.findByText("Unavailable")).toBeTruthy();
  expect(screen.queryByRole("link", { name: "Open assignment" })).toBeNull();
});
it("shows unmet requirements and disables coupon redemption and self-extension", async () => {
  const initial = lesson(); initial.prerequisitesMet = false;
  initial.prerequisites = [{ lessonId: "previous", assessmentId: "homework", kind: "assignment", lessonTitle: "Previous lesson", title: "Homework", submitted: false }];
  initial.access = { status: "expired", expiresAt: "2026-10-20T12:00:00Z", grantId: "grant" };
  open(initial);
  expect(await screen.findByRole("link", { name: "Previous lesson · Homework" })).toBeTruthy();
  expect((screen.getByLabelText("Coupon") as HTMLInputElement).disabled).toBe(true);
  expect((screen.getByRole("button", { name: "Redeem coupon" }) as HTMLButtonElement).disabled).toBe(true);
  expect((screen.getByRole("button", { name: "Use 48-hour extension" }) as HTMLButtonElement).disabled).toBe(true);
  expect(mocks.redeemLessonCode).not.toHaveBeenCalled();
});
it("keeps already-authorized material available when prerequisites subsequently change", async () => {
  const initial = lesson(); initial.prerequisitesMet = false;
  initial.access = { status: "active", expiresAt: "2026-11-20T12:00:00Z", grantId: "grant" };
  initial.items[0].available = true;
  open(initial);
  expect(await screen.findByRole("button", { name: "Open protected material" })).toBeTruthy();
});
it("shows missing activation separately from an already submitted assessment", async () => {
  const initial = lesson(); initial.prerequisitesMet = false;
  initial.prerequisites = [
    { lessonId: "previous", assessmentId: null, kind: "access", lessonTitle: "Fundamentals", title: "Previously unlocked", submitted: false },
    { lessonId: "previous", assessmentId: "homework", kind: "assignment", lessonTitle: "Fundamentals", title: "Homework", submitted: true },
  ];
  open(initial);
  expect(await screen.findByRole("link", { name: "Fundamentals · Previously unlocked" })).toBeTruthy();
  expect(screen.getByText("Submitted")).toBeTruthy();
  expect(screen.getByText("Required")).toBeTruthy();
  expect((screen.getByRole("button", { name: "Redeem coupon" }) as HTMLButtonElement).disabled).toBe(true);
});
it("keeps locked document metadata visible without opening protected material or offering an initial extension", async () => {
  open(); await screen.findByText("Notes");
  expect(screen.queryByRole("button", { name: "Open protected material" })).toBeNull();
  expect(screen.queryByRole("button", { name: "Use 48-hour extension" })).toBeNull();
});
it("retains the code and request identity when redemption must be retried", async () => {
  mocks.redeemLessonCode.mockResolvedValue({ ok: false, message: "Please retry." }); open();
  fireEvent.change(await screen.findByLabelText("Coupon"), { target: { value: "AB7K-9M3R" } });
  fireEvent.click(screen.getByRole("button", { name: "Redeem coupon" }));
  await screen.findByRole("alert");
  fireEvent.click(screen.getByRole("button", { name: "Redeem coupon" }));
  await waitFor(() => expect(mocks.redeemLessonCode).toHaveBeenCalledTimes(2));
  expect(mocks.redeemLessonCode.mock.calls[0][0]).toEqual(mocks.redeemLessonCode.mock.calls[1][0]);
  expect(mocks.redeemLessonCode.mock.calls[0][0].code).toBe("AB7K9M3R");
  expect((screen.getByLabelText("Coupon") as HTMLInputElement).value).toContain("AB7K");
});
it("offers the annual extension only on expired access while the allowance remains", async () => {
  const initial = lesson(); initial.access = { status: "expired", expiresAt: "2026-10-20T12:00:00Z", grantId: "grant" }; open(initial);
  const trigger = await screen.findByRole("button", { name: "Use 48-hour extension" });
  expect(screen.getByText("1 of 1 left this academic year")).toBeTruthy();
  fireEvent.click(trigger);
  const dialog = screen.getByRole("alertdialog", { name: "Use your only extension?" });
  expect(dialog.textContent).toContain("1 → 0");
  expect(mocks.extendMyLessonAccess).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
  expect(screen.queryByRole("alertdialog")).toBeNull();
  expect(mocks.extendMyLessonAccess).not.toHaveBeenCalled();
});

it("shows a spent allowance as status while keeping coupon renewal available", async () => {
  const initial = lesson();
  initial.extensionAvailable = false;
  initial.access = { status: "expired", expiresAt: "2026-10-20T12:00:00Z", grantId: "grant" };
  open(initial);
  expect(await screen.findByText("0 of 1 left this academic year")).toBeTruthy();
  expect(screen.queryByRole("button", { name: "Use 48-hour extension" })).toBeNull();
  fireEvent.change(screen.getByLabelText("Coupon"), { target: { value: "AB7K-9M3R" } });
  expect((screen.getByRole("button", { name: "Redeem coupon" }) as HTMLButtonElement).disabled).toBe(false);
});
it("does not show another account's cached learning lesson", () => {
  mocks.auth.mockReturnValue({ user: { id: "different-student" }, loading: false }); open();
  expect(screen.queryByText("Revision lesson")).toBeNull();
  expect(screen.queryByLabelText("Coupon")).toBeNull();
  expect(mocks.loadLearningLesson).not.toHaveBeenCalled();
});

it("resumes the unfinished video and lets the student switch lessons or return to the overview", async () => {
  const initial = lesson();
  initial.access = { status: "active", expiresAt: "2026-11-20T12:00:00Z", grantId: "grant" };
  initial.items = [
    { id: "first", kind: "explanation", title: "First video", available: true, assessmentKind: null },
    { id: "partial", kind: "explanation", title: "Unfinished video", available: true, assessmentKind: null },
    { id: "locked", kind: "explanation", title: "Unavailable video", available: false, assessmentKind: null },
  ];
  initial.progress = { completed: 0, total: 3, items: [{ itemId: "partial", completed: false, positionSeconds: 45, watchedSeconds: 45, durationSeconds: 120 }] };
  open(initial);
  expect(screen.queryByLabelText("Playback")).toBeNull();
  fireEvent.click(await screen.findByRole("button", { name: "Resume lesson" }));
  expect(screen.getByLabelText("Playback").textContent).toBe("partial");
  expect(document.activeElement).toBe(screen.getByRole("heading", { name: "Unfinished video" }));
  expect(screen.queryByRole("button", { name: "Unavailable video" })).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: "First video" }));
  expect(screen.getByLabelText("Playback").textContent).toBe("first");
  fireEvent.click(screen.getByRole("button", { name: "Course overview" }));
  expect(screen.queryByLabelText("Playback")).toBeNull();
  expect(document.activeElement).toBe(screen.getByRole("heading", { name: initial.title }));
});

it("clears coupon input and errors when navigating between lessons", async () => {
  const first = lesson(), second = { ...lesson(), id: "second", title: "Next lesson" };
  mocks.loadLearningLesson.mockImplementation(async ({ lessonId }) => ({ ok: true, value: { userId, lesson: lessonId === first.id ? first : second } }));
  mocks.redeemLessonCode.mockResolvedValue({ ok: false, message: "This coupon is not available." });
  const cache = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const view = (initial: LearningLesson) => <QueryClientProvider client={cache}><StudentLearningLesson academyId={academyId} academySlug="academy" userId={userId} initial={initial} /></QueryClientProvider>;
  const { rerender } = render(view(first));
  fireEvent.change(await screen.findByLabelText("Coupon"), { target: { value: "AB7K-9M3R" } });
  fireEvent.click(screen.getByRole("button", { name: "Redeem coupon" }));
  await screen.findByText("This coupon is not available.");
  rerender(view(second));
  expect(await screen.findByRole("heading", { name: "Next lesson" })).toBeTruthy();
  expect((screen.getByLabelText("Coupon") as HTMLInputElement).value).toBe("");
  expect(screen.queryByText("This coupon is not available.")).toBeNull();
  expect((screen.getByRole("button", { name: "Redeem coupon" }) as HTMLButtonElement).disabled).toBe(true);
  cache.clear();
});

it("does not carry an in-flight redemption notice into another lesson", async () => {
  const first = lesson(), second = { ...lesson(), id: "second", title: "Next lesson" };
  mocks.loadLearningLesson.mockImplementation(async ({ lessonId }) => ({ ok: true, value: { userId, lesson: lessonId === first.id ? first : second } }));
  let complete!: (value: unknown) => void;
  mocks.redeemLessonCode.mockReturnValue(new Promise(resolve => { complete = resolve; }));
  const cache = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const view = (initial: LearningLesson) => <QueryClientProvider client={cache}><StudentLearningLesson academyId={academyId} academySlug="academy" userId={userId} initial={initial} /></QueryClientProvider>;
  const { rerender } = render(view(first));
  fireEvent.change(await screen.findByLabelText("Coupon"), { target: { value: "AB7K-9M3R" } });
  fireEvent.click(screen.getByRole("button", { name: "Redeem coupon" }));
  await waitFor(() => expect(mocks.redeemLessonCode).toHaveBeenCalledTimes(1));
  rerender(view(second));
  complete({ ok: true, value: { expiresAt: "2026-11-20T12:00:00Z" } });
  await screen.findByRole("heading", { name: "Next lesson" });
  expect(screen.queryByText(/Access granted until/)).toBeNull();
  expect((screen.getByLabelText("Coupon") as HTMLInputElement).disabled).toBe(false);
  cache.clear();
});
it("shows the curriculum path, an actionable earlier blocker and the next lesson in authored order", async () => {
  open(lesson(), { path: [{ id: "u", name: "Unit 1" }, { id: "p", name: "Part A" }], blocker: { lessonId: "earlier", title: "Fractions" }, next: { id: "after", title: "Ratios" } });
  expect(await screen.findByText("Unit 1 / Part A")).toBeTruthy();
  expect(screen.getByRole("link", { name: "Fractions" }).getAttribute("href")).toContain("lessons/earlier");
  expect(screen.getByRole("link", { name: /Next: Ratios/ }).getAttribute("href")).toContain("lessons/after");
});
it("keeps a hidden blocker generic and returns to the remembered list view", async () => {
  sessionStorage.setItem(`edra:student-list:lessons:${userId}`, "show=all&q=ratio");
  open(lesson(), { path: [], blocker: {}, next: null });
  expect(await screen.findByText("Finish the earlier lessons first")).toBeTruthy();
  expect(screen.getByRole("link", { name: "My lessons" }).getAttribute("href")).toBe("/lessons?show=all&q=ratio");
  expect(screen.queryByRole("navigation", { name: "Next lesson" })).toBeNull();
  sessionStorage.clear();
});
it("holds back explanation videos behind a required-order blocker while documents and assessments stay open", async () => {
  const initial = lesson(); initial.access = { status: "active", expiresAt: "2030-01-01T00:00:00Z", grantId: "grant" };
  initial.items = [{ id: "video", kind: "explanation", title: "Lesson video", available: true, assessmentKind: null },
    { id: "notes", kind: "document", title: "Notes", available: true, assessmentKind: null },
    { id: "assignment", kind: "assessment", title: "Homework", available: true, assessmentKind: "assignment", assessmentId: "homework" }];
  open(initial, { path: [], blocker: { lessonId: "earlier", title: "Fractions" }, next: null });
  expect(await screen.findByText("Lesson video")).toBeTruthy();
  expect(screen.queryByRole("button", { name: "Lesson video" })).toBeNull();
  expect(screen.queryByRole("button", { name: /Start lesson|Resume lesson/ })).toBeNull();
  expect(screen.getByRole("button", { name: "Open protected material" })).toBeTruthy();
  expect(screen.getByRole("link", { name: "Open assignment" })).toBeTruthy();
});
