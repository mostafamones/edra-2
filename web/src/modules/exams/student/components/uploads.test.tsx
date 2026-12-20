// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { ExamUploads, type UploadRow } from "./uploads";

const handlers = () => ({ onChoose: vi.fn(), onRetry: vi.fn(), onRemove: vi.fn(), onReload: vi.fn() });
afterEach(cleanup);

it("distinguishes an upload awaiting verification from an accepted file and a retryable failure", () => {
  const actions = handlers();
  const rows: UploadRow[] = [
    { id: "first", name: "page.pdf", status: "accepted", size: 2048 },
    { id: "second", name: "graph.jpg", status: "uploading", progress: 1 },
    { id: "third", name: "essay.pdf", status: "failed", problem: "Upload failed" },
  ];
  render(<ExamUploads rows={rows} loading={false} disabled={false} {...actions} />);
  expect(screen.getAllByText("2 KB")).toHaveLength(1);
  expect(screen.getByText("Checking file…")).toBeTruthy();
  expect(screen.getByRole("alert").textContent).toBe("Upload failed");
  fireEvent.click(screen.getByRole("button", { name: "Retry essay.pdf" }));
  expect(actions.onRetry).toHaveBeenCalledWith("third");
  fireEvent.click(screen.getByRole("button", { name: "Remove page.pdf" }));
  expect(actions.onRemove).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole("button", { name: "Remove file" }));
  expect(actions.onRemove).toHaveBeenCalledWith("first");
});

it("allows removal at capacity but locks every file action after editing stops", () => {
  const actions = handlers();
  const rows = Array.from({ length: 20 }, (_, i) => ({ id: String(i), name: `${i}.pdf`, status: "accepted" as const }));
  const rendered = render(<ExamUploads rows={rows} loading={false} disabled={false} {...actions} />);
  expect(screen.getByRole<HTMLButtonElement>("button", { name: "Add files" }).disabled).toBe(true);
  expect(screen.getByRole<HTMLButtonElement>("button", { name: "Remove 0.pdf" }).disabled).toBe(false);
  rendered.rerender(<ExamUploads rows={rows} loading={false} disabled {...actions} />);
  expect(screen.getAllByRole<HTMLButtonElement>("button").every((button) => button.disabled)).toBe(true);
});
