// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { afterEach, expect, it, vi } from "vitest";
import {
  archiveQuestionBankQuestions, deleteQuestionBankQuestions, listQuestionBank, loadQuestionBankCollections, readQuestionBank, setQuestionBankLabel, setQuestionBankMembership, updateQuestionBankQuestion,
} from "./bank";
import type { BankCollections, BankPage } from "./bank-contract";
import { BreadcrumbTitleProvider, useBreadcrumbTrailValue } from "@/components/shared/breadcrumb-title";
import { TooltipProvider } from "@/components/ui/tooltip";
import { QuestionLibraryPage } from "./library";

vi.mock("./bank", () => ({
  listQuestionBank: vi.fn(), loadQuestionBankCollections: vi.fn(), readQuestionBank: vi.fn(), setQuestionBankMembership: vi.fn(),
  createQuestionBankCollection: vi.fn(), renameQuestionBankCollection: vi.fn(),
  updateQuestionBankQuestion: vi.fn(), archiveQuestionBankQuestions: vi.fn(), deleteQuestionBankQuestions: vi.fn(), setQuestionBankLabel: vi.fn(),
}));
const labelId = "30000000-0000-4000-8000-000000000001";
vi.mock("@/modules/labels/queries", () => ({
  labelsQueryKey: (academyId: string, domain: string) => ["labels", academyId, domain],
  useLabels: () => ({ data: [{ id: labelId, name: "Hard", color: "red" }], isPending: false, isError: false }),
}));
vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn() } }));
vi.mock("@/modules/auth", () => ({ useAcademyScope: () => () => true }));
vi.mock("@/lib/routing", async original => ({ ...await original<object>(), staffAcademyHref: (slug: string, path: string) => `/${slug}${path}` }));
vi.mock("@/lib/navigation", () => ({ usePathname: () => "/science/question-bank" }));
vi.mock("@/components/shared/link", () => ({ default: (props: React.AnchorHTMLAttributes<HTMLAnchorElement>) => <a {...props} /> }));

Element.prototype.scrollIntoView ??= () => {};
globalThis.ResizeObserver ??= class { observe() {} unobserve() {} disconnect() {} };
afterEach(() => { cleanup(); vi.resetAllMocks(); });

const ids = {
  q1: "10000000-0000-4000-8000-000000000001", q2: "10000000-0000-4000-8000-000000000002", doc: "20000000-0000-4000-8000-000000000001",
  section: "20000000-0000-4000-8000-000000000002", algebra: "20000000-0000-4000-8000-000000000003", review: "20000000-0000-4000-8000-000000000004",
};
const scopeA = { academyId: "a0000000-0000-4000-8000-000000000001", academySlug: "science", accountId: "staff-a" };
const collections: BankCollections = {
  total: 2, archived: 1, collections: [
    { id: ids.algebra, kind: "topic", name: "Algebra", parentId: null, firstPage: null, count: 2 },
    { id: ids.doc, kind: "source_document", name: "Lesson 3 book", parentId: null, firstPage: null, count: 2 },
    { id: ids.section, kind: "source_section", name: "Exercises", parentId: ids.doc, firstPage: 4, count: 1 },
    { id: ids.review, kind: "custom", name: "Revision", parentId: null, firstPage: null, count: 1 },
  ],
};
const row = (id: string, prompt: string) => ({
  id, lessonId: null, prompt, printedNumber: "1", file: "book.pdf", page: 4, choice: false, answered: true, figures: false, collections: [], labels: [],
});
const page = (rows: BankPage["rows"], total = rows.length): { ok: true; data: BankPage } => ({ ok: true, data: { total, rows } });

const openFolder = (name: RegExp) => fireEvent.click(screen.getByRole("button", { name }));

function HeaderTrail() {
  const trail = useBreadcrumbTrailValue();
  if (!trail?.length) return null;
  return (
    <nav aria-label="Site breadcrumb">
      {trail.map((segment, index) => segment.onClick
        ? <button key={index} type="button" onClick={segment.onClick}>{segment.label}</button>
        : <span key={index}>{segment.label}</span>)}
    </nav>
  );
}

function mount(scope = scopeA, client = new QueryClient()) {
  const ui = (value: typeof scope) => (
    <QueryClientProvider client={client}>
      <TooltipProvider>
        <BreadcrumbTitleProvider>
          <HeaderTrail />
          <QuestionLibraryPage key={JSON.stringify(value)} scope={value} />
        </BreadcrumbTitleProvider>
      </TooltipProvider>
    </QueryClientProvider>
  );
  const view = render(ui(scope));
  return { client, rerender: (value: typeof scope) => view.rerender(ui(value)) };
}

