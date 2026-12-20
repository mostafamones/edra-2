// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, renderHook, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

import type { StudentExamAnswering } from "../types";

const ids = ["q1", "q2", "q3"];
const doc = (): StudentExamAnswering => ({
  accountId: "account", title: "Algebra final", instructions: "Show your working.", serverNow: new Date().toISOString(),
  attempt: { id: "attempt", startedAt: new Date().toISOString(), deadlineAt: new Date(Date.now() + 1_800_000).toISOString(), cutoffAt: new Date(Date.now() + 1_800_000).toISOString(),
    departureCount: 0, answersVersion: 0, finalizedAt: null, finalizationReason: null, superseded: false },
  editor: { generation: 1, expiresAt: new Date(Date.now() + 45_000).toISOString(), heartbeatSeconds: 10, leaseSeconds: 45 },
  // Question 2 is excluded: the map and headings keep the authored numbers 1 and 3.
  parts: [{ id: "part", kind: "written_work", title: "Part A", instructions: "", questions: ids.map((id, index) => ({
    id, number: index + 1, kind: "written_work", partId: "part", prompt: `Prompt ${index + 1}`, excluded: id === "q2", choices: [],
  })) }], answers: { q1: { choiceId: null, text: "x = 2" } }, departures: [], excludedQuestionIds: ["q2"],
});

const uploadActions = vi.hoisted(() => ({
  listExamUploads: vi.fn(async () => ({ ok: true, data: { files: [] as { id: string; partId: string; name: string; state: string }[] } })),
  startExamUpload: vi.fn(), finishExamUpload: vi.fn(), removeExamUpload: vi.fn(),
}));
vi.mock("../../uploads", () => uploadActions);
vi.mock("../answering/api", () => ({ answeringApi: () => ({
  read: async () => ({ ok: true, kind: "state", state: doc() }),
  heartbeat: async () => ({ ok: false, code: "unavailable", message: "" }),
  claim: async () => ({ ok: false, code: "unavailable", message: "" }),
  release: async () => ({ ok: true, kind: "released" }),
  save: async () => ({ ok: false, code: "unavailable", message: "" }),
  submit: async () => ({ ok: false, code: "unavailable", message: "" }),
  departure: async () => ({ ok: false, code: "unavailable", message: "" }),
}) }));
vi.mock("../answering/journal", async (original) => {
  const rows = new Map<string, unknown>();
  return { ...(await original<object>()), indexedDbJournal: {
    get: async (key: string) => rows.get(key), put: async (key: string, value: unknown) => { rows.set(key, value); },
    delete: async (key: string) => { rows.delete(key); }, keys: async () => [...rows.keys()],
  } };
});

import type { AnsweringController } from "../answering/controller";
import { useExamFiles } from "./use-exam-files";
import { ExamDepartureMonitor } from "../departures/signals";
import { FullscreenExamAnswering } from "./fullscreen";

const fetchSpy = vi.fn(async () => new Response("{}"));
beforeEach(() => {
  vi.stubGlobal("fetch", fetchSpy);
  vi.stubGlobal("matchMedia", (query: string) => ({ matches: false, media: query, addEventListener() {}, removeEventListener() {} }));
  vi.stubGlobal("ResizeObserver", class { observe() {} unobserve() {} disconnect() {} });
  Object.defineProperty(document, "fullscreenElement", { configurable: true, value: document.documentElement });
  Object.defineProperty(document, "visibilityState", { configurable: true, value: "visible" });
});
afterEach(() => { cleanup(); vi.unstubAllGlobals(); fetchSpy.mockClear(); localStorage.clear(); sessionStorage.clear(); });

function mount() {
  const monitor = new ExamDepartureMonitor({ accountId: "account", academyId: "academy", examId: "exam", attemptId: "attempt", token: "token", generation: 1 });
  monitor.start();
  render(<FullscreenExamAnswering departures={monitor} academyId="academy" examId="exam" attempt={doc().attempt}
    editor={{ status: "claimed", token: "token", generation: 1, heartbeatSeconds: 10 } as never} onFinished={() => {}} />);
  return monitor;
}

it("keeps authored numbers, counts only answerable questions and focuses a question picked from the map", async () => {
  mount();
  expect(await screen.findByRole("heading", { name: "Question 1" })).toBeTruthy();
  const map = screen.getByRole("navigation", { name: "Questions" });
  expect(map.parentElement?.textContent).toContain("Answered 1 / 2");
  expect(within(map).getAllByRole("button").map((button) => button.textContent)).toEqual(["1", "3"]);
  fireEvent.click(within(map).getByRole("button", { name: "Question 3, unanswered" }));
  const heading = await screen.findByRole("heading", { name: "Question 3" });
  await waitFor(() => expect(document.activeElement).toBe(heading));
  // The last answerable question turns Next into Submit; the map keeps its own Submit.
  expect(screen.queryByRole("button", { name: /^Next/ })).toBeNull();
  expect(screen.getAllByRole("button", { name: "Submit exam" })).toHaveLength(2);
});

