// @vitest-environment jsdom
import { TooltipProvider } from "@/components/ui/tooltip";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { ReactNode } from "react";

const mocks = vi.hoisted(() => ({
  record: vi.fn(),
  learning: vi.fn(),
  progress: vi.fn(),
  activity: vi.fn(),
  attendance: vi.fn(),
  assessments: vi.fn(),
  structure: vi.fn(),
  groups: vi.fn(),
  codes: vi.fn(),
  codeSettings: vi.fn(),
  labels: vi.fn(),
}));

vi.mock("@/components/shared/link", () => ({
  default: ({ href, children, ...props }: { href: string; children: ReactNode }) => <a href={href} {...props}>{children}</a>,
}));
vi.mock("@/components/shared/breadcrumb-title", () => ({ useBreadcrumbTitle: vi.fn() }));
vi.mock("@/modules/auth", () => ({
  AcademyGate: ({ children }: { children: (academy: { id: string; slug: string; name: string; role: "owner" }) => ReactNode }) =>
    children({ id: "acad-1", slug: "alpha", name: "Alpha", role: "owner" }),
  useAuth: () => ({ user: { id: "user-1" } }),
  useAcademyScope: () => () => true,
}));
vi.mock("@/modules/navigation", () => ({
  useCanonicalHref: () => (path: string) => path.replace(/^\/app/, "/alpha"),
}));
vi.mock("@/modules/groups", () => ({
  structureQueryKey: (id: string) => ["structure", id],
  loadStructure: mocks.structure,
  groupListQueryKey: (id: string, archived: boolean) => ["groups", id, archived],
  loadGroups: mocks.groups,
  groupDependencyQueryKey: (id: string) => ["group-deps", id],
}));
vi.mock("@/modules/labels", () => ({
  canManageLabels: () => true,
  LabelBadges: () => null,
  LabelOverflow: () => null,
  LabelManager: () => null,
  LabelsMenuItems: () => null,
  useLabels: mocks.labels,
}));
vi.mock("../use-labels", () => ({
  useStudentLabels: () => ({ applyToRecord: vi.fn(), definitionChanges: {} }),
}));
vi.mock("../use-suspension", () => ({
  useStudentSuspension: () => ({ submit: vi.fn() }),
}));
vi.mock("../queries", async importOriginal => {
  const actual = await importOriginal<typeof import("../queries")>();
  return { ...actual, fetchStudentRecord: mocks.record };
});
vi.mock("@/modules/content", () => ({
  loadStaffStudentLearning: mocks.learning,
  loadStaffLessonMaterials: vi.fn(async () => []),
  loadStaffStudentProgress: mocks.progress,
  loadStaffStudentActivity: mocks.activity,
}));
vi.mock("@/modules/attendance", async importOriginal => {
  const actual = await importOriginal<typeof import("@/modules/attendance")>();
  return { ...actual, loadStudentAttendance: mocks.attendance };
});
vi.mock("@/modules/assessments", () => ({
  loadStudentAssessments: mocks.assessments,
}));
vi.mock("../../codes/queries", () => ({
  studentCodeQueryKeys: {
    listCodes: (id: string) => ["student-codes", id, "list-codes"],
    settings: (u: string, id: string) => ["student-codes", u, id, "settings"],
    state: (id: string, r: string) => ["student-codes", id, "state", r],
  },
  fetchStudentCodes: mocks.codes,
  fetchStudentCodeSettings: mocks.codeSettings,
  fetchStudentCodeState: vi.fn(),
}));
vi.mock("./edit-sheet", () => ({ StudentEditSheet: () => null }));
vi.mock("./suspension-dialog", () => ({ SuspensionDialog: () => null }));
vi.mock("../../codes/components/dialog", () => ({ StudentCodeDialog: () => null }));

import { StudentDetailsPage } from "./details-page";
import type { StudentRecord } from "../types";

const baseStudent: StudentRecord = {
  id: "rec-1",
  academyId: "acad-1",
  academicYearId: "year-1",
  academyStudentProfileId: "prof-1",
  fullName: "Ali Hassan",
  studentPhone: "+201012345678",
  parentPhone: "+201098765432",
  levelId: "lvl-1",
  trackId: "trk-1",
  primaryGroupId: "grp-1",
  participationType: "in_person",
  archivedAt: null,
  createdAt: "2026-09-01T10:00:00Z",
  updatedAt: "2026-10-01T10:00:00Z",
  version: 1,
  onlineAccount: "connected",
  manuallySuspended: false,
  suspensionRevision: 0,
  latestSuspensionChange: null,
  labelIds: [],
  standing: null,
};