it("browses documents and sections, jumps pages, searches on the server, and separates empty from no matches", async () => {
  vi.mocked(loadQuestionBankCollections).mockResolvedValue({ ok: true, data: collections });
  vi.mocked(listQuestionBank).mockImplementation(async ({ data }) => data.filters.query === "missing" ? page([])
    : page([row(ids.q1, `Question at ${data.filters.offset}`)], 50));
  mount();
  openFolder(/^All questions/);
  await screen.findByText("Question at 0");

  fireEvent.click(screen.getByRole("button", { name: "Page 2" }));
  await screen.findByText("Question at 24");

  fireEvent.click(screen.getByRole("button", { name: "Question bank" }));
  openFolder(/^Sources/);
  const docsList = await screen.findByRole("list", { name: "Sources" });
  fireEvent.click(within(docsList).getByRole("button", { name: /Lesson 3 book/ }));
  const sectionsList = await screen.findByRole("list", { name: "Lesson 3 book sections" });
  fireEvent.click(within(sectionsList).getByRole("button", { name: /Exercises/ }));
  await waitFor(() => expect(vi.mocked(listQuestionBank).mock.lastCall![0]!.data.filters).toEqual({ collectionId: ids.section, query: "", offset: 0, archived: false }));
  expect(screen.getByRole("button", { name: "Lesson 3 book" })).toBeTruthy();

  fireEvent.change(screen.getByRole("searchbox", { name: "Search questions" }), { target: { value: "missing" } });
  expect(await screen.findByText("No matching questions")).toBeTruthy();
  expect(vi.mocked(listQuestionBank).mock.lastCall![0]!.data).toMatchObject({ academyId: scopeA.academyId, filters: { collectionId: ids.section, query: "missing", offset: 0, archived: false } });
  expect(screen.queryByRole("list", { name: "Questions" })).toBeNull();

  fireEvent.click(screen.getByRole("button", { name: "Clear filters" }));
  await screen.findByText("Question at 0");
});

it("filters collections quickly from the toolbar picker without leaving Questions", async () => {
  vi.mocked(loadQuestionBankCollections).mockResolvedValue({ ok: true, data: collections });
  vi.mocked(listQuestionBank).mockResolvedValue(page([row(ids.q1, "Algebra problem")]));
  mount();
  const picker = screen.getByRole("combobox", { name: "Filter by collection" }) as HTMLButtonElement;
  await waitFor(() => expect(picker.disabled).toBe(false));
  fireEvent.click(picker);
  fireEvent.change(screen.getByPlaceholderText("Find topic, document, or collection…"), { target: { value: "Algeb" } });
  fireEvent.click(await screen.findByRole("option", { name: /Algebra/ }));
  await waitFor(() => expect(vi.mocked(listQuestionBank).mock.lastCall![0]!.data.filters).toEqual({ collectionId: ids.algebra, query: "", offset: 0, archived: false }));
  expect(screen.getByRole("button", { name: "Rename Algebra" })).toBeTruthy();
});

it("shows an empty library separately from a failed read, and retries", async () => {
  vi.mocked(loadQuestionBankCollections).mockResolvedValue({ ok: true, data: { total: 0, archived: 0, collections: [] } });
  vi.mocked(listQuestionBank).mockResolvedValueOnce({ ok: false, message: "Couldn’t load the question bank. Try again." }).mockResolvedValueOnce(page([]));
  mount();
  openFolder(/^All questions/);
  expect(await screen.findByText("Couldn’t load questions")).toBeTruthy();
  expect(screen.queryByText("No saved questions")).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: "Retry" }));
  expect(await screen.findByText("No saved questions")).toBeTruthy();
  expect(screen.getAllByRole("link", { name: "Import PDF" }).length).toBeGreaterThan(0);
});

