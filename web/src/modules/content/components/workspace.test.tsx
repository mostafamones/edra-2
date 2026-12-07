// @vitest-environment jsdom
import type { ReactNode } from "react";
import { afterEach, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { TooltipProvider } from "@/components/ui/tooltip";

const mocks = vi.hoisted(() => ({ loadWorkspace: vi.fn(), setLessonLabel: vi.fn(), changeLesson: vi.fn() }));
vi.mock("../actions", () => ({ loadWorkspace: mocks.loadWorkspace, changeLesson: mocks.changeLesson, createLesson: vi.fn(), copyLesson: vi.fn(), saveLessonVersion: vi.fn() }));
vi.mock("../labels", () => ({ setLessonLabel: mocks.setLessonLabel }));
vi.mock("@/modules/auth", () => ({ AcademyGate: ({ children }: { children: (academy: object) => ReactNode }) => children({ id: "academy", role: "owner" }), useAcademyScope: () => () => true }));
vi.mock("@/modules/navigation", () => ({ useCanonicalHref: () => (href: string) => href }));
vi.mock("@/lib/navigation", () => ({ useRouter: () => ({ push: vi.fn() }) }));
vi.mock("@/modules/labels", () => ({ canManageLabels: () => false, LabelManager: () => null, LabelOverflow: () => null, labelsQueryKey: () => ["labels"], useLabels: () => ({ data: [] }) }));
vi.mock("../field-actions", async importActual => ({ ...await importActual<object>(), useLessonFields: () => ({ data: [] }), useLessonTypes: () => ({ data: [] }) }));
vi.mock("@/components/shared/header-actions", () => ({ HeaderActions: ({ children }: { children: ReactNode }) => children }));
vi.mock("@/components/shared/link", () => ({ default: ({ children }: { children: ReactNode }) => <span>{children}</span> }));
vi.mock("./menu", () => ({ LessonMenu: ({ children }: { children: ReactNode }) => children, LessonActions: ({ lesson, actions }: { lesson: object; actions: { onApplyLabel: (lesson: object, label: string, applied: boolean) => void; onAction: (lesson: object, action: string, opener: null) => void } }) => <><button onClick={() => actions.onAction(lesson, "publish", null)}>Menu publish</button><button onClick={() => actions.onApplyLabel(lesson, "label", true)}>Apply</button><button onClick={() => actions.onApplyLabel(lesson, "label", false)}>Remove</button></> }));
vi.mock("./sheet", () => ({ LessonSheet: () => null }));
vi.mock("./publication", () => ({ ScheduleLessonDialog: () => null }));
import { ContentWorkspacePage } from "./workspace";

const workspaceData = () => ({ years: [{ id: "year", start_year: 2026, closed_at: null }], levels: [], tracks: [], levelNames: {}, programs: [{ id: "program", academic_year_id: "year", level_id: "level", track_id: null }], trackYearLabels: [], historicalTracks: [], labelIds: { lesson: [] as string[] }, schedules: {}, lessons: [{ id: "lesson", program_id: "program", state: "draft", updated_at: "2026-01-01", draft: { title: "Lesson", description: "", items: [] } }] });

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