beforeAll(() => {
  globalThis.ResizeObserver ??= class {
    observe() {}
    unobserve() {}
    disconnect() {}
  } as never;
});

beforeEach(() => {
  vi.clearAllMocks();
  mocks.structure.mockResolvedValue({
    levels: [{ id: "lvl-1", name: "Secondary 2" }],
    levelNames: { "lvl-1": "Secondary 2" },
    tracks: [{ id: "trk-1", level_id: "lvl-1", name: "Scientific" }],
    historicalTracks: [{ id: "trk-1", level_id: "lvl-1", name: "Scientific" }],
  });
  mocks.groups.mockResolvedValue({ groups: [{ id: "grp-1", name: "Group A", level_id: "lvl-1", track_id: "trk-1" }] });
  mocks.labels.mockReturnValue({ data: [], isPending: false, isError: false });
  mocks.codeSettings.mockResolvedValue({ enabled: true, defaultPattern: "S-###", levels: [] });
  mocks.codes.mockResolvedValue({ "rec-1": "S-042" });
  mocks.learning.mockResolvedValue({
    total: 2,
    started: 1,
    completed: 1,
    lessons: [
      {
        id: "lesson-2",
        title: "Trigonometry",
        access: { status: "expired", expiresAt: "2026-10-20T12:00:00Z", grantId: "g2" },
        progress: { completed: 1, total: 3, items: [{ itemId: "i1", completed: true, watchedSeconds: 120, durationSeconds: 240 }] },
      },
      {
        id: "lesson-1",
        title: "Algebra Basics",
        access: { status: "active", expiresAt: null, grantId: "g1" },
        progress: { completed: 2, total: 2, items: [{ itemId: "i2", completed: true, watchedSeconds: 180, durationSeconds: 180 }] },
      },
    ],
  });
  const viewing = (status: string, finishedAt: string | null = null, firstOpenedAt: string | null = null) =>
    ({ status, finishedAt, firstOpenedAt, finishes: finishedAt ? [{ at: finishedAt, current: true }] : [] });
  const session = (sessionId: string, status: string, extra = {}) =>
    ({ sessionId, title: `Session ${sessionId}`, startedAt: "2026-11-10T10:00:00Z", status, mandatory: true, expected: true, replacementFor: null, replacedBy: null, ...extra });
  const row = (id: string, title: string, extra: Record<string, unknown>) => ({
    id, title, state: "published", inPlacement: true, regular: true, publishedAt: "2026-11-01T10:00:00Z",
    access: { status: "active", expiresAt: null, grantId: null }, progress: { completed: 0, total: 1, items: [] },
    viewing: viewing("none"), attendance: [], submissions: [], ...extra,
  });
  mocks.progress.mockImplementation(async (_academy: string, _record: string, _offset: number, search: string) => {
    const lessons = [
      row("lesson-2", "Trigonometry", { attendance: [session("s-1", "absent")], viewing: viewing("partial", null, "2026-11-12T10:00:00Z") }),
      row("lesson-1", "Algebra Basics", { attendance: [session("s-2", "present")], viewing: viewing("watched", "2026-11-14T10:00:00Z", "2026-11-12T10:00:00Z") }),
      row("lesson-0", "Old Algebra", { state: "archived", inPlacement: false, regular: false, viewing: viewing("watched") }),
    ].filter(lesson => lesson.title.toLowerCase().includes(search.toLowerCase()));
    return { total: lessons.length, lessons };
  });
  mocks.activity.mockResolvedValue({
    placedAt: "2026-09-01T10:00:00Z", learningStartedAt: "2026-09-01T10:00:00Z", truncated: false,
    backlog: { total: 1, locked: 0, expired: 1, revoked: 0, unavailable: 0 },
    lessons: [
      { id: "lesson-2", title: "Trigonometry", state: "published", inPlacement: true, regular: true, enteredAt: "2026-11-01T10:00:00Z",
        access: { status: "expired", expiresAt: "2026-11-20T10:00:00Z", grantId: "g2" }, viewing: viewing("partial", null, "2026-11-12T10:00:00Z"),
        expiries: ["2026-11-20T10:00:00Z"], revocations: [], extensions: [] },
      { id: "lesson-1", title: "Algebra Basics", state: "published", inPlacement: true, regular: true, enteredAt: "2026-10-20T10:00:00Z",
        access: { status: "active", expiresAt: null, grantId: "g1" }, viewing: viewing("watched", "2026-11-14T10:00:00Z", "2026-11-12T10:00:00Z"),
        expiries: [], revocations: [], extensions: [] },
    ],
  });
  mocks.attendance.mockResolvedValue([
    { session_id: "s-1", session_started_at: "2026-11-24T10:00:00Z", status: "absent", mandatory: true },
    { session_id: "s-2", session_started_at: "2026-11-17T10:00:00Z", status: "present", mandatory: true },
    { session_id: "s-3", session_started_at: "2026-11-10T10:00:00Z", status: "present", mandatory: true },
    { session_id: "s-4", session_started_at: "2026-11-03T10:00:00Z", status: "late", mandatory: true },
    { session_id: "s-5", session_started_at: "2026-10-27T10:00:00Z", status: "present", mandatory: true },
  ]);
  mocks.assessments.mockResolvedValue({
    total: 3,
    items: [
      {
        id: "as-1",
        title: "Homework 1",
        kind: "assignment",
        work: "submitted",
        complete: true,
        score: "18",
        maximum: "20",
        publicationState: "published",
        publication: { total: "18", max_score: "20", published_at: "2026-11-15T12:00:00Z" },
      },
      {
        id: "as-2",
        title: "Homework 2",
        kind: "assignment",
        work: "submitted",
        complete: false,
        score: null,
        maximum: "20",
        publicationState: null,
        publication: null,
      },
      {
        id: "ex-1",
        title: "Exam 1",
        kind: "exam",
        work: "not_received",
        complete: false,
        score: null,
        maximum: "10",
        publicationState: null,
        publication: null,
      },
    ],
  });
});