it("previews a question, steps to the next question, and removes one membership without removing the question", async () => {
  vi.mocked(loadQuestionBankCollections).mockResolvedValue({ ok: true, data: collections });
  vi.mocked(listQuestionBank).mockResolvedValue(page([row(ids.q1, "Solve for x"), { ...row(ids.q2, "Solve for y"), printedNumber: "2" }]));
  vi.mocked(readQuestionBank).mockImplementation(async ({ data }) => data.id === ids.q1
    ? { ok: true, data: { id: ids.q1, lessonId: null, archived: false, collections: [ids.doc, ids.section, ids.algebra, ids.review], labels: [], payload: {
      prompt: "Solve for x", choices: [], answer: null, modelAnswer: "x = 2", topic: null, section: "Exercises", printedNumber: "1",
      source: { file: "book.pdf", page: 4, continuationPages: [5] }, visuals: [],
    } } }
    : { ok: true, data: { id: ids.q2, lessonId: null, archived: false, collections: [], labels: [], payload: {
      prompt: "Solve for y", choices: [], answer: null, modelAnswer: "y = 5", topic: null, section: null, printedNumber: "2",
      source: { file: "book.pdf", page: 4, continuationPages: [] }, visuals: [],
    } } });
  vi.mocked(setQuestionBankMembership).mockResolvedValue({ ok: true, data: 1 });
  mount();
  openFolder(/^All questions/);
  fireEvent.click(await screen.findByRole("button", { name: /Solve for x/ }));
  const preview = within(await screen.findByRole("article", { name: "Question 1" }));
  expect(preview.getByText("Lesson 3 book")).toBeTruthy();
  expect(preview.getByText("Exercises · Page 4")).toBeTruthy();
  expect(preview.getByText("4, 5")).toBeTruthy();
  expect(preview.getByText("x = 2")).toBeTruthy();
  expect(preview.queryByRole("button", { name: "Remove from Lesson 3 book" })).toBeNull();
  fireEvent.click(preview.getByRole("button", { name: "Remove from Algebra" }));
  await waitFor(() => expect(setQuestionBankMembership).toHaveBeenCalledWith({ data: {
    academyId: scopeA.academyId, collectionId: ids.algebra, questionIds: [ids.q1], member: false,
  } }));
  // The open question is re-read after the change; its neighbor is prefetched separately.
  await waitFor(() => expect(vi.mocked(readQuestionBank).mock.calls.filter(([call]) => call.data.id === ids.q1)).toHaveLength(2));

  fireEvent.click(screen.getByRole("button", { name: "Next question" }));
  const second = within(await screen.findByRole("article", { name: "Question 2" }));
  expect(second.getByText("y = 5")).toBeTruthy();
  // The modal preview hides the list from assistive technology; the row must still exist.
  expect(screen.getByRole("button", { name: /Solve for x/, hidden: true })).toBeTruthy();
});

it("selects questions and adds selected questions to a collection in bulk", async () => {
  vi.mocked(loadQuestionBankCollections).mockResolvedValue({ ok: true, data: collections });
  vi.mocked(listQuestionBank).mockResolvedValue(page([row(ids.q1, "First"), row(ids.q2, "Second")]));
  vi.mocked(setQuestionBankMembership).mockResolvedValue({ ok: true, data: 2 });
  mount();
  openFolder(/^All questions/);
  await screen.findByText("First");
  expect(screen.getByRole("button", { name: "Manage labels" })).toBeTruthy();
  for (const box of screen.getAllByRole("checkbox", { name: /^Select question/ })) fireEvent.click(box);
  expect(screen.getByText("2 selected")).toBeTruthy();
  fireEvent.click(screen.getByRole("button", { name: "Collection" }));
  fireEvent.click(within(screen.getByRole("dialog")).getByRole("combobox", { name: "Topic or collection" }));
  fireEvent.click(await screen.findByRole("option", { name: "Revision" }));
  fireEvent.click(within(screen.getByRole("dialog")).getByRole("button", { name: "Add" }));
  await waitFor(() => expect(setQuestionBankMembership).toHaveBeenCalledWith({ data: {
    academyId: scopeA.academyId, collectionId: ids.review, questionIds: [ids.q1, ids.q2], member: true,
  } }));
  await waitFor(() => expect(screen.queryByText("2 selected")).toBeNull());
});

it("toggles a row's selection instead of opening it while questions are selected", async () => {
  vi.mocked(loadQuestionBankCollections).mockResolvedValue({ ok: true, data: collections });
  vi.mocked(listQuestionBank).mockResolvedValue(page([row(ids.q1, "First"), row(ids.q2, "Second")]));
  mount();
  openFolder(/^All questions/);
  await screen.findByText("First");
  expect(screen.getByRole("button", { name: "Manage labels" })).toBeTruthy();
  fireEvent.click(screen.getAllByRole("checkbox", { name: "Select question 1" })[0]);
  expect(screen.getByText("1 selected")).toBeTruthy();
  fireEvent.click(screen.getByRole("button", { name: /Second/ }));
  expect(screen.getByText("2 selected")).toBeTruthy();
  expect(readQuestionBank).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole("button", { name: /Second/ }));
  expect(screen.getByText("1 selected")).toBeTruthy();
});

