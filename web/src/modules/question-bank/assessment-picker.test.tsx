// @vitest-environment jsdom
import { useState, type ComponentProps } from "react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { AssessmentQuestionPicker, partMismatch, questionMismatch } from "./assessment-picker";
import type { BankDetail, BankPayload } from "./bank-contract";
import { readQuestionBank } from "./bank";
import type { SavedBank } from "./saved-bank";

const state = vi.hoisted(() => ({ current: true, upload: vi.fn(), close: vi.fn(), ids: [] as string[] }));
vi.mock("@/modules/auth", () => ({ useAuth: () => ({ user: { id: "staff" } }), useAcademyScope: () => () => state.current }));
vi.mock("@/components/shared/assessment/images/context", () => ({ useImages: () => ({ upload: state.upload }) }));
vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn() } }));
vi.mock("./bank", () => ({ readQuestionBank: vi.fn() }));
vi.mock("./saved-bank", () => ({
  SavedBank: ({ onCommit, disabled }: ComponentProps<typeof SavedBank>) => {
    const [error, setError] = useState<string | null>(null);
    return (
      <div>
        {error && <p role="alert">{error}</p>}
        <button type="button" disabled={disabled} onClick={() => void onCommit(state.ids, state.close).then(setError)}>
          Add to part
        </button>
      </div>
    );
  },
}));

afterEach(() => { cleanup(); vi.resetAllMocks(); state.current = true; state.ids = []; });
const question: BankPayload = {
  prompt: "Read the graph.", topic: null, section: null, printedNumber: "1",
  source: { file: "book.pdf", page: 2, continuationPages: [] }, choices: [{ key: "a", text: "First" }, { key: "b", text: "Second" }],
  answer: "b", visuals: [{ description: "Graph", page: 2, bounds: { top: 0, bottom: 1, left: 0, right: 1 }, image: "data:image/jpeg;base64,/9j/" }],
};
const detail = (id: string, payload: BankPayload): { ok: true; data: BankDetail } => ({
  ok: true, data: { id, lessonId: null, archived: false, collections: [], labels: [], payload },
});

function picker(append: ComponentProps<typeof AssessmentQuestionPicker>["append"], kind = "question_sheet", remaining = 10) {
  const client = new QueryClient();
  return (
    <QueryClientProvider client={client}>
      <AssessmentQuestionPicker academyId="academy" academySlug="test" kind={kind} partTitle="Part 1" full={remaining <= 0} remaining={remaining}
        append={append} choiceKinds={["question_sheet"]} writtenKinds={["written_work"]} maxChoices={4} maxPrompt={5000} maxChoice={1000} />
    </QueryClientProvider>
  );
}

it("copies the confirmed key and uploads the figure before appending the batch", async () => {
  state.ids = ["q1"];
  vi.mocked(readQuestionBank).mockResolvedValue(detail("q1", question));
  let finish!: (ok: boolean) => void;
  const id = "12345678-1234-1234-1234-123456789abc";
  state.upload.mockReturnValue({ id, done: new Promise<boolean>(resolve => { finish = resolve; }) });
  const append = vi.fn(() => true);
  render(picker(append));
  fireEvent.click(screen.getByRole("button", { name: "Add to part" }));
  expect(append).not.toHaveBeenCalled();
  await waitFor(() => expect(state.upload).toHaveBeenCalledOnce());
  finish(true);
  await waitFor(() => expect(append).toHaveBeenCalledExactlyOnceWith([{
    prompt: `Read the graph.\n{{image:${id}}}`, maxScore: "1", modelAnswer: "",
    choices: [{ label: "First", isCorrect: false }, { label: "Second", isCorrect: true }],
  }]));
  expect(state.close).toHaveBeenCalledOnce();
});

it("keeps the part unchanged on an incompatible selection or a failed figure upload", async () => {
  state.ids = ["q1"];
  vi.mocked(readQuestionBank).mockResolvedValue(detail("q1", question));
  state.upload.mockReturnValue({ id: "figure", done: Promise.resolve(false) });
  const append = vi.fn(() => true);
  const view = render(picker(append, "written_work"));
  fireEvent.click(screen.getByRole("button", { name: "Add to part" }));
  expect((await screen.findByRole("alert")).textContent).toContain("Needs a Question Sheet");
  expect(state.upload).not.toHaveBeenCalled();
  expect(append).not.toHaveBeenCalled();

  view.rerender(picker(append, "question_sheet"));
  fireEvent.click(screen.getByRole("button", { name: "Add to part" }));
  expect(await screen.findByRole("alert")).toBeTruthy();
  expect(append).not.toHaveBeenCalled();
});

it("reuses authored image tokens without uploading and preserves selection order in a batch", async () => {
  const image = "12345678-1234-1234-1234-123456789abc";
  state.ids = ["q1", "q2"];
  vi.mocked(readQuestionBank).mockImplementation(async ({ data }) => data.id === "q1"
    ? detail("q1", { ...question, prompt: `Look {{image:${image}}}`, visuals: [], source: null, printedNumber: null })
    : detail("q2", { ...question, prompt: "Second question", visuals: [], source: null, printedNumber: "2" }));
  const append = vi.fn((_questions: { prompt: string }[]) => true);
  render(picker(append));
  fireEvent.click(screen.getByRole("button", { name: "Add to part" }));
  await waitFor(() => expect(append).toHaveBeenCalledOnce());
  expect(state.upload).not.toHaveBeenCalled();
  const batch = append.mock.calls[0]![0];
  expect(batch.map(item => item.prompt)).toEqual([`Look {{image:${image}}}`, "Second question"]);
});

it("explains why a question does not fit the selected part", () => {
  const fit = { kind: "online_questions", choiceKinds: ["online_questions"], writtenKinds: [], maxChoices: 2, maxPrompt: 2000, maxChoice: 500 };
  expect(partMismatch(fit, false)).toBe("Not available here");
  expect(partMismatch(fit, true)).toBeNull();
  expect(questionMismatch(fit, { ...question, choices: [...question.choices, { key: "c", text: "Third" }] })).toBe("This part allows up to 2 choices.");
  expect(partMismatch({ ...fit, kind: "written_work", choiceKinds: ["question_sheet"], writtenKinds: ["written_work"] }, true)).toBe("Needs a Question Sheet");
});
