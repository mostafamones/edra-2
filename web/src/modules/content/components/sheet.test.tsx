// @vitest-environment jsdom
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { createMemoryHistory, createRootRoute, createRoute, createRouter, Outlet, RouterProvider } from "@tanstack/react-router";
import { SheetStackProvider } from "@/components/shared/sheet-stack";
import { TooltipProvider } from "@/components/ui/tooltip";
import type { ContentDetail } from "../data";
import type { LessonSheetTab } from "./menu";

const actions = vi.hoisted(() => ({ loadLesson: vi.fn(), loadLessonPanels: vi.fn(), saveLesson: vi.fn(), saveLessonVersion: vi.fn(), changeLesson: vi.fn() }));
vi.mock("../actions", () => actions);
vi.mock("../media-actions", () => ({ refreshVideo: vi.fn() }));
vi.mock("@/modules/auth/components/provider", () => ({ useAuth: () => ({ activeAcademy: { id: "academy" }, user: { id: "author" } }) }));
// Routed tests use canonical slug hrefs; under a router, `/app/...` would be a legacy document navigation.
const canonical = vi.hoisted(() => ({ prefix: "/app/" }));
vi.mock("@/modules/navigation", () => ({ useCanonicalHref: () => (href: string) => href.replace(/^\/app\//, canonical.prefix) }));
vi.mock("./preview", () => ({ MaterialPreview: () => <button>Preview</button>, ACTION: "" }));
vi.mock("../progress/staff", () => ({ loadStaffLessonLearning: vi.fn() }));
vi.mock("../requirements/editor", () => ({ LessonRequirements: () => null }));

import { LessonSheet } from "./sheet";

const item = { id: "11111111-1111-4111-8111-111111111111", kind: "explanation", title: "Lesson one", assetId: "22222222-2222-4222-8222-222222222222" };
function detail(overrides: Partial<ContentDetail> = {}): ContentDetail {
  return {
    lesson: { id: "lesson", created_by: "author", version: 5, state: "draft", published_revision: 0, draft: { title: "Revision", description: "", accessDays: 7, items: [item] } },
    program: { academic_years: { start_year: 2026, closed_at: null } }, programLabel: "First Secondary",
    assets: [{ id: item.assetId, kind: "video", status: "ready" }], feedback: [], revisions: [], labelIds: [], userId: "author", manager: false, ...overrides,
  } as unknown as ContentDetail;
}
const onClose = vi.fn(), onArchive = vi.fn();
function open(data: ContentDetail, tab: LessonSheetTab = "edit") {
  actions.loadLesson.mockResolvedValue(data);
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(<QueryClientProvider client={client}><TooltipProvider><LessonSheet academyId="academy" lessonId="lesson" tab={tab} opener={null} onClose={onClose} onArchive={onArchive} /></TooltipProvider></QueryClientProvider>);
}

beforeEach(() => {
  vi.clearAllMocks();
  globalThis.ResizeObserver ??= class { observe() {} unobserve() {} disconnect() {} };
  actions.saveLesson.mockResolvedValue({ ok: true, value: undefined });
  actions.saveLessonVersion.mockResolvedValue({ ok: true, value: undefined });
  actions.changeLesson.mockResolvedValue({ ok: true, value: undefined });
  actions.loadLessonPanels.mockResolvedValue({ history: { ok: true, value: { drafts: [], revisions: [] } } });
});
afterEach(() => { cleanup(); canonical.prefix = "/app/"; });

it("saves pending settings on close, then closes", async () => {
  open(detail());
  fireEvent.change(await screen.findByLabelText("Title"), { target: { value: "Renamed" } });
  fireEvent.click(screen.getByRole("button", { name: "Close" }));
  await waitFor(() => expect(onClose).toHaveBeenCalled());
  expect(actions.saveLesson).toHaveBeenCalledWith(expect.objectContaining({ version: 5, document: expect.objectContaining({ title: "Renamed" }) }));
});

it("keeps the sheet open and asks before dropping a draft that can't be saved", async () => {
  open(detail());
  fireEvent.change(await screen.findByLabelText("Title"), { target: { value: " " } });
  fireEvent.click(screen.getByRole("button", { name: "Close" }));
  expect(await screen.findByRole("alertdialog")).toBeTruthy();
  expect(onClose).not.toHaveBeenCalled();
  expect(actions.saveLesson).not.toHaveBeenCalled();
});

it("shows read-only settings without saving when the year is closed", async () => {
  open(detail({ program: { academic_years: { start_year: 2026, closed_at: "2026-06-01" } } } as Partial<ContentDetail>));
  expect((await screen.findByLabelText("Title") as HTMLInputElement).disabled).toBe(true);
  expect(screen.queryByRole("button", { name: "Archive lesson" })).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: "Close" }));
  await waitFor(() => expect(onClose).toHaveBeenCalled());
  expect(actions.saveLesson).not.toHaveBeenCalled();
});

it("hands archiving to the library for a manager", async () => {
  const data = detail({ manager: true });
  open(data);
  fireEvent.click(await screen.findByRole("button", { name: "Archive lesson" }));
  expect(onArchive).toHaveBeenCalledWith(data.lesson);
});

it("shows material without any way to edit it", async () => {
  open(detail(), "overview");
  const title = await screen.findByLabelText("Material title") as HTMLInputElement;
  expect(title.value).toBe("Lesson one");
  expect(title.disabled).toBe(true);
  expect(title.closest("[draggable]")).toBeNull();
  expect(screen.getByRole("button", { name: "Preview" })).toBeTruthy();
});

it("loads history only from its tab", async () => {
  open(detail());
  await screen.findByLabelText("Title");
  expect(actions.loadLessonPanels).not.toHaveBeenCalled();
  fireEvent.mouseDown(screen.getByRole("tab", { name: "History" }));
  await waitFor(() => expect(actions.loadLessonPanels).toHaveBeenCalledWith("academy", "lesson"));
  expect(await screen.findByText("No history yet.")).toBeTruthy();
});

const draftHistory = (document: unknown) => actions.loadLessonPanels.mockResolvedValue({ history: { ok: true, value: { drafts: [{ kind: "created", document, at: "2026-10-01T00:00:00Z", by: { id: "author", name: "Mona" } }], revisions: [] } } });

it("offers saving a version from History until the lesson is first published", async () => {
  draftHistory(detail().lesson.draft);
  open(detail({ manager: true }), "history");
  fireEvent.click(await screen.findByRole("button", { name: "Save version" }));
  await waitFor(() => expect(actions.saveLessonVersion).toHaveBeenCalledWith({ academyId: "academy", lessonId: "lesson", version: 5 }));
  expect(screen.queryByRole("button", { name: "Publish" })).toBeNull();
});

it("offers publishing edits from History once the lesson is published", async () => {
  draftHistory(detail().lesson.draft);
  const base = detail({ manager: true });
  open({ ...base, lesson: { ...base.lesson, state: "published", published_revision: 1 }, revisions: [{ revision: 1, document: { ...base.lesson.draft, title: "Live" } }] } as unknown as ContentDetail, "history");
  fireEvent.click(await screen.findByRole("button", { name: "Publish" }));
  await waitFor(() => expect(actions.changeLesson).toHaveBeenCalledWith({ academyId: "academy", lessonId: "lesson", version: 5, action: "publish" }));
  // Edits to a published lesson can still be kept as a version for a schedule.
  expect(screen.getByRole("button", { name: "Save version" })).toBeTruthy();
});

it("slides a tab in from the side it sits on", async () => {
  open(detail(), "edit");
  await screen.findByRole("tabpanel", { name: "Edit" });
  fireEvent.mouseDown(screen.getByRole("tab", { name: "History" }));
  expect(screen.getByRole("tabpanel", { name: "History" }).className).toContain("slide-in-from-right-8");
  fireEvent.mouseDown(screen.getByRole("tab", { name: "Overview" }));
  expect(screen.getByRole("tabpanel", { name: "Overview" }).className).toContain("slide-in-from-left-8");
});

/** The sheet as the staff portal shows it: under the sheet stack on a real route, beside its full page and another one. */
async function openRouted(data: ContentDetail, at: string, tab: LessonSheetTab = "edit") {
  actions.loadLesson.mockResolvedValue(data);
  canonical.prefix = "/magd/";
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const root = createRootRoute({ component: () => <QueryClientProvider client={client}><TooltipProvider><SheetStackProvider render={() => null}><Outlet /></SheetStackProvider></TooltipProvider></QueryClientProvider> });
  const sheet = () => <LessonSheet academyId="academy" lessonId="lesson" tab={tab} opener={null} onClose={onClose} />;
  const routeTree = root.addChildren([
    createRoute({ getParentRoute: () => root, path: "/magd/content", component: () => <><p>Library</p>{sheet()}</> }),
    createRoute({ getParentRoute: () => root, path: "/magd/content/lesson", component: () => <><p>Lesson page</p>{sheet()}</> }),
    createRoute({ getParentRoute: () => root, path: "/magd/students", component: () => <p>Students</p> }),
  ]);
  const router = createRouter({ routeTree, history: createMemoryHistory({ initialEntries: [at] }) });
  render(<RouterProvider router={router} />);
  await screen.findByLabelText("Title");
  return router;
}

it("asks before an in-app route change drops a draft that can't be saved, and keeps it on Keep editing", async () => {
  const router = await openRouted(detail(), "/magd/content");
  fireEvent.change(screen.getByLabelText("Title"), { target: { value: " " } });
  act(() => void router.history.push("/magd/students"));
  fireEvent.click(await screen.findByRole("button", { name: "Keep editing" }));
  await waitFor(() => expect(screen.queryByRole("alertdialog")).toBeNull());
  expect(router.state.location.pathname).toBe("/magd/content");
  expect((screen.getByLabelText("Title") as HTMLInputElement).value).toBe(" ");

  act(() => void router.history.push("/magd/students"));
  fireEvent.click(await screen.findByRole("button", { name: "Discard unsaved changes" }));
  expect(await screen.findByText("Students")).toBeTruthy();
  expect(actions.saveLesson).not.toHaveBeenCalled();
});

it("saves a pending draft before Open goes to the full page", async () => {
  const router = await openRouted(detail(), "/magd/content");
  fireEvent.change(screen.getByLabelText("Title"), { target: { value: "Renamed" } });
  fireEvent.mouseDown(screen.getByRole("tab", { name: "Overview" }));
  fireEvent.click(await screen.findByRole("link", { name: "Open" }));
  expect(await screen.findByText("Lesson page")).toBeTruthy();
  expect(router.state.location.pathname).toBe("/magd/content/lesson");
  expect(actions.saveLesson).toHaveBeenCalledWith(expect.objectContaining({ document: expect.objectContaining({ title: "Renamed" }) }));
  expect(screen.queryByRole("alertdialog")).toBeNull();
});

it("closes on Open when its full page is already showing, once the draft is saved", async () => {
  await openRouted(detail(), "/magd/content/lesson", "overview");
  fireEvent.click(await screen.findByRole("link", { name: "Open" }));
  await waitFor(() => expect(onClose).toHaveBeenCalled());
  expect(screen.getByText("Lesson page")).toBeTruthy();
});