it("never shows a late response from the previous account or academy", async () => {
  vi.mocked(loadQuestionBankCollections).mockResolvedValue({ ok: true, data: { total: 1, archived: 0, collections: [] } });
  let finishA!: (value: ReturnType<typeof page>) => void;
  vi.mocked(listQuestionBank).mockImplementation(({ data }) => data.academyId === scopeA.academyId
    ? new Promise(resolve => { finishA = resolve; }) : Promise.resolve(page([row(ids.q2, "Academy B question")])));
  const { rerender, client } = mount();
  openFolder(/^All questions/);
  await waitFor(() => expect(finishA).toBeDefined());
  const scopeB = { academyId: "b0000000-0000-4000-8000-000000000002", academySlug: "other", accountId: "staff-b" };
  rerender(scopeB);
  openFolder(/^All questions/);
  await screen.findByText("Academy B question");
  await act(async () => finishA(page([row(ids.q1, "Academy A question")])));
  expect(screen.queryByText("Academy A question")).toBeNull();
  expect(client.getQueryCache().findAll({ queryKey: ["question-bank", scopeB.accountId, scopeB.academyId] })
    .every(query => JSON.stringify(query.state.data ?? "").includes("Academy A") === false)).toBe(true);
});

it("switches layout and grouping locally without extra server reads, and confirms an answer", async () => {
  vi.mocked(loadQuestionBankCollections).mockResolvedValue({ ok: true, data: collections });
  vi.mocked(listQuestionBank).mockResolvedValue(page([
    { ...row(ids.q1, "Pick one"), printedNumber: "First Question", choice: true, answered: false, collections: [ids.algebra] },
    { ...row(ids.q2, "Already solved"), printedNumber: "2", choice: true, answered: true, collections: [] },
  ]));
  vi.mocked(readQuestionBank).mockResolvedValue({ ok: true, data: { id: ids.q1, lessonId: null, archived: false, collections: [], labels: [], payload: {
    prompt: "Pick one", choices: [{ key: "a", text: "R" }, { key: "b", text: "{-4}" }], answer: null, topic: null, section: null, printedNumber: "First Question",
    source: { file: "book.pdf", page: 4, continuationPages: [] }, visuals: [],
  } } });
  vi.mocked(updateQuestionBankQuestion).mockResolvedValue({ ok: true, data: null });
  mount();
  openFolder(/^All questions/);

  expect(await screen.findByRole("button", { name: /^book\b/ })).toBeTruthy();
  expect(screen.queryByText(/QFirst/)).toBeNull();
  expect(within(screen.getByRole("list", { name: "Questions" })).getByText("Algebra")).toBeTruthy();
  expect(screen.getByRole("img", { name: "No answer confirmed" })).toBeTruthy();
  const initialCalls = vi.mocked(listQuestionBank).mock.calls.length;

  fireEvent.click(screen.getByRole("button", { name: "View options" }));
  fireEvent.click(await screen.findByRole("radio", { name: "Cards" }));
  fireEvent.click(screen.getByRole("combobox", { name: "Group by" }));
  fireEvent.click(await screen.findByRole("option", { name: "Answer status" }));
  expect(screen.getByRole("button", { name: /Needs answer/ })).toBeTruthy();
  expect(screen.getByRole("button", { name: /Answered/ })).toBeTruthy();
  expect(vi.mocked(listQuestionBank).mock.calls.length).toBe(initialCalls);

  fireEvent.click(screen.getByRole("checkbox", { name: "Select all in Needs answer" }));
  expect(screen.getByText("1 selected")).toBeTruthy();
  fireEvent.click(screen.getByRole("button", { name: "Clear selection" }));

  fireEvent.click(screen.getByRole("button", { name: "Reset" }));
  expect(screen.getByRole("button", { name: /^book\b/ })).toBeTruthy();
  expect(vi.mocked(listQuestionBank).mock.calls.length).toBe(initialCalls);

  fireEvent.click(screen.getByRole("button", { name: /Pick one/ }));
  fireEvent.click(await screen.findByRole("button", { name: "Choice b" }, { timeout: 2000 }));
  await waitFor(() => expect(updateQuestionBankQuestion).toHaveBeenCalledWith({ data: { academyId: scopeA.academyId, id: ids.q1,
    changes: { prompt: "Pick one", choices: [{ key: "a", text: "R" }, { key: "b", text: "{-4}" }], answer: "b", modelAnswer: "" } } }));
});

