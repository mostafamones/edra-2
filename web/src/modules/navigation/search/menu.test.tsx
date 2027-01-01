// @vitest-environment jsdom
import { afterEach, beforeAll, beforeEach, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { useImperativeHandle, type Ref } from "react";
const mocks = vi.hoisted(() => ({ search: vi.fn(), push: vi.fn(), closeMobile: vi.fn(), auth: vi.fn(), index: vi.fn(), create: vi.fn(), move: vi.fn(), toast: vi.fn(), live: vi.fn(), team: vi.fn(), startConcern: vi.fn(), direct: vi.fn(), endSession: vi.fn(), checkIn: vi.fn(), invite: vi.fn(), schedule: vi.fn(), role: vi.fn(), codeSettings: vi.fn(), codePreview: vi.fn(), codeGenerate: vi.fn() }));
const enrollment = vi.hoisted(() => ({ settings: vi.fn(), clipboard: vi.fn(), inScope: vi.fn() }));
vi.mock("@/lib/navigation", () => ({ usePathname: () => "/academy", useRouter: () => ({ push: mocks.push }), useSettingsSection: () => null }));
vi.mock("./actions", () => ({ searchAcademy: mocks.search }));
vi.mock("@/modules/auth", () => ({ useAuth: mocks.auth, useAcademyScope: () => enrollment.inScope }));
vi.mock("sonner", () => ({ toast: { success: mocks.toast, error: vi.fn() } }));
vi.mock("@/modules/students/enrollment/actions", async original => ({
  ...(await original<typeof import("@/modules/students/enrollment/actions")>()),
  getStudentEnrollmentSettings: enrollment.settings,
}));
vi.mock("@/lib/clipboard", () => ({
  copyText: async (link: string | Promise<string>) => enrollment.clipboard(await link),
}));
vi.mock("@/modules/students/records/actions", () => ({
  readStudentSearchIndex: mocks.index, createStudentRecord: mocks.create, setStudentRecordsGroup: mocks.move,
  updateStudentRecord: vi.fn(), setStudentRecordsArchived: vi.fn(), previewStudentGroupChange: vi.fn(),
}));
vi.mock("@/modules/groups", async (original) => ({
  ...(await original<typeof import("@/modules/groups")>()),
  loadStructure: async () => ({ levels: [{ level_id: "sec-1", sort_order: 1 }], tracks: [], levelNames: { "sec-1": "Secondary 1" } }),
  loadGroups: async () => ({ year: { id: "year" }, groups: [{ id: "00000000-0000-4000-8000-000000000001", level_id: "sec-1", track_id: null, name: "Saturday A", archived_at: null }] }),
}));
vi.mock("@/modules/content", () => ({ useContentMenuCommands: () => [] }));
vi.mock("@/modules/students/codes/queries", async (original) => ({ ...(await original<typeof import("@/modules/students/codes/queries")>()), fetchStudentCodeSettings: mocks.codeSettings }));
vi.mock("@/modules/students/codes/actions", () => ({ previewStudentCodeGeneration: mocks.codePreview, generateStudentCodes: mocks.codeGenerate }));
vi.mock("@/modules/staff/actions", async (original) => ({ ...(await original<typeof import("@/modules/staff/actions")>()), changeStaffMemberRole: mocks.role, createStaffInvitation: mocks.invite }));
vi.mock("@/modules/concerns/actions", async (original) => ({ ...(await original<typeof import("@/modules/concerns/actions")>()), startDirectConcern: mocks.direct }));
vi.mock("@/modules/concerns/queries", async (original) => ({ ...(await original<typeof import("@/modules/concerns/queries")>()), primeConcern: vi.fn().mockResolvedValue(undefined) }));
vi.mock("@/modules/sessions/actions", async (original) => ({ ...(await original<typeof import("@/modules/sessions/actions")>()), endSession: mocks.endSession }));
vi.mock("@/modules/attendance/actions", async (original) => ({ ...(await original<typeof import("@/modules/attendance/actions")>()), recordCheckIn: mocks.checkIn }));
vi.mock("@/modules/schedules/actions", () => ({ createSchedule: mocks.schedule }));
vi.mock("@/components/ui/sidebar", () => ({ useSidebar: () => ({ setOpenMobile: mocks.closeMobile }) }));
vi.mock("@/modules/sessions/queries", async (original) => ({ ...(await original<typeof import("@/modules/sessions/queries")>()), fetchLiveSessions: mocks.live }));
vi.mock("@/modules/staff/queries", async (original) => ({ ...(await original<typeof import("@/modules/staff/queries")>()), fetchTeamMembers: mocks.team }));
vi.mock("@/modules/concerns/components/panel", () => ({ useConcernPanel: () => ({ openConcern: vi.fn(), startConcern: mocks.startConcern }) }));
vi.mock("@/modules/assessments", () => ({ useMarkMenuCommands: () => [], AssessmentSheet: () => null }));
vi.mock("@/modules/sessions", async (original) => ({ ...(await original<typeof import("@/modules/sessions")>()), StartSessionCommand: function FakeSessionCommand({ onBack, onBusyChange, ref }: { onBack: () => void; onBusyChange: (busy: boolean) => void; ref?: Ref<{ back: () => void }> }) {
  useImperativeHandle(ref, () => ({ back: onBack }));
  return <><button onClick={onBack}>Back to search</button><button onClick={() => onBusyChange(true)}>Start test request</button><button onClick={() => onBusyChange(false)}>Finish test request</button></>;
} }));
import { SearchMenu } from "./menu";
beforeAll(async () => { await import("./dialog"); }, 30_000);
const nour = { id: "nour", name: "Nour Online", phone: "+201012345678", parentPhone: "+201112345678", levelId: "sec-1", trackId: null, groupId: null, placement: "Secondary 1", archived: false, version: 3 };
beforeEach(() => {
  vi.clearAllMocks();
  enrollment.inScope.mockReturnValue(true);
  mocks.auth.mockReturnValue({ user: { id: "user" }, loading: false, activeAcademy: { id: "academy-id", name: "Academy", slug: "academy", role: "admin" } });
  mocks.index.mockResolvedValue({ ok: true, data: { academicYearId: "year", total: 1, nextPage: null, rows: [nour] } });
  mocks.live.mockResolvedValue({ sessions: [], nextCursor: null });
  mocks.codeSettings.mockResolvedValue({ enabled: false, defaultPattern: null, version: 1, levels: [] });
  mocks.team.mockResolvedValue([
    { user_id: "amal", role: "instructor", created_at: "", suspended_at: null, profiles: { full_name: "Amal Hany", display_name: null, phone: null, avatar_path: null } },
    { user_id: "badr", role: "instructor", created_at: "", suspended_at: null, profiles: { full_name: "Badr Adel", display_name: null, phone: null, avatar_path: null } },
  ]);
  vi.stubGlobal("ResizeObserver", class { observe() {} unobserve() {} disconnect() {} });
  Element.prototype.scrollIntoView = vi.fn();
  mocks.search.mockResolvedValue({ ok: true, value: { userId: "user", academyId: "academy-id", unavailable: [], groups: [{ label: "Students", records: [{ id: "nour", title: "Nour Online", detail: "Secondary · Science", path: "students?record=nour" }] }] } });
});
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });
function open() {
  render(<QueryClientProvider client={new QueryClient()}><SearchMenu platform="staff" /></QueryClientProvider>);
  fireEvent.click(screen.getByRole("button", { name: "Search and commands" }));
}
it("opens a focused searchable menu from the visible button", async () => {
  open(); const input = await screen.findByRole("combobox", { name: "Search Edra" });
  await waitFor(() => expect(document.activeElement).toBe(input));
  expect(screen.getByRole("dialog")).toBeTruthy(); expect(mocks.search).not.toHaveBeenCalled();
});
it("opens and toggles with Ctrl+K inside a field while preserving typed slash", async () => {
  render(<QueryClientProvider client={new QueryClient()}><input aria-label="Other input" /><SearchMenu platform="staff" /></QueryClientProvider>);
  fireEvent.keyDown(screen.getByLabelText("Other input"), { key: "/" });
  expect(screen.queryByRole("dialog")).toBeNull();
  fireEvent.keyDown(screen.getByLabelText("Other input"), { key: "k", ctrlKey: true }); expect(await screen.findByRole("dialog")).toBeTruthy();
  fireEvent.keyDown(document.body, { key: "k", ctrlKey: true }); await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  fireEvent.keyDown(document.body, { key: "k", metaKey: true }); expect(await screen.findByRole("dialog")).toBeTruthy();
});
it("opens from / outside fields with the slash typed, listing commands", async () => {
  render(<QueryClientProvider client={new QueryClient()}><SearchMenu platform="staff" /></QueryClientProvider>);
  fireEvent.keyDown(document.body, { key: "/" });
  const input = await screen.findByRole("combobox", { name: "Search Edra" });
  expect((input as HTMLInputElement).value).toBe("/");
  expect(await screen.findByText("Commands")).toBeTruthy();
});
it("drills into Start session without navigating, and can return to search", async () => {
  open(); fireEvent.change(await screen.findByRole("combobox", { name: "Search Edra" }), { target: { value: "start session" } });
  fireEvent.click(await screen.findByRole("option", { name: /Start session/ }));
  expect(await screen.findByRole("button", { name: "Back to search" })).toBeTruthy();
  expect(mocks.push).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole("button", { name: "Back to search" }));
  expect(await screen.findByRole("combobox", { name: "Search Edra" })).toBeTruthy();
});
it("blocks dismissal shortcuts while a session start is pending", async () => {
  open(); fireEvent.click(await screen.findByRole("option", { name: /Start session/ }));
  fireEvent.click(screen.getByRole("button", { name: "Start test request" }));
  fireEvent.keyDown(document.body, { key: "Escape" });
  fireEvent.keyDown(document.body, { key: "k", ctrlKey: true });
  expect(screen.getByRole("dialog")).toBeTruthy(); expect(screen.queryByRole("button", { name: /^Close$/ })).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: "Finish test request" }));
  fireEvent.keyDown(document.body, { key: "k", ctrlKey: true });
  await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
});
it("uses Escape to go back one step before closing the root menu", async () => {
  open(); fireEvent.change(await screen.findByRole("combobox", { name: "Search Edra" }), { target: { value: "start" } });
  fireEvent.click(await screen.findByRole("option", { name: /Start session/ }));
  fireEvent.keyDown(document.body, { key: "Escape" });
  const input = await screen.findByRole("combobox", { name: "Search Edra" });
  expect((input as HTMLInputElement).value).toBe("start");
  fireEvent.keyDown(input, { key: "Escape" });
  await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
});
it("discards the open workflow when the signed-in identity changes", async () => {
  const client = new QueryClient();
  const view = render(<QueryClientProvider client={client}><SearchMenu platform="staff" /></QueryClientProvider>);
  fireEvent.click(screen.getByRole("button", { name: "Search and commands" }));
  fireEvent.click(await screen.findByRole("option", { name: /Start session/ }));
  mocks.auth.mockReturnValue({ user: { id: "other" }, activeAcademy: { id: "other-academy", slug: "other-academy", role: "admin" }, loading: false });
  view.rerender(<QueryClientProvider client={client}><SearchMenu platform="staff" /></QueryClientProvider>);
  await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  expect(mocks.push).not.toHaveBeenCalled();
});
it("opens an actual student result and closes the mobile sidebar", async () => {
  open(); fireEvent.change(await screen.findByRole("combobox", { name: "Search Edra" }), { target: { value: "Nour" } });
  fireEvent.click(await screen.findByRole("option", { name: /Nour Online/ }));
  expect(mocks.push).toHaveBeenCalledWith("/academy/students?record=nour"); expect(mocks.closeMobile).toHaveBeenCalledWith(false);
});
it("keyboard selection opens the existing create form without creating a record", async () => {
  open(); const input = await screen.findByRole("combobox", { name: "Search Edra" });
  fireEvent.change(input, { target: { value: "create assignment" } });
  await screen.findByRole("option", { name: /Create assignment/ });
  fireEvent.keyDown(input, { key: "ArrowDown" }); fireEvent.keyDown(input, { key: "Enter" });
  await waitFor(() => expect(mocks.push).toHaveBeenCalledWith(expect.stringContaining("/academy/assignments/new")));
});
it("does not display records returned for another signed-in identity", async () => {
  mocks.search.mockResolvedValue({ ok: true, value: { userId: "other", academyId: "academy-id", groups: [{ label: "Students", records: [{ id: "private", title: "Private student", detail: "", path: "students" }] }], unavailable: [] } });
  open(); fireEvent.change(await screen.findByRole("combobox", { name: "Search Edra" }), { target: { value: "Private" } });
  expect(await screen.findByRole("alert")).toBeTruthy(); expect(screen.queryByRole("option", { name: /Private student/ })).toBeNull();
});
it("switches to another academy from the Switch academy step", async () => {
  const setActiveAcademy = vi.fn(), active = { id: "academy-id", name: "Academy", slug: "academy", role: "admin" }, other = { id: "other-id", name: "Other academy", slug: "other", role: "admin" };
  mocks.auth.mockReturnValue({ user: { id: "user" }, loading: false, activeAcademy: active, academies: [active, other], setActiveAcademy });
  open(); fireEvent.change(await screen.findByRole("combobox", { name: "Search Edra" }), { target: { value: "switch academy" } });
  fireEvent.click(await screen.findByRole("option", { name: /Switch academy/ }));
  expect(screen.queryByRole("option", { name: /^Academy$/ })).toBeNull();
  fireEvent.click(await screen.findByRole("option", { name: /Other academy/ }));
  expect(setActiveAcademy).toHaveBeenCalledWith(other); expect(mocks.push).toHaveBeenCalledWith(expect.stringContaining("/other"));
});
it("opens account settings at the chosen control", async () => {
  open(); fireEvent.change(await screen.findByRole("combobox", { name: "Search Edra" }), { target: { value: "profile picture" } });
  fireEvent.click(await screen.findByRole("option", { name: /Change profile picture/ }));
  expect(mocks.push).toHaveBeenCalledWith(expect.stringMatching(/\/academy\/manage\/account#profile-picture$/));
});
it("keeps earlier results listed while the next query loads", async () => {
  mocks.search.mockResolvedValue({ ok: true, value: { userId: "user", academyId: "academy-id", unavailable: [], groups: [{ label: "Assignments", records: [{ id: "a1", title: "Algebra sheet", detail: "Lesson 1", path: "assignments/a1" }] }] } });
  open(); const input = await screen.findByRole("combobox", { name: "Search Edra" });
  fireEvent.change(input, { target: { value: "Algebra" } });
  await screen.findByRole("option", { name: /Algebra sheet/ });
  mocks.search.mockReturnValue(new Promise(() => {}));
  fireEvent.change(input, { target: { value: "Algebra s" } });
  await waitFor(() => expect(mocks.search).toHaveBeenCalledTimes(2));
  expect(screen.getByRole("option", { name: /Algebra sheet/ })).toBeTruthy();
});
async function openAndType(value: string) {
  open(); const input = await screen.findByRole("combobox", { name: "Search Edra" });
  fireEvent.change(input, { target: { value } }); return input;
}
it("warms the student index at launch, before the menu opens, and answers locally before the server", async () => {
  render(<QueryClientProvider client={new QueryClient()}><SearchMenu platform="staff" /></QueryClientProvider>);
  await waitFor(() => expect(mocks.index).toHaveBeenCalledWith({ academyId: "academy-id", page: 0 }, expect.anything()), { timeout: 4000 });
  expect(screen.queryByRole("dialog")).toBeNull();
  mocks.search.mockReturnValue(new Promise(() => {}));
  fireEvent.click(screen.getByRole("button", { name: "Search and commands" }));
  fireEvent.change(await screen.findByRole("combobox", { name: "Search Edra" }), { target: { value: "nour" } });
  expect(await screen.findByRole("option", { name: /Nour Online/ })).toBeTruthy();
  expect(mocks.index).toHaveBeenCalledTimes(1);
});
it("matches phones typed with Arabic digits by prefix, never by typo", async () => {
  mocks.search.mockReturnValue(new Promise(() => {}));
  open(); await waitFor(() => expect(mocks.index).toHaveBeenCalled());
  const input = await screen.findByRole("combobox", { name: "Search Edra" });
  fireEvent.change(input, { target: { value: "٠١٠١٢٣" } });
  expect(await screen.findByRole("option", { name: /Nour Online/ })).toBeTruthy();
  fireEvent.change(input, { target: { value: "0101299" } });
  await waitFor(() => expect(screen.queryByRole("option", { name: /Nour Online/ })).toBeNull());
});
it("offers Create student for an unknown phone only after the server confirms it is free", async () => {
  let answer: (value: unknown) => void = () => {};
  mocks.search.mockReturnValue(new Promise(resolve => { answer = resolve; }));
  await openAndType("01099999999");
  expect(await screen.findByText(/Checking 01099999999/)).toBeTruthy();
  expect(screen.queryByRole("option", { name: /Create student with/ })).toBeNull();
  answer({ ok: true, value: { userId: "user", academyId: "academy-id", unavailable: [], groups: [{ label: "Students", records: [] }] } });
  fireEvent.click(await screen.findByRole("option", { name: /Create student with 01099999999/ }));
  expect(await screen.findByRole("button", { name: /phone:\s*01099999999/ })).toBeTruthy();
  expect(mocks.create).not.toHaveBeenCalled();
});
it("does not claim a phone is free when the student search fails", async () => {
  mocks.search.mockResolvedValue({ ok: true, value: { userId: "user", academyId: "academy-id", unavailable: ["Students"], groups: [] } });
  await openAndType("01099999999");
  expect(await screen.findByText(/Students unavailable/)).toBeTruthy();
  expect(screen.queryByRole("option", { name: /Create student/ })).toBeNull();
});
it("offers no creation for typed text that is not a phone", async () => {
  mocks.search.mockResolvedValue({ ok: true, value: { userId: "user", academyId: "academy-id", groups: [], unavailable: [] } });
  await openAndType("delet");
  await waitFor(() => expect(mocks.search).toHaveBeenCalled());
  expect(screen.queryByRole("group", { name: "Create" })).toBeNull();
  expect(screen.queryByRole("option", { name: /Create student/ })).toBeNull();
});
it("never offers creation for a phone a student already has", async () => {
  mocks.search.mockResolvedValue({ ok: true, value: { userId: "user", academyId: "academy-id", unavailable: [], groups: [{ label: "Students", records: [] }] } });
  open(); await waitFor(() => expect(mocks.index).toHaveBeenCalled());
  fireEvent.change(await screen.findByRole("combobox", { name: "Search Edra" }), { target: { value: "+20 101 234 5678" } });
  expect(await screen.findByRole("option", { name: /Nour Online/ })).toBeTruthy();
  await waitFor(() => expect(mocks.search).toHaveBeenCalled());
  expect(screen.queryByRole("option", { name: /Create student/ })).toBeNull();
});
it("composes Add student argument by argument, edits the previous one with Backspace and submits once", async () => {
  mocks.create.mockResolvedValue({ ok: true, data: { id: "new-id", version: 1 } });
  await openAndType("add student");
  fireEvent.click(await screen.findByRole("option", { name: /Add student/ }));

  const field = async (label: string) => screen.findByRole("combobox", { name: label });
  fireEvent.change(await field("Name"), { target: { value: "Ahmed Ali" } }); fireEvent.keyDown(await field("Name"), { key: "Tab" });
  fireEvent.change(await field("Student phone"), { target: { value: "0101" } }); fireEvent.keyDown(await field("Student phone"), { key: "Tab" });
  expect(await screen.findByRole("alert")).toBeTruthy();
  fireEvent.change(await field("Student phone"), { target: { value: "" } }); fireEvent.keyDown(await field("Student phone"), { key: "Backspace" });
  expect(((await field("Name")) as HTMLInputElement).value).toBe("Ahmed Ali");
  fireEvent.keyDown(await field("Name"), { key: "Tab" });
  fireEvent.change(await field("Student phone"), { target: { value: "٠١٠٩٨٧٦٥٤٣٢" } }); fireEvent.keyDown(await field("Student phone"), { key: "Tab" });
  fireEvent.change(await field("Parent phone"), { target: { value: "01198765432" } }); fireEvent.keyDown(await field("Parent phone"), { key: "Tab" });
  fireEvent.click(await screen.findByRole("option", { name: /Secondary 1/ }));
  fireEvent.click(await screen.findByRole("option", { name: /Saturday A/ }));
  fireEvent.click(await screen.findByRole("option", { name: /Online only/ }));
  expect(screen.getByRole("button", { name: /name:\s*Ahmed Ali/ })).toBeTruthy();
  fireEvent.click(await screen.findByRole("option", { name: /^Add student/ }));
  await waitFor(() => expect(mocks.create).toHaveBeenCalledTimes(1));
  expect(mocks.create).toHaveBeenCalledWith({ academyId: "academy-id", academicYearId: "year", fullName: "Ahmed Ali", studentPhone: "+201098765432", parentPhone: "+201198765432", levelId: "sec-1", trackId: null, primaryGroupId: "00000000-0000-4000-8000-000000000001", participationType: "online_only" });
  await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  expect(mocks.toast).toHaveBeenCalledWith("Ahmed Ali was added.", expect.objectContaining({ action: expect.objectContaining({ label: "Open" }) }));
});
it("returns a duplicate phone from the server to the phone argument", async () => {
  mocks.create.mockResolvedValue({ ok: false, code: "duplicate_student_phone", message: "Duplicate", fieldErrors: { studentPhone: "Another student this year already uses this student phone number." } });
  await openAndType('/create student name:"Ahmed Ali" phone:01098765432 parent:01198765432 level:"Secondary 1" group:"No group" type:"In person"');
  fireEvent.keyDown(screen.getByRole("combobox", { name: "Search Edra" }), { key: "Enter" });
  expect(await screen.findByRole("button", { name: /name:\s*Ahmed Ali/ })).toBeTruthy();
  fireEvent.click(await screen.findByRole("option", { name: /^Add student/ }));
  expect(await screen.findByText(/already uses this student phone/)).toBeTruthy();
  expect(((await screen.findByRole("combobox", { name: "Student phone" })) as HTMLInputElement).value).toBe("01098765432");
});
it("limits group changes to managers and runs them with the indexed version", async () => {
  mocks.move.mockResolvedValue({ ok: true, data: { changed: [{ id: "nour", version: 4 }], unchanged: [] } });
  mocks.auth.mockReturnValue({ user: { id: "user" }, loading: false, activeAcademy: { id: "academy-id", name: "Academy", slug: "academy", role: "instructor" } });
  const view = render(<QueryClientProvider client={new QueryClient()}><SearchMenu platform="staff" /></QueryClientProvider>);
  fireEvent.click(screen.getByRole("button", { name: "Search and commands" }));
  fireEvent.change(await screen.findByRole("combobox", { name: "Search Edra" }), { target: { value: "/create" } });
  expect(await screen.findByRole("option", { name: /\/create/ })).toBeTruthy();
  fireEvent.change(screen.getByRole("combobox", { name: "Search Edra" }), { target: { value: "/move" } });
  await waitFor(() => expect(screen.queryByRole("option", { name: /\/move/ })).toBeNull());
  expect(screen.queryByRole("option", { name: /suspend/ })).toBeNull();
  view.unmount();
  mocks.auth.mockReturnValue({ user: { id: "user" }, loading: false, activeAcademy: { id: "academy-id", name: "Academy", slug: "academy", role: "admin" } });
  open(); await waitFor(() => expect(mocks.index).toHaveBeenCalled());
  const input = await screen.findByRole("combobox", { name: "Search Edra" });
  fireEvent.change(input, { target: { value: "nour" } });
  await screen.findByRole("option", { name: /Nour Online/ });
  fireEvent.keyDown(input, { key: "ArrowRight" });
  fireEvent.click(await screen.findByRole("option", { name: "Change group" }));
  fireEvent.click(await screen.findByRole("option", { name: /Saturday A/ }));
  fireEvent.click(await screen.findByRole("option", { name: /^Change group/ }));
  await waitFor(() => expect(mocks.move).toHaveBeenCalledWith({ academyId: "academy-id", academicYearId: "year" }, [{ id: "nour", version: 3 }], "00000000-0000-4000-8000-000000000001"));
});
it("shows no student data from an index read for the previous academy", async () => {
  let late: (value: unknown) => void = () => {};
  mocks.index.mockReturnValueOnce(new Promise(resolve => { late = resolve; }));
  const client = new QueryClient();
  const view = render(<QueryClientProvider client={client}><SearchMenu platform="staff" /></QueryClientProvider>);
  await waitFor(() => expect(mocks.index).toHaveBeenCalledTimes(1), { timeout: 4000 });
  mocks.auth.mockReturnValue({ user: { id: "user" }, loading: false, activeAcademy: { id: "other-id", name: "Other", slug: "other", role: "admin" } });
  mocks.index.mockResolvedValue({ ok: true, data: { academicYearId: "year-2", total: 0, nextPage: null, rows: [] } });
  view.rerender(<QueryClientProvider client={client}><SearchMenu platform="staff" /></QueryClientProvider>);
  late({ ok: true, data: { academicYearId: "year", total: 1, nextPage: null, rows: [nour] } });
  mocks.search.mockReturnValue(new Promise(() => {}));
  fireEvent.click(screen.getByRole("button", { name: "Search and commands" }));
  fireEvent.change(await screen.findByRole("combobox", { name: "Search Edra" }), { target: { value: "nour" } });
  await waitFor(() => expect(mocks.index).toHaveBeenCalledWith({ academyId: "other-id", page: 0 }, expect.anything()));
  expect(screen.queryByRole("option", { name: /Nour Online/ })).toBeNull();
});
it("uses the input alone for typed arguments, and Backspace before the first one cancels", async () => {
  await openAndType("/create student");
  fireEvent.keyDown(screen.getByRole("combobox", { name: "Search Edra" }), { key: "Enter" });
  const name = await screen.findByRole("combobox", { name: "Name" });
  fireEvent.change(name, { target: { value: "Ahmed Ali" } });
  expect(screen.queryByRole("option")).toBeNull();
  fireEvent.keyDown(name, { key: "Enter" });
  expect(await screen.findByRole("button", { name: /name:\s*Ahmed Ali/ })).toBeTruthy();
  fireEvent.click(screen.getByRole("button", { name: /Previous/ }));
  fireEvent.change(await screen.findByRole("combobox", { name: "Name" }), { target: { value: "" } });
  fireEvent.keyDown(screen.getByRole("combobox", { name: "Name" }), { key: "Backspace" });
  expect(await screen.findByRole("combobox", { name: "Search Edra" })).toBeTruthy();
});
it("/create takes the type first, continues as that command, and Back returns to the type", async () => {
  await openAndType("/create");
  fireEvent.keyDown(screen.getByRole("combobox", { name: "Search Edra" }), { key: "Enter" });
  await screen.findByRole("combobox", { name: "Type" });
  expect(screen.getByRole("option", { name: /student/ })).toBeTruthy();
  expect(screen.getByRole("option", { name: /schedule/ })).toBeTruthy();
  fireEvent.click(screen.getByRole("option", { name: /group/ }));
  const name = await screen.findByRole("combobox", { name: "Name" });
  expect(screen.getByText("/create group")).toBeTruthy();
  fireEvent.keyDown(name, { key: "Backspace" });
  expect(await screen.findByRole("combobox", { name: "Type" })).toBeTruthy();
});
it("/create with a typed type skips straight to that command", async () => {
  await openAndType("/create sched");
  fireEvent.keyDown(screen.getByRole("combobox", { name: "Search Edra" }), { key: "Enter" });
  await screen.findByRole("combobox", { name: "Name" });
  expect(screen.getByText("/create schedule")).toBeTruthy();
});
it("does not list Create a schedule twice when the palette command is available", async () => {
  await openAndType("schedule");
  expect(screen.getAllByRole("option", { name: /schedule/i }).map(item => item.textContent)).toEqual([expect.stringContaining("Create schedule")]);
});
it("creates a weekly schedule in the palette", async () => {
  mocks.schedule.mockResolvedValue({ ok: true });
  await openAndType('/create schedule name:Physics kind:Weekly for:"Saturday A" days:Saturday,Monday start:4 end:6');
  fireEvent.keyDown(screen.getByRole("combobox", { name: "Search Edra" }), { key: "Enter" });
  fireEvent.keyDown(await screen.findByRole("combobox", { name: "Location" }), { key: "Tab" });
  fireEvent.click(await screen.findByRole("option", { name: /Create schedule/ }));
  await waitFor(() => expect(mocks.schedule).toHaveBeenCalledWith({
    academyId: "academy-id", title: "Physics", kind: "recurring", mandatory: true, location: null, audience: "group",
    groupId: "00000000-0000-4000-8000-000000000001", levelId: null, trackId: null,
    slots: [{ weekday: 6, startsAt: "16:00", endsAt: "18:00" }, { weekday: 1, startsAt: "16:00", endsAt: "18:00" }], sessions: [],
  }));
});
it("opens with suggestions, commands and pages, and no visible Search title", async () => {
  open();
  expect(await screen.findByRole("group", { name: "Commands" })).toBeTruthy();
  expect(screen.getByRole("option", { name: /\/concern/ })).toBeTruthy();
  expect(screen.getByRole("group", { name: "Suggested" })).toBeTruthy();
  expect(screen.getByRole("group", { name: "Pages" })).toBeTruthy();
  expect(screen.getByRole("heading", { name: "Search" }).closest(".sr-only")).toBeTruthy();
});
it("lists /attendance only while a session is live and opens the only one directly", async () => {
  mocks.live.mockResolvedValue({ sessions: [{ id: "s1", scheduleTitle: "Physics", groupName: "Saturday A", levelName: null }], nextCursor: null });
  await openAndType("/att");
  fireEvent.click(await screen.findByRole("option", { name: /\/attendance/ }));
  await waitFor(() => expect(mocks.push).toHaveBeenCalledWith("/academy/attendance/s1"));
});
it("starts a concern at its first message as soon as the people are chosen", async () => {
  await openAndType("/concern Fees");
  fireEvent.keyDown(screen.getByRole("combobox", { name: "Search Edra" }), { key: "Enter" });
  await screen.findByRole("combobox", { name: "People" });
  fireEvent.click(await screen.findByRole("option", { name: /Amal Hany/ }));
  fireEvent.click(await screen.findByRole("option", { name: /Badr Adel/ }));
  fireEvent.keyDown(screen.getByRole("combobox", { name: "People" }), { key: "Tab" });
  // Instant: no confirm step once the last argument is filled.
  await waitFor(() => expect(mocks.startConcern).toHaveBeenCalledWith({ title: "Fees", participantIds: ["amal", "badr"], wholeTeam: false }));
});
it("/suspend lists the types, then instructors and students to pick directly", async () => {
  await openAndType("/suspend");
  expect(await screen.findByText("Suspend students or instructors")).toBeTruthy();
  fireEvent.keyDown(screen.getByRole("combobox", { name: "Search Edra" }), { key: "Enter" });
  await screen.findByRole("combobox", { name: "Type" });
  expect(await screen.findByRole("group", { name: "Instructors" })).toBeTruthy();
  expect(await screen.findByRole("group", { name: "Students" })).toBeTruthy();
  expect(screen.getByRole("option", { name: /^student/ })).toBeTruthy();
  fireEvent.click(await screen.findByRole("option", { name: /Amal Hany/ }));
  expect(await screen.findByText("/suspend instructor")).toBeTruthy();
  expect(screen.getByRole("button", { name: /instructor:\s*Amal Hany/ })).toBeTruthy();
  expect(screen.getByRole("option", { name: /^Suspend/ })).toBeTruthy();
});
it("/suspend with a typed type skips to that command", async () => {
  await openAndType("/suspend stud");
  fireEvent.keyDown(screen.getByRole("combobox", { name: "Search Edra" }), { key: "Enter" });
  expect(await screen.findByRole("combobox", { name: "Student" })).toBeTruthy();
});
it("/role is for Owners and Head Admins and changes a member's role", async () => {
  mocks.role.mockResolvedValue({ ok: true });
  mocks.auth.mockReturnValue({ user: { id: "user" }, loading: false, activeAcademy: { id: "academy-id", name: "Academy", slug: "academy", role: "owner" } });
  await openAndType("/role");
  fireEvent.keyDown(screen.getByRole("combobox", { name: "Search Edra" }), { key: "Enter" });
  fireEvent.click(await screen.findByRole("option", { name: /Amal Hany/ }));
  fireEvent.click(await screen.findByRole("option", { name: /^Head Admin/ }));
  fireEvent.click(await screen.findByRole("option", { name: /^Change role/ }));
  await waitFor(() => expect(mocks.role).toHaveBeenCalledWith("academy-id", "amal", "head_admin"));
  cleanup();
  mocks.auth.mockReturnValue({ user: { id: "user" }, loading: false, activeAcademy: { id: "academy-id", name: "Academy", slug: "academy", role: "admin" } });
  await openAndType("/role");
  expect(await screen.findByText("No commands")).toBeTruthy();
});
it("/academy switches by number, typed or pressed", async () => {
  const setActiveAcademy = vi.fn(), active = { id: "academy-id", name: "Academy", slug: "academy", role: "admin" }, other = { id: "other-id", name: "Other academy", slug: "other", role: "admin" };
  mocks.auth.mockReturnValue({ user: { id: "user" }, loading: false, activeAcademy: active, academies: [active, other], setActiveAcademy });
  await openAndType("/academy 1");
  fireEvent.keyDown(screen.getByRole("combobox", { name: "Search Edra" }), { key: "Enter" });
  expect(setActiveAcademy).toHaveBeenCalledWith(other);
  cleanup(); setActiveAcademy.mockClear();
  await openAndType("/academy");
  fireEvent.keyDown(screen.getByRole("combobox", { name: "Search Edra" }), { key: "Enter" });
  fireEvent.keyDown(await screen.findByLabelText("Find academy"), { key: "1" });
  expect(setActiveAcademy).toHaveBeenCalledWith(other);
});
it("/generate student codes reviews the summary, then generates with its token", async () => {
  const options = { start: null, step: 1, parity: "any" };
  mocks.codeSettings.mockResolvedValue({ enabled: true, defaultPattern: "S####", version: 4, levels: [] });
  mocks.codePreview.mockResolvedValue({ ok: true, data: { settingsVersion: 4, options, token: "t".repeat(32), targets: 12, coded: 2, missing: 10, patterns: [{ pattern: "S####", levelIds: ["sec-1"], missing: 10, available: 9000, examples: ["S0003"] }], missingFormat: [] } });
  mocks.codeGenerate.mockResolvedValue({ ok: true, data: { targets: 12, assigned: 10, skipped: 2, mode: "all", ids: [], settingsVersion: 4, options, order: "name" } });
  await openAndType("/generate");
  fireEvent.keyDown(screen.getByRole("combobox", { name: "Search Edra" }), { key: "Enter" });
  fireEvent.click(await screen.findByRole("option", { name: /student codes/ }));
  fireEvent.click(await screen.findByRole("option", { name: /All students/ }));
  expect(await screen.findByText("10 of 12 students need a code")).toBeTruthy();
  fireEvent.click(screen.getByRole("option", { name: /^Generate codes/ }));
  await waitFor(() => expect(mocks.codeGenerate).toHaveBeenCalledWith(expect.objectContaining({ academyId: "academy-id", mode: "all", ids: [], expectedVersion: 4, previewToken: "t".repeat(32) })));
  expect(mocks.toast).toHaveBeenCalledWith("Generated 10 codes for all students.", expect.anything());
});
it("suspends an instructor the manager may manage", async () => {
  await openAndType("/suspend instructor");
  fireEvent.keyDown(screen.getByRole("combobox", { name: "Search Edra" }), { key: "Enter" });
  expect(await screen.findByRole("option", { name: /Amal Hany/ })).toBeTruthy();
});
it("/msg sends a direct message to staff without opening the concern modal", async () => {
  mocks.direct.mockResolvedValue({ ok: true, concernId: "c1", academyId: "academy-id" });
  await openAndType("/msg");
  fireEvent.keyDown(screen.getByRole("combobox", { name: "Search Edra" }), { key: "Enter" });
  fireEvent.click(await screen.findByRole("option", { name: /Amal Hany/ }));
  const input = await screen.findByRole("combobox", { name: "Message" });
  fireEvent.change(input, { target: { value: "See you at 4" } });
  fireEvent.keyDown(input, { key: "Enter" });
  await waitFor(() => expect(mocks.direct).toHaveBeenCalledWith(expect.objectContaining({ academyId: "academy-id", userId: "amal", body: "See you at 4", mentions: [] })));
  expect(mocks.startConcern).not.toHaveBeenCalled();
  await waitFor(() => expect(mocks.toast).toHaveBeenCalledWith("Message sent to Amal Hany.", undefined));
});
it("does not offer /academy in the student portal and offers student portal commands", async () => {
  mocks.auth.mockReturnValue({ user: { id: "user" }, loading: false, activeAcademy: null });
  render(<QueryClientProvider client={new QueryClient()}><SearchMenu platform="student" academies={[{ name: "A", slug: "a" }, { name: "B", slug: "b" }]} /></QueryClientProvider>);
  fireEvent.click(screen.getByRole("button", { name: "Search and commands" }));
  fireEvent.change(await screen.findByRole("combobox", { name: "Search Edra" }), { target: { value: "/" } });
  expect(screen.queryByRole("option", { name: /\/academy/ })).toBeNull();
  expect(await screen.findByRole("option", { name: /\/my-lessons/ })).toBeTruthy();
  expect(screen.queryByRole("option", { name: /\/attendance/ })).toBeNull();
});
it("/end ends a single live session after confirmation", async () => {
  mocks.live.mockResolvedValue({ sessions: [{ id: "s1", scheduleTitle: "Physics", groupName: "Saturday A", levelName: null }], nextCursor: null });
  mocks.endSession.mockResolvedValue({ ok: true, outcome: "ended" });
  await openAndType("/end");
  fireEvent.keyDown(screen.getByRole("combobox", { name: "Search Edra" }), { key: "Enter" });
  fireEvent.click(await screen.findByRole("option", { name: /^End session/ }));
  await waitFor(() => expect(mocks.endSession).toHaveBeenCalledWith({ academyId: "academy-id", sessionId: "s1" }));
});
it("/present checks a student into a live session", async () => {
  mocks.live.mockResolvedValue({ sessions: [{ id: "s1", scheduleTitle: "Physics", groupName: "Saturday A", levelName: null }], nextCursor: null });
  mocks.checkIn.mockResolvedValue({ ok: true, entry: { status: "present" } });
  await openAndType("/present");
  fireEvent.keyDown(screen.getByRole("combobox", { name: "Search Edra" }), { key: "Enter" });
  fireEvent.click(await screen.findByRole("option", { name: /Nour Online/ }));
  fireEvent.click(await screen.findByRole("option", { name: /^Check in/ }));
  await waitFor(() => expect(mocks.checkIn).toHaveBeenCalledWith({ academyId: "academy-id", sessionId: "s1", annualStudentRecordId: "nour", idempotencyKey: expect.any(String) }));
});
it("/invite instructor invites by phone after confirmation", async () => {
  mocks.invite.mockResolvedValue({ ok: true, invitation: { id: "inv1" } });
  await openAndType("/invite instructor 01012345678");
  fireEvent.keyDown(screen.getByRole("combobox", { name: "Search Edra" }), { key: "Enter" });
  expect(mocks.invite).not.toHaveBeenCalled();
  fireEvent.click(await screen.findByRole("option", { name: /^Send invite/ }));
  await waitFor(() => expect(mocks.invite).toHaveBeenCalledWith({ academyId: "academy-id", phone: "+201012345678", role: "instructor" }));
});

it.each(["/invite", "/invite students"])("%s copies the current student invite link", async command => {
  const link = "https://learn.example.test/invite/student/token";
  enrollment.settings.mockResolvedValue({ ok: true, settings: { enrollmentOpen: false, link } });
  await openAndType(command);
  fireEvent.keyDown(screen.getByRole("combobox", { name: "Search Edra" }), { key: "Enter" });
  if (command === "/invite") {
    expect(await screen.findByRole("option", { name: /^instructor/ })).toBeTruthy();
    expect(enrollment.settings).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("option", { name: /^students/ }));
  }
  await waitFor(() => expect(mocks.toast).toHaveBeenCalledWith("Student invite link copied.", undefined));
  expect(enrollment.settings).toHaveBeenCalledExactlyOnceWith("academy-id");
  expect(enrollment.clipboard).toHaveBeenCalledExactlyOnceWith(link);
  expect(mocks.invite).not.toHaveBeenCalled();
  expect(mocks.push).not.toHaveBeenCalled();
});

it("offers instructors the student link and leaves the clipboard alone when there is no link", async () => {
  mocks.auth.mockReturnValue({ user: { id: "user" }, loading: false, activeAcademy: { id: "academy-id", name: "Academy", slug: "academy", role: "instructor" } });
  enrollment.settings.mockResolvedValue({ ok: true, settings: { link: null } });
  await openAndType("/invite");
  fireEvent.keyDown(screen.getByRole("combobox", { name: "Search Edra" }), { key: "Enter" });
  expect(await screen.findByRole("option", { name: /^students/ })).toBeTruthy();
  expect(screen.queryByRole("option", { name: /^instructor/ })).toBeNull();
  fireEvent.click(screen.getByRole("option", { name: /^students/ }));
  expect((await screen.findByRole("alert")).textContent).toBe("No student invite link is available.");
  expect(enrollment.clipboard).not.toHaveBeenCalled();
});

it("does not copy or report an invite link returned after the academy changes", async () => {
  let finishRead!: (result: unknown) => void;
  enrollment.settings.mockReturnValue(new Promise(resolve => { finishRead = resolve; }));
  await openAndType("/invite students");
  const input = screen.getByRole("combobox", { name: "Search Edra" });
  fireEvent.keyDown(input, { key: "Enter" });
  expect(await screen.findByRole("status", { name: "Working" })).toBeTruthy();
  fireEvent.keyDown(input, { key: "Enter" });
  expect(enrollment.settings).toHaveBeenCalledTimes(1);
  enrollment.inScope.mockReturnValue(false);
  finishRead({ ok: true, settings: { link: "https://learn.example.test/invite/student/token" } });
  await waitFor(() => expect(screen.queryByRole("status", { name: "Working" })).toBeNull());
  expect(enrollment.clipboard).not.toHaveBeenCalled();
  expect(mocks.toast).not.toHaveBeenCalled();
  expect(screen.queryByRole("alert")).toBeNull();
});
