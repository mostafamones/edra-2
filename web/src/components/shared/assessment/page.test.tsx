// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { createMemoryHistory, createRootRoute, createRoute, createRouter, Outlet, RouterProvider } from "@tanstack/react-router";
import { afterEach, expect, it, vi } from "vitest";
import { BreadcrumbTitleProvider, useBreadcrumbTrailValue } from "@/components/shared/breadcrumb-title";
import Link from "@/components/shared/link";
import { AssessmentFormPage } from "./page";

vi.mock("@/modules/navigation", () => ({ useCanonicalHref: () => (path: string) => path.replace("/app/", "/science/") }));
vi.mock("./list/return", () => ({ useAssessmentListReturn: () => "/science/assessments?type=exam" }));
afterEach(cleanup);

function Trail() {
  return useBreadcrumbTrailValue()?.map(item => item.href
    ? <Link key={item.href} href={item.href}>{item.label}</Link>
    : <span key={item.label}>{item.label}</span>);
}

it.each(["assignment", "exam"])("keeps the %s editor guard on the record breadcrumb", async noun => {
  const path = `/science/${noun}s/a1`;
  const root = createRootRoute({ component: () => <BreadcrumbTitleProvider><Trail /><Outlet /></BreadcrumbTitleProvider> });
  const routeTree = root.addChildren([
    createRoute({ getParentRoute: () => root, path: `${path}/edit`, component: () => (
      <AssessmentFormPage noun={noun} route={`${noun}s`} title="Editor" entity={{ id: "a1", title: "Algorithms" }}>
        {({ onStatusChange }) => <button onClick={() => onStatusChange({ dirty: true, saving: false })}>Change</button>}
      </AssessmentFormPage>
    ) }),
    createRoute({ getParentRoute: () => root, path, component: () => <p>Assessment record</p> }),
  ]);
  const router = createRouter({ routeTree, history: createMemoryHistory({ initialEntries: [`${path}/edit`] }) });
  render(<RouterProvider router={router} />);
  const parent = await screen.findByRole("link", { name: "Algorithms" });
  expect(parent.getAttribute("href")).toBe(path);
  fireEvent.click(screen.getByText("Change"));
  fireEvent.click(parent);
  fireEvent.click(await screen.findByText("Keep editing"));
  await waitFor(() => expect(screen.queryByRole("alertdialog")).toBeNull());
  expect(router.state.location.pathname).toBe(`${path}/edit`);
  fireEvent.click(parent);
  fireEvent.click(await screen.findByRole("button", { name: "Discard unsaved changes" }));
  expect(await screen.findByText("Assessment record")).toBeTruthy();
});
