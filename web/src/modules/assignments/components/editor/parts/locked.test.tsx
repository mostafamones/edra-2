// @vitest-environment jsdom
import { cleanup, render, screen } from "@testing-library/react";
import { FormProvider, useForm } from "react-hook-form";
import { afterEach, expect, it } from "vitest";
import { newStash, PartEditor } from "@/components/shared/assessment/parts/editor";
import { ASSIGNMENT_PARTS } from "./config";

afterEach(cleanup);

function LockedPart({ kind }: { kind: string }) {
  const choices = kind === "answer_sheet" ? [{ label: "", isCorrect: false }, { label: "", isCorrect: true }] : [];
  const form = useForm({ defaultValues: { parts: [{ title: "Fix the syntax", kind, questions: [
    { prompt: "", choices, maxScore: "8" }, { prompt: "", choices, maxScore: "1" },
  ] }] } });
  return <FormProvider {...form}><PartEditor config={ASSIGNMENT_PARTS} maxParts={10} locked index={0} stash={newStash()} /></FormProvider>;
}

it.each(["file_upload", "answer_sheet"])("shows read-only %s entries with marks and no total", kind => {
  render(<LockedPart kind={kind} />);
  expect(screen.getByText("Locked")).toBeTruthy();
  const card = screen.getByRole("button", { name: "Part settings" }).closest('[data-slot="card"]');
  expect(card).toBeTruthy();
  const entries = screen.getByText("8 marks").closest('[data-slot="card"]');
  expect(entries?.classList.contains("border")).toBe(true);
  expect(entries?.parentElement?.closest('[data-slot="card"]')).toBe(card);
  expect(screen.getAllByRole("listitem")).toHaveLength(2);
  expect(screen.getByText("8 marks")).toBeTruthy();
  expect(screen.getByText("1 mark")).toBeTruthy();
  expect(screen.queryByText(/Part total/)).toBeNull();
  expect(screen.queryByRole("spinbutton")).toBeNull();
  expect(screen.queryByRole("button", { name: /Add|Remove/ })).toBeNull();
  if (kind === "answer_sheet") expect(screen.getAllByText("Correct answer B")).toHaveLength(2);
});
