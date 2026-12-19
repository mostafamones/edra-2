// @vitest-environment jsdom
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { ReceivedExamFiles } from "./received";
import type { Exam } from "../../types";

const actions = vi.hoisted(() => ({ listExamReceivedFiles: vi.fn(), signExamReceivedFile: vi.fn() }));
vi.mock("../../uploads", () => actions);
vi.mock("@/modules/auth", () => ({ useAcademyScope: () => () => true }));
const exam = { id: "exam", parts: [{ id: "part", title: "Working" }] } as Exam;
function show() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(<QueryClientProvider client={client}>
    <ReceivedExamFiles academyId="academy" exam={exam} recordId="record" submissionId="submission" />
  </QueryClientProvider>);
}
afterEach(() => { cleanup(); vi.unstubAllGlobals(); vi.clearAllMocks(); });

it("lists accepted files by part and requests a fresh link only when opened", async () => {
  actions.listExamReceivedFiles.mockResolvedValueOnce({ ok: true, data: { files: [
    { id: "pdf", partId: "part", name: "answer.pdf", mime: "application/pdf" },
    { id: "heic", partId: "part", name: "diagram.heic", mime: "image/heic" },
  ] } });
  actions.signExamReceivedFile.mockResolvedValueOnce({ ok: true, data: { url: "https://example.test/temporary" } });
  const replace = vi.fn();
  vi.stubGlobal("open", () => ({ location: { replace } }));
  show();
  expect(await screen.findByText("Working · 2 files")).toBeTruthy();
  expect(actions.listExamReceivedFiles).toHaveBeenCalledWith({ academyId: "academy", examId: "exam", recordId: "record" });
  expect(actions.signExamReceivedFile).not.toHaveBeenCalled();
  expect(screen.getByRole("button", { name: "Download diagram.heic" })).toBeTruthy();
  fireEvent.click(screen.getByRole("button", { name: "Open answer.pdf" }));
  await waitFor(() => expect(replace).toHaveBeenCalledWith("https://example.test/temporary"));
  expect(actions.signExamReceivedFile).toHaveBeenCalledWith({ academyId: "academy", fileId: "pdf" });
});

it("recovers a failed read without rendering a blank attachment panel", async () => {
  actions.listExamReceivedFiles.mockResolvedValueOnce({ ok: false, message: "Unavailable" }).mockResolvedValueOnce({ ok: true, data: { files: [] } });
  show();
  fireEvent.click(await screen.findByRole("button", { name: "Retry submitted files" }));
  await waitFor(() => expect(screen.queryByRole("button")).toBeNull());
  expect(screen.queryByRole("region", { name: "Submitted files" })).toBeNull();
});