afterEach(cleanup);

function renderPage(client = new QueryClient({ defaultOptions: { queries: { retry: false } } })) {
  const result = render(
    <QueryClientProvider client={client}>
      <TooltipProvider><StudentDetailsPage recordId="rec-1" /></TooltipProvider>
    </QueryClientProvider>,
  );
  return { client, ...result };
}

describe("StudentDetailsPage", () => {
  it("titles the breadcrumb with the name the student list already fetched while the record loads", async () => {
    mocks.record.mockReturnValue(new Promise(() => {}));
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    client.setQueryData(["students", "acad-1", "list", {}], { rows: [{ id: "rec-1", fullName: "Listed Name" }] });
    renderPage(client);
    const { useBreadcrumbTitle } = await import("@/components/shared/breadcrumb-title");
    expect(vi.mocked(useBreadcrumbTitle).mock.lastCall?.[0]).toBe("Listed Name");
  });

  it("renders Home-style stats, trend charts, needs attention, and snapshot using a single shared query per domain", async () => {
    mocks.record.mockResolvedValue(baseStudent);
    const { client } = renderPage();

    expect(await screen.findByRole("heading", { name: "Ali Hassan" })).toBeTruthy();
    expect((await screen.findAllByText("S-042")).length).toBeGreaterThan(0);
    expect(screen.getByRole("button", { name: "More actions" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Edit" })).toBeTruthy();
    expect(await screen.findByText("Secondary 2")).toBeTruthy();
    expect(await screen.findByText("Group A")).toBeTruthy();

    // Needs attention surfaces observed blockers across attendance, expired lessons, awaiting marking, and missing work.
    expect((await screen.findAllByText("Absent in 1 of the last 5 finalized mandatory sessions")).length).toBeGreaterThan(0);
    expect(screen.getByText("Expired · 2 items unfinished")).toBeTruthy();
    expect(screen.getByText("Assignment · Awaiting marking")).toBeTruthy();
    expect(screen.getByText("Exam · Not submitted")).toBeTruthy();

    // Learning snapshot shows item counts and video watch time.
    expect(screen.getByText("Learning snapshot")).toBeTruthy();
    expect(screen.getByText("3 of 5")).toBeTruthy();
    expect(screen.getByText("5m")).toBeTruthy();

    // Attendance renders only the recent mandatory session blocks (oldest to latest) with no chart, history, or evidence disclosures.
    const attendanceCard = document.getElementById("student-attendance")!;
    expect(within(attendanceCard).getByText("80%")).toBeTruthy();
    expect(within(attendanceCard).getByText("4 of 5 mandatory")).toBeTruthy();
    expect(attendanceCard.querySelector(".recharts-wrapper")).toBeNull();
    expect(within(attendanceCard).queryByRole("button", { name: "Session history" })).toBeNull();
    expect(within(attendanceCard).queryByRole("button", { name: "View evidence" })).toBeNull();
    expect(within(attendanceCard).queryByText("Recent mandatory sessions")).toBeNull();
    expect(within(attendanceCard).queryByRole("radio", { name: "Recent" })).toBeNull();
    const blockList = within(attendanceCard).getByRole("list", { name: "Recent mandatory sessions, oldest to latest" });
    const blockLinks = within(blockList).getAllByRole("link");
    expect(blockLinks.map(link => link.getAttribute("href"))).toEqual([
      "/alpha/attendance/s-5",
      "/alpha/attendance/s-4",
      "/alpha/attendance/s-3",
      "/alpha/attendance/s-2",
      "/alpha/attendance/s-1",
    ]);

    // Switching assessment type does not trigger extra requests.
    expect(mocks.assessments).toHaveBeenCalledTimes(1);
    expect(mocks.attendance).toHaveBeenCalledTimes(1);
    expect(mocks.learning).toHaveBeenCalledTimes(1);

    fireEvent.click(screen.getByRole("radio", { name: "Exams" }));
    expect(screen.getByText("No announced exams in these records")).toBeTruthy();
    expect(mocks.assessments).toHaveBeenCalledTimes(1);
    expect(mocks.attendance).toHaveBeenCalledTimes(1);

    // Opening assessment history opens the floating sheet and filters locally without refetching page 0.
    fireEvent.click(screen.getByRole("button", { name: "View all" }));
    const historyDialog = await screen.findByRole("dialog");
    expect(within(historyDialog).getByRole("tab", { name: /Assessments/, selected: true })).toBeTruthy();
    expect(within(historyDialog).getAllByText("Private marking").length).toBeGreaterThan(0);
    const searchInput = within(historyDialog).getByRole("textbox", { name: "Search assessment records" });
    fireEvent.change(searchInput, { target: { value: "Exam 1" } });
    expect(within(historyDialog).getByRole("link", { name: "Exam 1" })).toBeTruthy();
    expect(within(historyDialog).queryByRole("link", { name: "Homework 1" })).toBeNull();
    fireEvent.change(searchInput, { target: { value: "Nonexistent" } });
    expect(within(historyDialog).getByText("No matching records")).toBeTruthy();
    fireEvent.click(within(historyDialog).getByRole("button", { name: "Clear search" }));
    expect(within(historyDialog).getByRole("link", { name: "Homework 1" })).toBeTruthy();
    expect(mocks.assessments).toHaveBeenCalledTimes(1);

    client.clear();
  });

  it("opens the overview tab from the Needs attention header, with stats and the full list, without refetching", async () => {
    mocks.record.mockResolvedValue(baseStudent);
    const { client } = renderPage();

    fireEvent.click(await screen.findByRole("button", { name: "Needs attention" }));
    const sheet = await screen.findByRole("dialog");
    expect(within(sheet).getByRole("tab", { name: "Overview", selected: true })).toBeTruthy();
    expect(within(sheet).getByText("Lessons completed")).toBeTruthy();
    expect(within(sheet).getByRole("heading", { name: "Needs attention" })).toBeTruthy();
    expect(within(sheet).queryByText(/^Showing \d+ of/)).toBeNull();
    // Inside the sheet the lessons stat switches tabs instead of leaving it.
    fireEvent.click(within(sheet).getByRole("button", { name: /Lessons completed/ }));
    expect(within(sheet).getByRole("tab", { name: /Progress/, selected: true })).toBeTruthy();
    expect(mocks.record).toHaveBeenCalledTimes(1);
    expect(mocks.assessments).toHaveBeenCalledTimes(1);
    expect(mocks.learning).toHaveBeenCalledTimes(1);

    client.clear();
  });

  it("opens Progress from the snapshot with attendance and viewing per lesson, searching every lesson on the server", async () => {
    mocks.record.mockResolvedValue(baseStudent);
    const { client } = renderPage();

    fireEvent.click(await screen.findByRole("button", { name: "Progress" }));
    const sheet = await screen.findByRole("dialog");
    expect(within(sheet).getByRole("tab", { name: /Progress/, selected: true })).toBeTruthy();
    const trig = (await within(sheet).findByRole("link", { name: "Trigonometry" })).closest("li") as HTMLElement;
    expect(within(trig).getByText("Missed")).toBeTruthy();
    expect(within(trig).getByText("Absent")).toBeTruthy();
    expect(within(trig).getByRole("link", { name: "Session s-1" }).getAttribute("href")).toBe("/alpha/attendance/s-1");
    expect(within(trig).getByText("Opened explanation")).toBeTruthy();
    const algebra = within(sheet).getByRole("link", { name: "Algebra Basics" }).closest("li") as HTMLElement;
    expect(within(algebra).getByText("Attended and watched")).toBeTruthy();
    expect(within(algebra).getByText("Watched explanations")).toBeTruthy();
    const old = within(sheet).getByRole("link", { name: "Old Algebra" }).closest("li") as HTMLElement;
    expect(within(old).getByText("Archived")).toBeTruthy();
    expect(within(old).getByText("Watched · date not recorded")).toBeTruthy();
    expect(mocks.learning).toHaveBeenCalledTimes(1);

    fireEvent.change(within(sheet).getByRole("textbox", { name: "Search lessons" }), { target: { value: "trig" } });
    await waitFor(() => expect(mocks.progress).toHaveBeenLastCalledWith("acad-1", "rec-1", 0, "trig", expect.anything()));
    await waitFor(() => expect(within(sheet).queryByRole("link", { name: "Algebra Basics" })).toBeNull());
    expect(within(sheet).getByRole("link", { name: "Trigonometry" })).toBeTruthy();

    // The same sheet switches back to assessment history.
    fireEvent.mouseDown(within(sheet).getByRole("tab", { name: /Assessments/ }));
    expect(within(sheet).getByRole("tab", { name: /Assessments/, selected: true })).toBeTruthy();
    expect(within(sheet).getAllByText("Private marking").length).toBeGreaterThan(0);

    client.clear();
  });

  it("switches between recent 20 and all wrapped mandatory attendance blocks without extra reads", async () => {
    mocks.record.mockResolvedValue(baseStudent);
    mocks.attendance.mockResolvedValue(
      Array.from({ length: 25 }, (_, index) => ({
        session_id: `s-${25 - index}`,
        session_started_at: new Date(Date.UTC(2026, 10, 25 - index, 10)).toISOString(),
        status: index === 0 ? "absent" : "present",
        mandatory: true,
      })),
    );
    const { client } = renderPage();

    const attendanceCard = (await screen.findByRole("heading", { name: "Attendance" })).closest("#student-attendance") as HTMLElement;
    const recentList = await within(attendanceCard).findByRole("list", { name: "Recent mandatory sessions, oldest to latest" });
    expect(within(recentList).getAllByRole("link")).toHaveLength(20);
    expect(within(attendanceCard).queryByText("Recent mandatory sessions")).toBeNull();

    fireEvent.click(within(attendanceCard).getByRole("radio", { name: "All" }));
    const allList = await within(attendanceCard).findByRole("list", { name: "All mandatory sessions, oldest to latest" });
    expect(within(allList).getAllByRole("link")).toHaveLength(25);
    expect(mocks.attendance).toHaveBeenCalledTimes(1);

    client.clear();
  });

  it("shows empty mandatory state when only optional sessions exist", async () => {
    mocks.record.mockResolvedValue(baseStudent);
    mocks.attendance.mockResolvedValue([
      { session_id: "opt-1", session_started_at: "2026-11-24T10:00:00Z", status: "present", mandatory: false },
    ]);
    const { client } = renderPage();

    const attendanceCard = (await screen.findByRole("heading", { name: "Attendance" })).closest("#student-attendance") as HTMLElement;
    expect(await within(attendanceCard).findByText("No finalized mandatory sessions")).toBeTruthy();

    client.clear();
  });

  it("omits group and attendance for online-only students and never claims all-clear when reads fail", async () => {
    mocks.record.mockResolvedValue({ ...baseStudent, participationType: "online_only", primaryGroupId: null });
    mocks.assessments.mockRejectedValue(new Error("Assessments offline"));
    // The timeline shows the last 30 days, so pin today near the fixture dates.
    const now = vi.spyOn(Date, "now").mockReturnValue(Date.parse("2026-11-28T12:00:00Z"));
    const { client } = renderPage();

    expect(await screen.findByRole("heading", { name: "Ali Hassan" })).toBeTruthy();
    expect(screen.queryByText("Group A")).toBeNull();
    expect(screen.queryByRole("heading", { name: "Attendance" })).toBeNull();
    expect(screen.queryByRole("heading", { name: "Online activity" })).toBeNull();
    expect(screen.getAllByText("Online account").length).toBeGreaterThan(0);

    // The viewing timeline is its own row: overlapping periods stack into vertical lanes and grow the track.
    const timelineCard = (await screen.findByRole("heading", { name: "Online Timeline" })).closest("#student-online-timeline") as HTMLElement;
    const algebra = await within(timelineCard).findByRole("button", { name: "Algebra Basics. Opened 12 Nov 2026. Watched 14 Nov 2026 · 2 days" });
    const trig = within(timelineCard).getByRole("button", { name: "Trigonometry. Opened 12 Nov 2026. Not finished. Access expired 20 Nov 2026" });
    const track = within(timelineCard).getByRole("list", { name: "Lesson viewing timeline" }).parentElement as HTMLElement;
    expect(track.style.height).toBe("27px");
    expect(algebra.style.top).toBe("0px");
    expect(trig.style.top).toBe("13px");
    fireEvent.pointerEnter(algebra);
    expect(trig.className).toContain("opacity-20");
    expect(algebra.className).not.toContain("opacity-20");
    fireEvent.pointerLeave(algebra);
    expect(trig.className).not.toContain("opacity-20");

    // Failed assessment read shows error and prevents false "No flagged items".
    expect(await screen.findByText("Couldn’t load assessments")).toBeTruthy();
    expect(screen.queryByText("No flagged items in loaded records")).toBeNull();

    client.clear();
    now.mockRestore();
  });

  it("keeps non-overlapping lessons on one short row, caps overlaps at 3 rows, and aligns single lessons with the middle row", async () => {
    mocks.record.mockResolvedValue({ ...baseStudent, participationType: "online_only", primaryGroupId: null });
    const viewing = (status: string, finishedAt: string | null, firstOpenedAt: string | null) =>
      ({ status, finishedAt, firstOpenedAt, finishes: finishedAt ? [{ at: finishedAt, current: true }] : [] });
    mocks.activity.mockResolvedValue({
      placedAt: "2026-09-01T10:00:00Z", learningStartedAt: "2026-09-01T10:00:00Z", truncated: false,
      backlog: { total: 0, locked: 0, expired: 0, revoked: 0, unavailable: 0 },
      lessons: [
        { id: "old-a", title: "Vectors", state: "published", inPlacement: true, regular: true, enteredAt: "2026-09-10T10:00:00Z",
          access: { status: "active", expiresAt: null, grantId: "g1" }, viewing: viewing("watched", "2026-10-10T10:00:00Z", "2026-10-05T10:00:00Z"),
          expiries: [], revocations: [], extensions: [] },
        { id: "old-b", title: "Matrices", state: "published", inPlacement: true, regular: true, enteredAt: "2026-09-10T10:00:00Z",
          access: { status: "active", expiresAt: null, grantId: "g2" }, viewing: viewing("watched", "2026-10-12T10:00:00Z", "2026-10-06T10:00:00Z"),
          expiries: [], revocations: [], extensions: [] },
        { id: "old-c", title: "Conics", state: "published", inPlacement: true, regular: true, enteredAt: "2026-09-10T10:00:00Z",
          access: { status: "active", expiresAt: null, grantId: "g3" }, viewing: viewing("watched", "2026-10-13T10:00:00Z", "2026-10-07T10:00:00Z"),
          expiries: [], revocations: [], extensions: [] },
        { id: "old-d", title: "Complex Numbers", state: "published", inPlacement: true, regular: true, enteredAt: "2026-09-10T10:00:00Z",
          access: { status: "active", expiresAt: null, grantId: "g4" }, viewing: viewing("watched", "2026-10-14T10:00:00Z", "2026-10-08T10:00:00Z"),
          expiries: [], revocations: [], extensions: [] },
        { id: "recent-a", title: "Limits", state: "published", inPlacement: true, regular: true, enteredAt: "2026-11-01T10:00:00Z",
          access: { status: "active", expiresAt: null, grantId: "g5" }, viewing: viewing("watched", "2026-11-06T10:00:00Z", "2026-11-04T10:00:00Z"),
          expiries: [], revocations: [], extensions: [] },
        { id: "recent-b", title: "Derivatives", state: "published", inPlacement: true, regular: true, enteredAt: "2026-11-01T10:00:00Z",
          access: { status: "active", expiresAt: null, grantId: "g6" }, viewing: viewing("watched", "2026-11-16T10:00:00Z", "2026-11-14T10:00:00Z"),
          expiries: [], revocations: [], extensions: [] },
      ],
    });
    const now = vi.spyOn(Date, "now").mockReturnValue(Date.parse("2026-11-28T12:00:00Z"));
    const { client } = renderPage();

    const timelineCard = (await screen.findByRole("heading", { name: "Online Timeline" })).closest("#student-online-timeline") as HTMLElement;
    const limits = await within(timelineCard).findByRole("button", { name: /Limits/ });
    const derivatives = within(timelineCard).getByRole("button", { name: /Derivatives/ });
    const track = within(timelineCard).getByRole("list", { name: "Lesson viewing timeline" }).parentElement as HTMLElement;
    expect(track.style.height).toBe("14px");
    expect(limits.style.top).toBe("0px");
    expect(derivatives.style.top).toBe("0px");

    fireEvent.click(within(timelineCard).getByRole("radio", { name: "90 days" }));
    expect(track.style.height).toBe("40px");
    const vectors = within(timelineCard).getByRole("button", { name: /Vectors/ });
    const matrices = within(timelineCard).getByRole("button", { name: /Matrices/ });
    const conics = within(timelineCard).getByRole("button", { name: /Conics/ });
    const complex = within(timelineCard).getByRole("button", { name: /Complex Numbers/ });
    expect(vectors.style.top).toBe("0px");
    expect(matrices.style.top).toBe("13px");
    expect(conics.style.top).toBe("26px");
    expect(["0px", "13px", "26px"]).toContain(complex.style.top);
    expect(limits.style.top).toBe("13px");
    expect(derivatives.style.top).toBe("13px");

    client.clear();
    now.mockRestore();
  });

  it("averages announced assignments and exams together in the Assessments stats card", async () => {
    mocks.assessments.mockResolvedValue({
      items: [
        { id: "a1", kind: "assignment", title: "HW 1", work: "submitted", score: "6", max_score: "10", publication: { total: "6", max_score: "10", published_at: "2026-11-10T10:00:00Z" } },
        { id: "e1", kind: "exam", title: "Midterm", work: "submitted", score: "10", max_score: "10", publication: { total: "10", max_score: "10", published_at: "2026-11-20T10:00:00Z" } },
      ],
      hasMore: false,
    });
    const { client } = renderPage();

    const card = (await screen.findByText("Assessments · avg")).closest("a") as HTMLElement;
    expect(within(card).getByText("80%")).toBeTruthy();
    expect(within(card).getByText("+40 pts")).toBeTruthy();
    expect(screen.queryByText("Assignments · avg")).toBeNull();
    expect(screen.queryByText("Exams · avg")).toBeNull();

    client.clear();
  });

  it("renders a header action button that opens the student sheet", async () => {
    const slot = document.createElement("div");
    slot.id = "header-actions";
    document.body.append(slot);
    try {
      const { client } = renderPage();
      const button = await within(slot).findByRole("button", { name: "Open student sheet" });
      fireEvent.click(button);
      const sheet = await screen.findByRole("dialog");
      expect(within(sheet).getByRole("tab", { name: /Overview/, selected: true })).toBeTruthy();
      client.clear();
    } finally {
      slot.remove();
    }
  });
});
