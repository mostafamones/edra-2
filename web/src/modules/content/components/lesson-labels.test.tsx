// @vitest-environment jsdom
import { afterEach, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider, useQuery } from "@tanstack/react-query";
import { TooltipProvider } from "@/components/ui/tooltip";

const setLessonLabel = vi.hoisted(() => vi.fn());
vi.mock("../labels", () => ({ setLessonLabel }));
vi.mock("sonner", () => ({ toast: { error: vi.fn() } }));
vi.mock("@/modules/labels", () => ({
  useLabels: () => ({ data: [{ id: "red", name: "Red" }] }),
  labelsQueryKey: () => ["labels"],
  LabelBadges: () => null,
  // The menu's checkbox, reduced to a button that toggles the one label.
  LabelsMenuItems: ({ applied, onApply }: { applied: string[]; onApply: (id: string, on: boolean) => void }) => <button onClick={() => onApply("red", !applied.includes("red"))}>Toggle red</button>,
}));
vi.mock("@/components/ui/dropdown-menu", () => ({
  DropdownMenu: ({ children }: { children: React.ReactNode }) => <>{children}</>,
  DropdownMenuTrigger: ({ children }: { children: React.ReactNode }) => <>{children}</>,
  DropdownMenuContent: ({ children }: { children: React.ReactNode }) => <>{children}</>,
}));

import { LessonLabels } from "./lesson-labels";

const key = ["content", "academy", "lesson", "lesson"];
function Harness() {
  const { data } = useQuery<{ labelIds: string[] }>({ queryKey: key, queryFn: () => new Promise(() => {}), staleTime: Infinity });
  return <LessonLabels academyId="academy" lessonId="lesson" labelIds={data?.labelIds ?? []} />;
}
function setup() {
  const client = new QueryClient();
  client.setQueryData(key, { labelIds: [] });
  render(<QueryClientProvider client={client}><TooltipProvider><Harness /></TooltipProvider></QueryClientProvider>);
}
afterEach(cleanup);

it("shows a label before the server answers", async () => {
  setLessonLabel.mockReturnValue(new Promise(() => {}));
  setup();
  fireEvent.click(screen.getByRole("button", { name: "Toggle red" }));
  expect(await screen.findByRole("button", { name: "Labels: Red" })).toBeTruthy();
});

it("takes the label back when the server refuses it", async () => {
  setLessonLabel.mockResolvedValue({ ok: false, message: "No", code: "forbidden" });
  setup();
  fireEvent.click(screen.getByRole("button", { name: "Toggle red" }));
  await waitFor(() => expect(setLessonLabel).toHaveBeenCalled());
  await waitFor(() => expect(screen.getByRole("button", { name: "Labels" })).toBeTruthy());
});
