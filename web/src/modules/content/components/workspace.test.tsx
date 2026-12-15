// @vitest-environment jsdom
import type { ReactNode } from "react";
import { afterEach, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { TooltipProvider } from "@/components/ui/tooltip";

const mocks = vi.hoisted(() => ({ loadWorkspace: vi.fn(), setLessonLabel: vi.fn(), changeLesson: vi.fn(), changeCurriculum: vi.fn(), setLessonArtwork: vi.fn() }));
vi.mock("../actions", () => ({ loadWorkspace: mocks.loadWorkspace, changeLesson: mocks.changeLesson, createLesson: vi.fn(), copyLesson: vi.fn(), saveLessonVersion: vi.fn() }));
vi.mock("../labels", () => ({ setLessonLabel: mocks.setLessonLabel }));
vi.mock("../curriculum-actions", () => ({ changeCurriculum: mocks.changeCurriculum, createScopedSection: vi.fn(), setLessonArtwork: mocks.setLessonArtwork }));
vi.mock("@/modules/auth", () => ({ AcademyGate: ({ children }: { children: (academy: object) => ReactNode }) => children({ id: "academy", role: "owner" }), useAcademyScope: () => () => true }));
vi.mock("@/modules/navigation", () => ({ useCanonicalHref: () => (href: string) => href }));
const push = vi.hoisted(() => vi.fn());
vi.mock("@/lib/navigation", () => ({ useRouter: () => ({ push }) }));
vi.mock("@/modules/labels", () => ({ canManageLabels: () => false, LabelManager: () => null, LabelOverflow: () => null, LabelFilter: () => null, labelsQueryKey: () => ["labels"], useLabels: () => ({ data: [] }) }));
vi.mock("../field-actions", async importActual => ({ ...await importActual<object>(), useLessonFields: () => ({ data: [] }), useLessonTypes: () => ({ data: [] }) }));
vi.mock("@/components/shared/header-actions", () => ({ HeaderActions: ({ children }: { children: ReactNode }) => children }));
vi.mock("@/components/shared/link", () => ({ default: ({ children }: { children: ReactNode }) => <span>{children}</span> }));
vi.mock("./menu", () => ({ LessonMenu: ({ children }: { children: ReactNode }) => children, LessonActions: ({ lesson, actions }: { lesson: object; actions: { onApplyLabel: (lesson: object, label: string, applied: boolean) => void; onAction: (lesson: object, action: string, opener: null) => void; onArtwork?: (lesson: object) => void } }) => <><button onClick={() => actions.onAction(lesson, "publish", null)}>Menu publish</button>{actions.onArtwork && <button onClick={() => actions.onArtwork!(lesson)}>Menu artwork</button>}<button onClick={() => actions.onApplyLabel(lesson, "label", true)}>Apply</button><button onClick={() => actions.onApplyLabel(lesson, "label", false)}>Remove</button></> }));
vi.mock("./sheet", () => ({ LessonSheet: () => null }));
vi.mock("./publication", () => ({ ScheduleLessonDialog: () => null }));
import { ContentWorkspacePage } from "./workspace";

const workspaceData = () => ({ years: [{ id: "year", start_year: 2026, closed_at: null }], levels: [], tracks: [], levelNames: { level: "Grade 1" }, manager: true, userId: "owner",
  programs: [{ id: "program", academic_year_id: "year", level_id: "level", track_id: null, original_track_name: null, curriculum_revision: 4 }], trackYearLabels: [], historicalTracks: [], labelIds: { lesson: [] as string[] }, schedules: {},
  lessons: [{ id: "lesson", program_id: "program", created_by: "owner", state: "draft", updated_at: "2026-01-01", draft: { title: "Lesson", description: "", items: [] } }],
  sections: [{ id: "unit", program_id: "program", name: "Unit 1", require_lesson_order: false, created_by: "owner", artwork: null as string | null, artwork_color: null as string | null }],
  placements: [{ program_id: "program", lesson_id: "lesson", section_id: null, parent_section_id: null, position: 0, optional_review: false },
    { program_id: "program", lesson_id: null, section_id: "unit", parent_section_id: null, position: 1, optional_review: false }] });

afterEach(() => { cleanup(); vi.clearAllMocks(); });
it("orders opposite label clicks and keeps the newer optimistic value after an older failure", async () => {
  globalThis.ResizeObserver ??= class { observe() {} unobserve() {} disconnect() {} };
  let first!: (value: unknown) => void, second!: (value: unknown) => void;
  mocks.setLessonLabel.mockReturnValueOnce(new Promise(resolve => { first = resolve; })).mockReturnValueOnce(new Promise(resolve => { second = resolve; }));
  const data = workspaceData();
  mocks.loadWorkspace.mockResolvedValue(data);
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: Infinity } } });
  render(<QueryClientProvider client={client}><TooltipProvider><ContentWorkspacePage /></TooltipProvider></QueryClientProvider>);
  await screen.findByText("Lesson");
  fireEvent.click(screen.getByText("Apply"));
  fireEvent.click(screen.getByText("Remove"));
  await waitFor(() => expect(mocks.setLessonLabel).toHaveBeenCalledTimes(1));
  expect(mocks.setLessonLabel.mock.calls[0][0].applied).toBe(true);
  await waitFor(() => expect((client.getQueryData(["content", "academy", "workspace"]) as typeof data).labelIds.lesson).toEqual([]));
  await act(async () => first({ ok: false, code: "failure", message: "Failed" }));
  await waitFor(() => expect(mocks.setLessonLabel).toHaveBeenCalledTimes(2));
  expect(mocks.setLessonLabel.mock.calls[1][0].applied).toBe(false);
  expect((client.getQueryData(["content", "academy", "workspace"]) as typeof data).labelIds.lesson).toEqual([]);
  await act(async () => second({ ok: true, labelIds: [] }));
});