it("does not count picking questions, instructions, the submit confirmation or focus loss as departures", async () => {
  const monitor = mount();
  const map = await screen.findByRole("navigation", { name: "Questions" });
  fireEvent.click(within(map).getByRole("button", { name: "Question 3, unanswered" }));
  fireEvent.click(screen.getByRole("button", { name: "Instructions" }));
  expect(await screen.findByText("Show your working.")).toBeTruthy();
  fireEvent.keyDown(document.activeElement!, { key: "Escape" });
  fireEvent.click(screen.getAllByRole("button", { name: "Submit exam" })[0]);
  expect(await screen.findByRole("alertdialog", { name: "Submit exam?" })).toBeTruthy();
  fireEvent.click(screen.getByRole("button", { name: "Return" }));
  window.dispatchEvent(new Event("blur"));
  expect(monitor.getSnapshot()).toMatchObject({ blocked: false, count: 0 });
  expect(fetchSpy).not.toHaveBeenCalled();
  monitor.finish();
});

it("keeps accepted part files alongside written answers across question navigation", async () => {
  uploadActions.listExamUploads.mockResolvedValueOnce({ ok: true, data: { files: [
    { id: "file", partId: "part", name: "My proof.pdf", state: "complete" },
  ] } });
  const monitor = mount();
  expect(await screen.findByText("My proof.pdf")).toBeTruthy();
  expect(screen.getByRole("navigation", { name: "Questions" }).parentElement?.textContent).toContain("Answered 2 / 2");
  expect(screen.getByDisplayValue("x = 2")).toBeTruthy();
  fireEvent.click(screen.getByRole("button", { name: "Question 3, answered" }));
  fireEvent.click(await screen.findByRole("button", { name: "Write answer" }));
  expect(screen.getByRole("textbox")).toBeTruthy();
  expect(screen.getByText("My proof.pdf")).toBeTruthy();
  expect(screen.getByRole("button", { name: "Add files" })).toBeTruthy();
  monitor.finish();
});

it("keeps a recovered pending upload out of progress and prevents manual submission until removed", async () => {
  uploadActions.listExamUploads.mockResolvedValueOnce({ ok: true, data: { files: [
    { id: "file", partId: "part", name: "unfinished.pdf", state: "pending" },
  ] } });
  uploadActions.removeExamUpload.mockResolvedValueOnce({ ok: true, data: { fileId: "file" } });
  const monitor = mount();
  expect(await screen.findByText("Upload incomplete")).toBeTruthy();
  expect(screen.getByRole("navigation", { name: "Questions" }).parentElement?.textContent).toContain("Answered 1 / 2");
  // Answer saves are reported independently of file transfers; the submit dialog carries the upload warning.
  expect(screen.getByText("All answers saved")).toBeTruthy();
  fireEvent.click(screen.getAllByRole("button", { name: "Submit exam" })[0]);
  expect(await screen.findByText(/incomplete upload in Part A/)).toBeTruthy();
  expect(screen.getByRole<HTMLButtonElement>("button", { name: "Submit" }).disabled).toBe(true);
  fireEvent.click(screen.getByRole("button", { name: "Return" }));
  fireEvent.click(screen.getByRole("button", { name: "Remove unfinished.pdf" }));
  await waitFor(() => expect(screen.queryByText("unfinished.pdf")).toBeNull());
  expect(uploadActions.removeExamUpload).toHaveBeenCalledWith({ academyId: "academy", examId: "exam", token: "token", generation: 1, fileId: "file" });
  monitor.finish();
});

