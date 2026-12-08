// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { createBrowserHistory, createMemoryHistory, createRootRoute, createRoute, createRouter, Outlet, RouterProvider, type RouterHistory } from "@tanstack/react-router";
import { useState } from "react";
import { afterEach, expect, it } from "vitest";
import Link from "./link";
import { SheetName, SheetStackProvider, useLeaveSheets, useOpenSheet, useSheetGuard, type SheetLayer } from "./sheet-stack";

afterEach(cleanup);

/** A stand-in sheet: a draft that, once typed, asks Stay/Leave before a route change drops it. */
function Layer({ layer, close }: { layer: SheetLayer; close: () => void }) {
  const open = useOpenSheet()!;
  const leaveSheets = useLeaveSheets()!;
  const [draft, setDraft] = useState("");
  const [asking, setAsking] = useState<((leave: boolean) => void) | null>(null);
  const name = layer.kind === "student" ? `Student ${layer.recordId}` : "Lesson";
  useSheetGuard(draft ? () => new Promise<boolean>(resolve => setAsking(() => resolve)) : null);
  const answer = (leave: boolean) => { asking?.(leave); setAsking(null); };
  return (
    <section aria-label={name}>
      <input aria-label={`${name} draft`} value={draft} onChange={event => setDraft(event.target.value)} />
      <button type="button" onClick={() => open({ kind: "lesson", lessonId: "l1" })}>Open lesson</button>
      <Link href="/other">Other page</Link>
      <button type="button" onClick={() => leaveSheets("/page", close)}>This page</button>
      {asking && <div role="alertdialog" aria-label={`Leave ${name}?`}>
        <button type="button" onClick={() => answer(false)}>Stay</button>
        <button type="button" onClick={() => answer(true)}>Leave</button>
      </div>}
    </section>
  );
}

function setup(history: RouterHistory = createMemoryHistory({ initialEntries: ["/page"] })) {
  // Stands in for an academy switch, which re-keys the staff portal's stack.
  function Shell() {
    const [scope, setScope] = useState("a");
    return <>
      <button type="button" onClick={() => setScope(scope === "a" ? "b" : "a")}>Switch academy</button>
      <SheetStackProvider key={scope} render={(layer, close) => <Layer layer={layer} close={close} />}><Outlet /></SheetStackProvider>
    </>;
  }
  const root = createRootRoute({ component: Shell });
  const routeTree = root.addChildren([
    createRoute({ getParentRoute: () => root, path: "/start", component: () => <Link href="/page">Go to page</Link> }),
    createRoute({ getParentRoute: () => root, path: "/page", component: () => <><p>Page</p><SheetName request={{ kind: "student", recordId: "r1" }}>Nour</SheetName></> }),
    createRoute({ getParentRoute: () => root, path: "/other", component: () => <p>Other</p> }),
  ]);
  const router = createRouter({ routeTree, history });
  render(<RouterProvider router={router} />);
  return router;
}

async function openTwoLayers() {
  fireEvent.click(await screen.findByRole("button", { name: "Nour" }));
  fireEvent.click(screen.getByRole("button", { name: "Open lesson" }));
  return screen.findByRole("region", { name: "Lesson" });
}

it("leaves clean sheets without asking", async () => {
  setup();
  await openTwoLayers();
  fireEvent.click(screen.getAllByRole("link", { name: "Other page" })[1]);
  expect(await screen.findByText("Other")).toBeTruthy();
  expect(screen.queryByRole("region")).toBeNull();
  expect(screen.queryByRole("alertdialog")).toBeNull();
});

it("asks a lower sheet with unsaved work when the top sheet navigates out, and keeps everything on Stay", async () => {
  setup();
  await openTwoLayers();
  fireEvent.change(screen.getByRole("textbox", { name: "Student r1 draft" }), { target: { value: "unsaved" } });
  const fromLesson = () => fireEvent.click(screen.getAllByRole("link", { name: "Other page" })[1]);

  fromLesson();
  fireEvent.click(await screen.findByRole("button", { name: "Stay" }));
  await waitFor(() => expect(screen.queryByRole("alertdialog")).toBeNull());
  expect(screen.getByText("Page")).toBeTruthy();
  expect(screen.getByRole("region", { name: "Lesson" })).toBeTruthy();
  expect((screen.getByRole("textbox", { name: "Student r1 draft" }) as HTMLInputElement).value).toBe("unsaved");

  fromLesson();
  fireEvent.click(await screen.findByRole("button", { name: "Leave" }));
  expect(await screen.findByText("Other")).toBeTruthy();
  expect(screen.queryByRole("region")).toBeNull();
});

it("asks before Back drops a sheet with unsaved work", async () => {
  window.history.replaceState(null, "", "/start");
  const router = setup(createBrowserHistory());
  fireEvent.click(await screen.findByRole("link", { name: "Go to page" }));
  await openTwoLayers();
  fireEvent.change(screen.getByRole("textbox", { name: "Lesson draft" }), { target: { value: "unsaved" } });

  act(() => router.history.back());
  fireEvent.click(await screen.findByRole("button", { name: "Stay" }));
  await waitFor(() => expect(router.state.location.pathname).toBe("/page"));
  expect(screen.getByRole("region", { name: "Lesson" })).toBeTruthy();

  act(() => router.history.back());
  fireEvent.click(await screen.findByRole("button", { name: "Leave" }));
  expect(await screen.findByRole("link", { name: "Go to page" })).toBeTruthy();
  expect(screen.queryByRole("region")).toBeNull();
});

it("leaves every sheet for the page already showing once their guards allow it", async () => {
  const router = setup();
  await openTwoLayers();
  fireEvent.change(screen.getByRole("textbox", { name: "Student r1 draft" }), { target: { value: "unsaved" } });
  fireEvent.click(screen.getAllByRole("button", { name: "This page" })[1]);
  fireEvent.click(await screen.findByRole("button", { name: "Stay" }));
  await waitFor(() => expect(screen.queryByRole("alertdialog")).toBeNull());
  expect(screen.getAllByRole("region")).toHaveLength(2);

  fireEvent.click(screen.getAllByRole("button", { name: "This page" })[1]);
  fireEvent.click(await screen.findByRole("button", { name: "Leave" }));
  await waitFor(() => expect(screen.queryByRole("region")).toBeNull());
  expect(router.state.location.pathname).toBe("/page");
});

it("drops a previous scope's sheets and their guards", async () => {
  setup();
  await openTwoLayers();
  fireEvent.change(screen.getByRole("textbox", { name: "Lesson draft" }), { target: { value: "unsaved" } });
  fireEvent.click(screen.getByRole("button", { name: "Switch academy" }));
  await waitFor(() => expect(screen.queryByRole("region")).toBeNull());
  fireEvent.click(screen.getByRole("button", { name: "Nour" }));
  fireEvent.click(screen.getByRole("link", { name: "Other page" }));
  expect(await screen.findByText("Other")).toBeTruthy();
  expect(screen.queryByRole("alertdialog")).toBeNull();
});