it("does not roll a cleared and recreated workspace back from an old request", async () => {
  globalThis.ResizeObserver ??= class { observe() {} unobserve() {} disconnect() {} };
  let finish!: (value: unknown) => void;
  mocks.setLessonLabel.mockReturnValueOnce(new Promise(resolve => { finish = resolve; }));
  const data = workspaceData();
  mocks.loadWorkspace.mockResolvedValue(data);
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: Infinity } } });
  render(<QueryClientProvider client={client}><TooltipProvider><ContentWorkspacePage /></TooltipProvider></QueryClientProvider>);
  await screen.findByText("Lesson");
  fireEvent.click(screen.getByText("Apply"));
  await waitFor(() => expect(mocks.setLessonLabel).toHaveBeenCalledTimes(1));
  await act(async () => { client.clear(); client.setQueryData(["content", "academy", "workspace"], { ...data, labelIds: { lesson: ["label"] } }); });
  await act(async () => finish({ ok: false, code: "failure", message: "Failed" }));
  expect((client.getQueryData(["content", "academy", "workspace"]) as typeof data).labelIds.lesson).toEqual(["label"]);
});

it("asks before publishing from a card's menu", async () => {
  globalThis.ResizeObserver ??= class { observe() {} unobserve() {} disconnect() {} };
  mocks.loadWorkspace.mockResolvedValue(workspaceData());
  mocks.changeLesson.mockResolvedValue({ ok: true, value: undefined });
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: Infinity } } });
  render(<QueryClientProvider client={client}><TooltipProvider><ContentWorkspacePage /></TooltipProvider></QueryClientProvider>);
  fireEvent.click(await screen.findByText("Menu publish"));
  expect(await screen.findByRole("alertdialog", { name: "Publish this lesson?" })).toBeTruthy();
  expect(mocks.changeLesson).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole("button", { name: "Publish" }));
  await waitFor(() => expect(mocks.changeLesson).toHaveBeenCalledWith(expect.objectContaining({ lessonId: "lesson", action: "publish" })));
});

it("shows the program's tree and moves a selected lesson into the section below it with the keyboard, from the loaded revision", async () => {
  globalThis.ResizeObserver ??= class { observe() {} unobserve() {} disconnect() {} };
  const data = workspaceData();
  mocks.loadWorkspace.mockResolvedValue(data);
  let finish!: (value: unknown) => void;
  mocks.changeCurriculum.mockReturnValueOnce(new Promise(resolve => { finish = resolve; }));
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: Infinity } } });
  render(<QueryClientProvider client={client}><TooltipProvider><ContentWorkspacePage /></TooltipProvider></QueryClientProvider>);
  expect(await screen.findByRole("region", { name: "Grade 1" })).toBeTruthy();
  expect(screen.getByText("Unit 1")).toBeTruthy();
  const row = document.querySelector<HTMLElement>('[data-curriculum-row="lesson"]')!;
  fireEvent.focus(row);
  // The lesson is first at the root; Down places it after the section.
  fireEvent.keyDown(row, { key: "ArrowDown" });
  await waitFor(() => expect(mocks.changeCurriculum).toHaveBeenCalledWith({ kind: "move", academyId: "academy", programId: "program", revision: 4, itemKind: "lesson", itemId: "lesson", parentId: null, position: 1 }));
  const shown = client.getQueryData(["content", "academy", "workspace"]) as typeof data;
  expect(shown.placements.find(p => p.lesson_id === "lesson")?.position).toBe(1);
  await act(async () => finish({ ok: true, value: 5 }));
  // Once the queue drains, the authoritative tree reloads.
  await waitFor(() => expect(mocks.loadWorkspace).toHaveBeenCalledTimes(2));
});

