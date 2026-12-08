// @vitest-environment jsdom
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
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
      <AssessmentSheet academy={{ id: "academy-id", name: "Science", slug: "science", role: "admin" } as never} type="assignment" id="a1" tab="edit" opener={null} onClose={onClose} /></> }),
    createRoute({ getParentRoute: () => root, path: "/science/assignments/a1/edit", component: () => <p>Full editor</p> }),
    createRoute({ getParentRoute: () => root, path: "/science/students", component: () => <p>Students</p> }),
  ]);
  const router = createRouter({ routeTree, history: createMemoryHistory({ initialEntries: ["/science/assessments"] }) });
  render(<RouterProvider router={router} />);
  const sheet = await screen.findByRole("dialog");
  return { router, sheet, name: await within(sheet).findByRole("textbox", { name: "Name" }) as HTMLInputElement };
}

beforeEach(() => {
  vi.clearAllMocks();
  vi.stubGlobal("ResizeObserver", class { observe() {} unobserve() {} disconnect() {} });
  Element.prototype.scrollIntoView = vi.fn();
  window.matchMedia = vi.fn().mockReturnValue({ matches: false, addEventListener() {}, removeEventListener() {} });
  mocks.details.mockResolvedValue({ type: "assignment", value: assignmentFixture() });
});
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

it("asks before a route change drops unsaved edits, and keeps them on Keep editing", async () => {
  const { router, name } = await open();
  fireEvent.change(name, { target: { value: "My draft" } });
  act(() => void router.history.push("/science/students"));
  fireEvent.click(await screen.findByRole("button", { name: "Keep editing" }));
  await waitFor(() => expect(screen.queryByRole("alertdialog")).toBeNull());
  expect(router.state.location.pathname).toBe("/science/assessments");
  expect(name.value).toBe("My draft");

  act(() => void router.history.push("/science/students"));
  fireEvent.click(await screen.findByRole("button", { name: "Discard unsaved changes" }));
  expect(await screen.findByText("Students")).toBeTruthy();
});

it("lets a clean sheet go without asking", async () => {
  const { router } = await open();
  act(() => void router.history.push("/science/students"));
  expect(await screen.findByText("Students")).toBeTruthy();
  expect(screen.queryByRole("alertdialog")).toBeNull();
});

it("asks once before the full editor drops unsaved edits", async () => {
  const { router, sheet, name } = await open();
  fireEvent.change(name, { target: { value: "My draft" } });
  fireEvent.click(within(sheet).getByRole("link", { name: "Edit questions" }));
  fireEvent.click(await screen.findByRole("button", { name: "Discard unsaved changes" }));
  expect(await screen.findByText("Full editor")).toBeTruthy();
  expect(router.state.location.pathname).toBe("/science/assignments/a1/edit");
  expect(screen.queryByRole("alertdialog")).toBeNull();
});