it("retries confirmation of the same file without registering or uploading it twice", async () => {
  const file = new File(["proof"], "proof.pdf", { type: "application/pdf" });
  const put = vi.fn();
  vi.stubGlobal("XMLHttpRequest", class {
    upload = {};
    open = vi.fn();
    setRequestHeader = vi.fn();
    status = 200;
    onload = () => {};
    send() { put(); this.onload(); }
  });
  uploadActions.startExamUpload.mockResolvedValueOnce({ ok: true, data: { fileId: "upload-1", url: "https://example.test/put" } });
  uploadActions.finishExamUpload.mockRejectedValueOnce(new Error("Offline")).mockResolvedValueOnce({ ok: true, data: {
    file: { id: "upload-1", partId: "part", name: file.name, size: 2048, state: "complete" },
  } });
  const monitor = mount();
  await waitFor(() => expect(screen.getByRole<HTMLButtonElement>("button", { name: "Add files" }).disabled).toBe(false));
  fireEvent.change(document.querySelector('input[type="file"]')!, { target: { files: [file] } });
  fireEvent.click(await screen.findByRole("button", { name: "Retry proof.pdf" }));
  expect(await screen.findByText("2 KB")).toBeTruthy();
  expect(uploadActions.startExamUpload).toHaveBeenCalledOnce();
  expect(put).toHaveBeenCalledOnce();
  expect(uploadActions.finishExamUpload).toHaveBeenCalledTimes(2);
  expect(uploadActions.finishExamUpload.mock.calls[0]).toEqual(uploadActions.finishExamUpload.mock.calls[1]);
  monitor.finish();
});

it("finishes an upload recovered after refresh without needing to pick the file again", async () => {
  const file = { id: "pending", partId: "part", name: "recovered.pdf", size: 2048, state: "pending" };
  uploadActions.listExamUploads.mockResolvedValueOnce({ ok: true, data: { files: [file] } });
  uploadActions.finishExamUpload.mockResolvedValueOnce({ ok: true, data: { file: { ...file, state: "complete" } } });
  const monitor = mount();
  fireEvent.click(await screen.findByRole("button", { name: "Finish recovered.pdf" }));
  expect(await screen.findByText("2 KB")).toBeTruthy();
  expect(uploadActions.finishExamUpload).toHaveBeenLastCalledWith({ academyId: "academy", examId: "exam", token: "token", generation: 1, fileId: file.id });
  monitor.finish();
});

it("blocks submission after a file list failure and lets the student refresh from confirmation", async () => {
  uploadActions.listExamUploads.mockRejectedValueOnce(new Error("Offline"));
  const monitor = mount();
  await screen.findByText("Couldn’t load files. Try again.");
  fireEvent.click(screen.getAllByRole("button", { name: "Submit exam" })[0]);
  const dialog = within(await screen.findByRole("alertdialog"));
  expect(dialog.getByRole<HTMLButtonElement>("button", { name: "Submit" }).disabled).toBe(true);
  fireEvent.click(dialog.getByRole("button", { name: "Refresh files" }));
  await waitFor(() => expect(screen.getByRole<HTMLButtonElement>("button", { name: "Add files" }).disabled).toBe(false));
  fireEvent.click(screen.getAllByRole("button", { name: "Submit exam" })[0]);
  expect((await screen.findByRole<HTMLButtonElement>("button", { name: "Submit" })).disabled).toBe(false);
  monitor.finish();
});

it("retains a failed selection across a new claim and reconciles a lost finish response", async () => {
  let generation = 1;
  const controller = { currentToken: () => "token", currentGeneration: () => generation, canReadImages: () => true, editable: true } as AnsweringController;
  const { result, rerender } = renderHook(() => useExamFiles(controller, "academy", "exam", true));
  const part = () => result.current.forPart("part");
  await waitFor(() => expect(part().loading).toBe(false));
  uploadActions.startExamUpload.mockResolvedValueOnce({ ok: false, code: "idempotency_conflict", message: "Try again." });
  const file = new File(["proof"], "proof.pdf", { type: "application/pdf" });
  act(() => part().onChoose([file]));
  await waitFor(() => expect(part().rows[0]?.status).toBe("failed"));
  const rejected = uploadActions.startExamUpload.mock.lastCall?.[0].key;
  generation++;
  rerender();
  await waitFor(() => expect(part().rows[0]?.status).toBe("failed"));
  expect(part().rows[0].local).toBe(file);
  expect(part().rows[0].id).not.toBe(rejected);
  vi.stubGlobal("XMLHttpRequest", class {
    upload = {};
    open = vi.fn();
    setRequestHeader = vi.fn();
    status = 503;
    onload = () => {};
    send() { this.onload(); }
  });
  uploadActions.startExamUpload.mockResolvedValueOnce({ ok: true, data: { fileId: "registered", url: "https://example.test/put" } });
  uploadActions.finishExamUpload.mockRejectedValueOnce(new Error("Offline"));
  act(() => part().onRetry(part().rows[0].id));
  await waitFor(() => expect(part().rows[0]?.sent).toBe(false));
  uploadActions.listExamUploads.mockResolvedValueOnce({ ok: true, data: { files: [
    { id: "registered", partId: "part", name: file.name, state: "complete" },
  ] } });
  generation++;
  rerender();
  await waitFor(() => expect(part().rows[0]?.status).toBe("accepted"));
  expect(part().rows).toHaveLength(1);
  expect(result.current.unfinished).toBeUndefined();
});