it("clears a confirmed answer from the preview", async () => {
  vi.mocked(loadQuestionBankCollections).mockResolvedValue({ ok: true, data: collections });
  vi.mocked(listQuestionBank).mockResolvedValue(page([{ ...row(ids.q1, "Pick one"), choice: true }]));
  vi.mocked(readQuestionBank).mockResolvedValue({ ok: true, data: { id: ids.q1, lessonId: null, archived: false, collections: [], labels: [], payload: {
    prompt: "Pick one", choices: [{ key: "a", text: "R" }, { key: "b", text: "S" }], answer: "a", topic: null, section: null, printedNumber: "1",
    source: { file: "book.pdf", page: 4, continuationPages: [] }, visuals: [],
  } } });
  vi.mocked(updateQuestionBankQuestion).mockResolvedValue({ ok: true, data: null });
  mount();
  openFolder(/^All questions/);
  fireEvent.click(await screen.findByRole("button", { name: /Pick one/ }));
  fireEvent.click(await screen.findByRole("button", { name: "Clear answer" }));
  await waitFor(() => expect(vi.mocked(updateQuestionBankQuestion).mock.lastCall![0]!.data.changes.answer).toBeNull());
});

it("archives selected questions, browses the Archived tab, and deletes only after confirmation", async () => {
  vi.mocked(loadQuestionBankCollections).mockResolvedValue({ ok: true, data: collections });
  vi.mocked(listQuestionBank).mockResolvedValue(page([row(ids.q1, "First"), row(ids.q2, "Second")]));
  vi.mocked(archiveQuestionBankQuestions).mockResolvedValue({ ok: true, data: 2 });
  vi.mocked(deleteQuestionBankQuestions).mockResolvedValue({ ok: true, data: 1 });
  mount();
  openFolder(/^All questions/);
  await screen.findByText("First");
  expect(screen.getByRole("button", { name: "Manage labels" })).toBeTruthy();
  for (const box of screen.getAllByRole("checkbox", { name: "Select question 1" })) fireEvent.click(box);
  fireEvent.click(screen.getByRole("button", { name: "Archive" }));
  await waitFor(() => expect(archiveQuestionBankQuestions).toHaveBeenCalledWith({ data: { academyId: scopeA.academyId, questionIds: [ids.q1, ids.q2], archived: true } }));
  await waitFor(() => expect(screen.queryByText("2 selected")).toBeNull());

  fireEvent.click(screen.getByRole("button", { name: "Question bank" }));
  openFolder(/^Archived/);
  await waitFor(() => expect(vi.mocked(listQuestionBank).mock.lastCall![0]!.data.filters.archived).toBe(true));

  fireEvent.click((await screen.findAllByRole("checkbox", { name: "Select question 1" }))[0]!);
  fireEvent.click(screen.getByRole("button", { name: "Delete" }));
  expect(deleteQuestionBankQuestions).not.toHaveBeenCalled();
  fireEvent.click(within(await screen.findByRole("alertdialog")).getByRole("button", { name: "Delete" }));
  await waitFor(() => expect(deleteQuestionBankQuestions).toHaveBeenCalledWith({ data: { academyId: scopeA.academyId, questionIds: [ids.q1] } }));
  await waitFor(() => expect(screen.queryByRole("alertdialog")).toBeNull());
});

it("shows a question's labels and applies a label to the selected questions at once", async () => {
  vi.mocked(loadQuestionBankCollections).mockResolvedValue({ ok: true, data: collections });
  vi.mocked(listQuestionBank).mockResolvedValue(page([row(ids.q1, "First"), { ...row(ids.q2, "Second"), labels: [labelId] }]));
  // Held open so the check sees the optimistic row before the refresh.
  vi.mocked(setQuestionBankLabel).mockReturnValue(new Promise(() => {}));
  mount();
  openFolder(/^All questions/);
  await screen.findByText("First");
  expect(screen.getByRole("button", { name: "Manage labels" })).toBeTruthy();
  // Only the second row has the label until it is applied to the first.
  const shown = () => within(screen.getByRole("list", { name: "Questions", hidden: true })).queryAllByText("Hard").length;
  const before = shown();
  expect(before).toBeGreaterThan(0);
  fireEvent.click(screen.getAllByRole("checkbox", { name: "Select question 1" })[0]);
  fireEvent.keyDown(screen.getByRole("button", { name: "Labels" }), { key: "Enter" });
  fireEvent.click(await screen.findByRole("menuitemcheckbox", { name: "Hard" }));
  await waitFor(() => expect(vi.mocked(setQuestionBankLabel).mock.lastCall![0]!.data).toEqual({ academyId: scopeA.academyId, questionIds: [ids.q1], labelId, applied: true }));
  expect(shown()).toBe(before * 2);
});