it("restores and reloads the tree when someone else changed it first", async () => {
  globalThis.ResizeObserver ??= class { observe() {} unobserve() {} disconnect() {} };
  mocks.loadWorkspace.mockResolvedValue(workspaceData());
  mocks.changeCurriculum.mockResolvedValueOnce({ ok: false, message: "Someone changed this curriculum. It has been reloaded." });
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: Infinity } } });
  render(<QueryClientProvider client={client}><TooltipProvider><ContentWorkspacePage /></TooltipProvider></QueryClientProvider>);
  await screen.findByText("Unit 1");
  const row = document.querySelector<HTMLElement>('[data-curriculum-row="lesson"]')!;
  fireEvent.focus(row);
  fireEvent.keyDown(row, { key: "ArrowDown" });
  await waitFor(() => expect(mocks.loadWorkspace).toHaveBeenCalledTimes(2));
  expect((client.getQueryData(["content", "academy", "workspace"]) as ReturnType<typeof workspaceData>).placements.find(p => p.lesson_id === "lesson")?.position).toBe(0);
});

it("changes a section's artwork from its tile, from the loaded revision, and shows it at once", async () => {
  globalThis.ResizeObserver ??= class { observe() {} unobserve() {} disconnect() {} };
  const data = workspaceData();
  data.sections[0] = { ...data.sections[0], artwork: "physics/atom", artwork_color: "#2f6fe0" };
  mocks.loadWorkspace.mockResolvedValue(data);
  let finish!: (value: unknown) => void;
  mocks.changeCurriculum.mockReturnValueOnce(new Promise(resolve => { finish = resolve; }));
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: Infinity } } });
  render(<QueryClientProvider client={client}><TooltipProvider><ContentWorkspacePage /></TooltipProvider></QueryClientProvider>);
  fireEvent.click(await screen.findByRole("button", { name: "Artwork for Unit 1" }));
  // The picker opens on the current artwork's subject, in the section's color.
  const picker = await screen.findByRole("dialog");
  expect(within(picker).getByRole("radio", { name: "Atom" }).getAttribute("aria-checked")).toBe("true");
  fireEvent.click(within(picker).getByRole("radio", { name: "Circular motion" }));
  await waitFor(() => expect(mocks.changeCurriculum).toHaveBeenCalledWith({ kind: "artwork", academyId: "academy", programId: "program", revision: 4, sectionId: "unit", artwork: "physics/orbit", color: "#2f6fe0" }));
  expect((client.getQueryData(["content", "academy", "workspace"]) as typeof data).sections[0]).toMatchObject({ artwork: "physics/orbit", artwork_color: "#2f6fe0" });
  await act(async () => finish({ ok: true, value: 5 }));
});

it("clears a section's artwork and its color with None", async () => {
  globalThis.ResizeObserver ??= class { observe() {} unobserve() {} disconnect() {} };
  const data = workspaceData();
  data.sections[0] = { ...data.sections[0], artwork: "physics/atom", artwork_color: "#2f6fe0" };
  mocks.loadWorkspace.mockResolvedValue(data);
  mocks.changeCurriculum.mockResolvedValueOnce({ ok: true, value: 5 });
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: Infinity } } });
  render(<QueryClientProvider client={client}><TooltipProvider><ContentWorkspacePage /></TooltipProvider></QueryClientProvider>);
  fireEvent.click(await screen.findByRole("button", { name: "Artwork for Unit 1" }));
  fireEvent.click(within(await screen.findByRole("dialog")).getByRole("radio", { name: "None" }));
  await waitFor(() => expect(mocks.changeCurriculum).toHaveBeenCalledWith(expect.objectContaining({ kind: "artwork", sectionId: "unit", artwork: null, color: null })));
});

it("sends a lesson's artwork change to the editor and shows only a lesson's own artwork in the tree", async () => {
  globalThis.ResizeObserver ??= class { observe() {} unobserve() {} disconnect() {} };
  const data = workspaceData();
  data.sections[0] = { ...data.sections[0], artwork: "physics/atom", artwork_color: "#2f6fe0" };
  mocks.loadWorkspace.mockResolvedValue(data);
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: Infinity } } });
  render(<QueryClientProvider client={client}><TooltipProvider><ContentWorkspacePage /></TooltipProvider></QueryClientProvider>);
  fireEvent.click(await screen.findByText("Menu artwork"));
  expect(push).toHaveBeenCalledWith("/app/content/lesson?artwork=1");
  // The lesson follows the section, which the tree does not show; no picker opens here.
  expect(document.querySelectorAll('[data-curriculum-row="lesson"] img').length).toBe(0);
  expect(screen.queryByRole("dialog")).toBeNull();
});
