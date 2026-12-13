// @vitest-environment jsdom
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { createMemoryHistory, createRootRoute, createRoute, createRouter, Outlet, RouterProvider } from "@tanstack/react-router";
import type { ReactNode } from "react";

const mocks = vi.hoisted(() => ({ details: vi.fn(), saveDetails: vi.fn() }));
vi.mock("@/lib/supabase/client", () => ({ createClient: () => ({ rpc: vi.fn(async () => ({ data: null, error: null })) }) }));
vi.mock("@/modules/auth", () => {
  const academy = () => ({ id: "academy-id", name: "Science", slug: "science", role: "admin" });
  return {
    useAuth: () => ({ user: { id: "user-1" }, activeAcademy: academy() }),
    useAcademyScope: () => () => true,
    AcademyGate: ({ children }: { children: (academy: unknown) => ReactNode }) => children(academy()),
  };
});
vi.mock("@/modules/navigation", async (original) => ({
  ...await original<typeof import("@/modules/navigation")>(),
  useCanonicalHref: () => (href: string) => href.replace(/^\/app\//, "/science/"),
}));
vi.mock("../details", async (original) => ({ ...await original<typeof import("../details")>(), loadDetails: mocks.details, saveDetails: mocks.saveDetails }));

import { SheetStackProvider } from "@/components/shared/sheet-stack";
import { TooltipProvider } from "@/components/ui/tooltip";
import { AssessmentSheet } from "./sheet";
import { assignmentFixture } from "../details.fixture";

const onClose = vi.fn();

/** The sheet as the staff list shows it: under the sheet stack on a real route, beside its full editor and another page. */
async function open() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const root = createRootRoute({ component: () => <QueryClientProvider client={client}><TooltipProvider><SheetStackProvider render={() => null}><Outlet /></SheetStackProvider></TooltipProvider></QueryClientProvider> });
  const routeTree = root.addChildren([
    createRoute({ getParentRoute: () => root, path: "/science/assessments", component: () => <><p>Assessments</p>
      <AssessmentSheet academy={{ id: "academy-id", name: "Science", slug: "science", role: "admin" } as never} type="assignment" id="a1" tab="questions" opener={null} onClose={onClose} /></> }),
    createRoute({ getParentRoute: () => root, path: "/science/assignments/a1", component: () => <p>Assessment record</p> }),
    createRoute({ getParentRoute: () => root, path: "/science/students", component: () => <p>Students</p> }),
  ]);
  const router = createRouter({ routeTree, history: createMemoryHistory({ initialEntries: ["/science/assessments"] }) });
  render(<RouterProvider router={router} />);
  const sheet = await screen.findByRole("dialog");
  return { router, sheet, question: await within(sheet).findByText("Keep the question.") };
}

beforeEach(() => {
  vi.clearAllMocks();
  vi.stubGlobal("ResizeObserver", class { observe() {} unobserve() {} disconnect() {} });
  Element.prototype.scrollIntoView = vi.fn();
  window.matchMedia = vi.fn().mockReturnValue({ matches: false, addEventListener() {}, removeEventListener() {} });
  mocks.details.mockResolvedValue({ type: "assignment", value: assignmentFixture() });
});
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

it("lets a clean sheet go without asking", async () => {
  const { router } = await open();
  act(() => void router.history.push("/science/students"));
  expect(await screen.findByText("Students", { selector: "p" })).toBeTruthy();
  expect(screen.queryByRole("alertdialog")).toBeNull();
});

it("opens the assessment record from Overview without an Edit tab", async () => {
  const { router, sheet } = await open();
  expect(within(sheet).queryByRole("tab", { name: "Edit" })).toBeNull();
  fireEvent.mouseDown(within(sheet).getByRole("tab", { name: "Overview" }), { button: 0, ctrlKey: false });
  fireEvent.click(await within(sheet).findByRole("link", { name: "Open page" }));
  expect(await screen.findByText("Assessment record")).toBeTruthy();
  expect(router.state.location.pathname).toBe("/science/assignments/a1");
});
