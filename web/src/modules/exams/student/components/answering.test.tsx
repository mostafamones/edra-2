// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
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
  expect(screen.getByText("1 of 2 answered")).toBeTruthy();
  const map = screen.getByRole("navigation", { name: "Questions" });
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
