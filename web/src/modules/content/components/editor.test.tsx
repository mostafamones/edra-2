// @vitest-environment jsdom
import type { ReactNode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { TooltipProvider } from "@/components/ui/tooltip";
import type { ContentDetail } from "../data";

const actions = vi.hoisted(() => ({ loadUnit: vi.fn(), loadUnitPanels: vi.fn(), saveUnit: vi.fn(), saveUnitVersion: vi.fn(), changeUnit: vi.fn(), publishUnitEdits: vi.fn(), loadUnitPublication: vi.fn(), scheduleUnitPublication: vi.fn(), cancelUnitPublication: vi.fn() }));
vi.mock("../actions", () => actions);
vi.mock("../media-actions", () => ({ refreshVideo: vi.fn() }));
vi.mock("@/modules/auth/components/provider", () => ({ useAuth: () => ({ activeAcademy: { id: "academy" }, user: { id: "author" } }) }));
vi.mock("@/modules/auth/components/academy-gate", () => ({ AcademyGate: ({ children }: { children: (academy: { id: string }) => ReactNode }) => children({ id: "academy" }) }));
vi.mock("@/modules/assessments", () => ({ AssessmentDateTime: ({ id, value, onChange }: { id: string; value: string; onChange: (value: string) => void }) => <input id={id} aria-label="Publish at" value={value} onChange={e => onChange(e.target.value)} /> }));
vi.mock("@/modules/navigation", () => ({ useCanonicalHref: () => (href: string) => href }));
vi.mock("@/components/shared/link", () => ({ default: ({ href, children, ...props }: { href: string; children: ReactNode }) => <a href={href} {...props}>{children}</a> }));
vi.mock("@/components/shared/breadcrumb-title", () => ({ useBreadcrumbTitle: vi.fn() }));
vi.mock("@/components/shared/header-actions", () => ({ HeaderActions: ({ children }: { children: ReactNode }) => children }));
const upload = vi.hoisted(() => ({ start: vi.fn() }));
vi.mock("./uploader", () => ({ MaterialUploader: () => null, TILE: "", TileIcon: () => null, isVideo: (file: File) => file.type.startsWith("video/"),
  useMaterialUpload: () => ({ busy: false, progress: 0, error: "", pending: null, start: upload.start, retry: vi.fn() }) }));
vi.mock("./preview", () => ({ MaterialPreview: () => null, ACTION: "" }));
vi.mock("./assessment-picker", () => ({ AssessmentPicker: () => null }));
vi.mock("./reuse", () => ({ ReuseMaterial: () => null }));
vi.mock("./uploads", () => ({ UploadedFiles: () => null }));
const access = vi.hoisted(() => ({ load: vi.fn(() => ({})) }));
vi.mock("../access/manager", () => ({ UnitAccessPanel: () => <p>Access panel</p>, AccessSearch: () => null, accessOptions: () => ({ queryKey: ["access"], queryFn: access.load }) }));
vi.mock("../requirements/editor", () => ({ UnitRequirements: () => null, requirementOptions: () => ({ queryKey: ["requirements"], queryFn: () => ({}) }) }));
vi.mock("../field-actions", async importActual => ({ ...await importActual<object>(), useUnitFields: () => ({ data: [] }), useUnitTypes: () => ({ data: [] }) }));
vi.mock("@/modules/labels", async importActual => ({ ...await importActual<object>(), useLabels: () => ({ data: [] }) }));

import { ContentEditorPage } from "./editor";

function detail(): ContentDetail {
  return {
    unit: { id: "unit", academy_id: "academy", program_id: "program", created_by: "author", updated_at: "2026-10-21T00:00:00Z", version: 5,
      state: "published", published_revision: 1, published_version: 5, review_requested_at: null,
      draft: { title: "Revision", description: "", accessDays: 7, items: [] } },
    program: { academic_years: { start_year: 2026, closed_at: null } }, programLabel: "First Secondary",
    assets: [], feedback: [], revisions: [], labelIds: [], userId: "author", manager: false,
  } as unknown as ContentDetail;
}

const lesson = { id: "00000000-0000-4000-8000-000000000005", kind: "explanation" as const, title: "Revision video", assetId: "00000000-0000-4000-8000-000000000006" };
function withLesson(data = detail()) { data.unit.draft.items = [lesson]; return data; }

function open(data: ContentDetail) {
  actions.loadUnit.mockResolvedValue(data);
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(<QueryClientProvider client={client}><TooltipProvider><ContentEditorPage unitId="unit" /></TooltipProvider></QueryClientProvider>);
}

beforeEach(() => {
  vi.clearAllMocks();
  // jsdom has no ResizeObserver; the floating history sheet observes the sidebar inset.
  globalThis.ResizeObserver ??= class { observe() {} unobserve() {} disconnect() {} };
  actions.saveUnit.mockResolvedValue({ ok: true, value: undefined });
  actions.changeUnit.mockResolvedValue({ ok: true, value: undefined });
  actions.publishUnitEdits.mockResolvedValue({ ok: true, value: undefined });
  actions.loadUnitPublication.mockResolvedValue({ ok: true, value: { schedule: null, candidate: null } });
  actions.saveUnitVersion.mockResolvedValue({ ok: true, value: undefined });
  actions.loadUnitPanels.mockResolvedValue({ history: { ok: true, value: { drafts: [], revisions: [] } }, assessments: { ok: true, value: [] }, sources: { ok: true, value: [] } });
});
afterEach(cleanup);

describe("published unit maintenance", () => {
  it("starts loading panel data without blocking the unit or waiting for a panel to open", async () => {
    actions.loadUnitPanels.mockReturnValue(new Promise(() => {}));
    open(detail());
    expect(await screen.findByRole("heading", { level: 1, name: "Revision" })).toBeTruthy();
    await waitFor(() => expect(actions.loadUnitPanels).toHaveBeenCalledWith("academy", "unit"));
    expect(screen.queryByRole("dialog")).toBeNull();
  });
  it("loads students only once the view switch is reached for, and keeps them after the first visit", async () => {
    open(detail());
    const students = await screen.findByRole("radio", { name: "Students" });
    expect(access.load).not.toHaveBeenCalled();
    expect(screen.queryByText("Access panel")).toBeNull();
    fireEvent.pointerEnter(students.closest("[role=radiogroup]")!.parentElement!);
    await waitFor(() => expect(access.load).toHaveBeenCalledTimes(1));
    fireEvent.click(students);
    expect(await screen.findByText("Access panel")).toBeTruthy();
    fireEvent.click(screen.getByRole("radio", { name: /Material/ }));
    expect(screen.getByText("Access panel")).toBeTruthy();
  });
  it("publishes unsaved manager edits in one action without a separate draft save", async () => {
    open({ ...withLesson(), userId: "manager", manager: true });
    fireEvent.change(await screen.findByDisplayValue("Revision video"), { target: { value: "Updated lesson" } });
    fireEvent.click(screen.getByRole("button", { name: "Publish changes" }));
    await waitFor(() => expect(actions.publishUnitEdits).toHaveBeenCalledWith(expect.objectContaining({ version: 5, document: expect.objectContaining({ items: [{ ...lesson, title: "Updated lesson" }] }) })));
    expect(actions.saveUnit).not.toHaveBeenCalled();
    expect(actions.changeUnit).not.toHaveBeenCalled();
  });
  it("keeps local edits when publication fails", async () => {
    actions.publishUnitEdits.mockResolvedValue({ ok: false, message: "Video is still processing." });
    open({ ...withLesson(), userId: "manager", manager: true });
    fireEvent.change(await screen.findByDisplayValue("Revision video"), { target: { value: "Keep this edit" } });
    fireEvent.click(screen.getByRole("button", { name: "Publish changes" }));
    await screen.findByText("Video is still processing.");
    expect(screen.getByDisplayValue("Keep this edit")).toBeTruthy();
    expect(actions.saveUnit).not.toHaveBeenCalled();
    expect(actions.loadUnit).toHaveBeenCalledTimes(1);
  });
  it("publishes an already saved draft through the existing publication action", async () => {
    open({ ...detail(), userId: "manager", manager: true });
    fireEvent.click(await screen.findByRole("button", { name: "Publish changes" }));
    await waitFor(() => expect(actions.changeUnit).toHaveBeenCalledWith(expect.objectContaining({ version: 5, action: "publish" })));
    expect(actions.publishUnitEdits).not.toHaveBeenCalled();
  });
  it("lets the author change duration in the draft without offering publication", async () => {
    const data = detail(); data.unit.draft.accessDays = 44;
    open(data);
    fireEvent.click(await screen.findByRole("button", { name: "Settings" }));
    const duration = await screen.findByLabelText("Days");
    expect((duration as HTMLInputElement).disabled).toBe(false);
    expect(screen.queryByRole("button", { name: "Publish changes" })).toBeNull();
    fireEvent.change(duration, { target: { value: "45" } });
    await waitFor(() => expect(actions.saveUnit).toHaveBeenCalledWith(expect.objectContaining({ version: 5, document: expect.objectContaining({ accessDays: 45 }) })), { timeout: 2000 });
    expect(await screen.findByRole("status", { name: "Saved" })).toBeTruthy();
  });

  it("autosaves a title once its field loses focus and undoes back to the previous save", async () => {
    open(withLesson());
    // Each save bumps the unit version, as the database does.
    let version = 5;
    actions.loadUnit.mockImplementation(async () => { const data = withLesson(); data.unit.version = version; return data; });
    actions.saveUnit.mockImplementation(async () => { version++; return { ok: true, value: undefined }; });
    const title = await screen.findByDisplayValue("Revision video");
    title.focus();
    fireEvent.change(title, { target: { value: "Renamed" } });
    await new Promise(resolve => setTimeout(resolve, 1000));
    expect(actions.saveUnit).not.toHaveBeenCalled();
    fireEvent.keyDown(title, { key: "Enter" });
    await waitFor(() => expect(actions.saveUnit).toHaveBeenCalledWith(expect.objectContaining({ document: expect.objectContaining({ items: [{ ...lesson, title: "Renamed" }] }) })), { timeout: 2000 });
    const undo = screen.getByRole("button", { name: "Undo" });
    await waitFor(() => expect((undo as HTMLInputElement).disabled).toBe(false));
    fireEvent.click(undo);
    expect(screen.getByDisplayValue("Revision video")).toBeTruthy();
    await waitFor(() => expect(actions.saveUnit).toHaveBeenLastCalledWith(expect.objectContaining({ document: expect.objectContaining({ items: [lesson] }) })), { timeout: 2000 });
    await waitFor(() => expect((screen.getByRole("button", { name: "Undo" }) as HTMLButtonElement).disabled).toBe(true));
  });

  it("lets the author submit an already published unit for review", async () => {
    open(detail());
    fireEvent.click(await screen.findByRole("button", { name: "Submit for review" }));
    await waitFor(() => expect(actions.changeUnit).toHaveBeenCalledWith(expect.objectContaining({ unitId: "unit", version: 5, action: "submit" })));
  });

  it("keeps another instructor's unit read-only", async () => {
    open({ ...detail(), userId: "other-instructor" });
    fireEvent.click(await screen.findByRole("button", { name: "Settings" }));
    const duration = await screen.findByLabelText("Duration");
    expect((duration as HTMLButtonElement).disabled).toBe(true);
    expect(screen.queryByRole("button", { name: "Undo" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Submit for review" })).toBeNull();
  });

  it("keeps an author's closed-year unit read-only", async () => {
    const data = detail();
    data.program.academic_years.closed_at = "2026-10-21T00:00:00Z";
    open(data);
    fireEvent.click(await screen.findByRole("button", { name: "Settings" }));
    expect((await screen.findByLabelText("Duration") as HTMLButtonElement).disabled).toBe(true);
    expect(screen.queryByRole("button", { name: "Submit for review" })).toBeNull();
  });

  it("offers a manager publishing instead of submitting for review", async () => {
    open({ ...detail(), userId: "manager", manager: true });
    expect(await screen.findByRole("button", { name: "Publish changes" })).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Submit for review" })).toBeNull();
  });

  it("offers neither publishing nor review when the draft matches the live publication", async () => {
    const data = { ...detail(), userId: "manager", manager: true };
    data.revisions = [{ revision: 1, document: data.unit.draft, published_at: "2026-10-21T00:00:00Z" }] as typeof data.revisions;
    open(data);
    await screen.findByRole("heading", { level: 1, name: "Revision" });
    expect(screen.queryByRole("button", { name: "Publish changes" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Submit for review" })).toBeNull();
  });

  it("archives from the unit sheet's settings", async () => {
    open({ ...detail(), userId: "manager", manager: true });
    fireEvent.click(await screen.findByRole("button", { name: "Settings" }));
    fireEvent.click(await within(await screen.findByRole("dialog")).findByRole("button", { name: "Archive unit" }));
    fireEvent.click(within(await screen.findByRole("alertdialog")).getByRole("button", { name: "Archive unit" }));
    await waitFor(() => expect(actions.changeUnit).toHaveBeenCalledWith(expect.objectContaining({ action: "archive" })));
  });

  describe("answers dropped on an assessment", () => {
    const assessment = { id: "00000000-0000-4000-8000-000000000001", kind: "assessment" as const, title: "Homework", assessmentKind: "assignment" as const, assessmentId: "00000000-0000-4000-8000-000000000002" };
    const video = { id: "00000000-0000-4000-8000-000000000003", kind: "explanation" as const, title: "Walkthrough", assetId: "00000000-0000-4000-8000-000000000004" };
    function withItems() { const data = detail(); data.unit.draft.items = [video, assessment]; return data; }
    const row = (title: string) => screen.getByDisplayValue(title).closest("[draggable]")!;
    const internal = { types: ["text/plain"], files: [], setData: () => {} };

    it("turns a dragged material into the assessment's answer in the draft, without a prompt", async () => {
      open(withItems());
      await screen.findByDisplayValue("Homework");
      fireEvent.dragStart(row("Walkthrough"), { dataTransfer: internal });
      fireEvent.drop(row("Homework"), { dataTransfer: internal });
      expect(await screen.findByRole("list", { name: "Answers for Homework" })).toBeTruthy();
      expect(screen.queryByRole("alertdialog")).toBeNull();
      await waitFor(() => expect(actions.saveUnit).toHaveBeenCalledWith(expect.objectContaining({ document: expect.objectContaining({
        items: [assessment, { ...video, kind: "answer", assessmentKind: "assignment", assessmentId: assessment.assessmentId }] }) })), { timeout: 2000 });
    });

    it("moves the selected material with the arrow keys and offers its controls in the bar", async () => {
      open(withItems());
      await screen.findByDisplayValue("Homework");
      fireEvent.pointerDown(row("Walkthrough"));
      const bar = await screen.findByRole("region", { name: "Selected material" });
      expect(within(bar).getByRole("img", { name: "Explanation video" })).toBeTruthy();
      fireEvent.keyDown(document.body, { key: "ArrowDown" });
      fireEvent.keyDown(document.body, { key: "Escape" });
      expect(screen.queryByRole("region", { name: "Selected material" })).toBeNull();
      await waitFor(() => expect(actions.saveUnit).toHaveBeenCalledWith(expect.objectContaining({ document: expect.objectContaining({ items: [assessment, video] }) })), { timeout: 2000 });
    });

    it("uploads a dropped document straight away as the assessment's answer", async () => {
      open(withItems());
      await screen.findByDisplayValue("Homework");
      const file = new File(["%PDF"], "Solutions.pdf", { type: "application/pdf" });
      fireEvent.drop(row("Homework"), { dataTransfer: { files: [file], types: ["Files"] } });
      expect(upload.start).toHaveBeenCalledWith(file, assessment);
    });
  });
});

describe("scheduled publication", () => {
  const manager = () => ({ ...detail(), manager: true, userId: "author", unit: { ...detail().unit, published_version: 4 }, revisions: [{ revision: 1, document: { title: "Live", description: "", accessDays: 7, items: [] }, published_at: "2026-10-20T00:00:00Z" }] }) as unknown as ContentDetail;

  it("never reads or offers scheduling for instructors", async () => {
    open(detail());
    await screen.findByRole("heading", { level: 1, name: "Revision" });
    expect(screen.queryByRole("button", { name: "Schedule" })).toBeFalsy();
    await waitFor(() => expect(actions.loadUnitPanels).toHaveBeenCalled());
    expect(actions.loadUnitPublication).not.toHaveBeenCalled();
  });

  it("offers saving a version beside Publish on a published unit", async () => {
    actions.loadUnitPanels.mockResolvedValue({ history: { ok: true, value: { drafts: [{ kind: "saved", document: detail().unit.draft, at: "2026-10-21T00:00:00Z", by: { id: "author", name: "Mona" } }], revisions: [] } }, assessments: { ok: true, value: [] }, sources: { ok: true, value: [] } });
    open(manager());
    fireEvent.click(await screen.findByRole("button", { name: "History" }));
    fireEvent.click(await screen.findByRole("button", { name: "Save version" }));
    await waitFor(() => expect(actions.saveUnitVersion).toHaveBeenCalledWith({ academyId: "academy", unitId: "unit", version: 5 }));
    expect(screen.getByRole("button", { name: "Publish" })).toBeTruthy();
  });

  it("opens scheduling from the header without the history sheet", async () => {
    actions.loadUnitPublication.mockResolvedValue({ ok: true, value: { schedule: null, candidate: { unitVersion: 5 } } });
    open(manager());
    const schedule = await screen.findByRole("button", { name: "Schedule" });
    await waitFor(() => expect((schedule as HTMLButtonElement).disabled).toBe(false));
    fireEvent.click(schedule);
    expect(await screen.findByRole("dialog", { name: "Schedule publication" })).toBeTruthy();
    expect(screen.queryByText("Version history")).toBeFalsy();
  });

});
