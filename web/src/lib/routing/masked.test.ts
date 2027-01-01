import { afterEach, expect, it, vi } from "vitest";
import { createMemoryHistory, createRootRoute, createRoute, createRouter } from "@tanstack/react-router";

vi.mock("@/lib/env/public", () => ({ publicEnv: {
  marketingOrigin: "https://edra.localhost:3000", appOrigin: "https://app.edra.localhost:3000", learnOrigin: "https://learn.edra.localhost:3000",
} }));
import { routerRewrite } from "./rewrite";
import { parseMaskedPublicHref } from "./masked";
import { settingsNavigation } from "./index";

afterEach(() => { vi.unstubAllEnvs(); vi.unstubAllGlobals(); });

it.each([false, true])("keeps the page under a masked settings address (fixed: %s)", async (fixed) => {
  vi.stubEnv("NODE_ENV", "development");
  vi.stubGlobal("window", { location: { origin: "https://app.edra.localhost:3000" }, addEventListener() {}, removeEventListener() {} });
  vi.stubGlobal("self", globalThis);
  vi.stubGlobal("document", { querySelector: () => null });
  const root = createRootRoute();
  const academy = createRoute({ getParentRoute: () => root, path: "/app/$academySlug" });
  const home = createRoute({ getParentRoute: () => academy, path: "/" });
  const history = createMemoryHistory({ initialEntries: ["/code-camp"] });
  const router = createRouter({ routeTree: root.addChildren([academy.addChildren([home])]), isServer: false, origin: "https://app.edra.localhost:3000", rewrite: routerRewrite, history });
  if (fixed) parseMaskedPublicHref(router);
  await router.load();
  const { href, mask } = settingsNavigation("/code-camp/manage/academy", { pathname: "/code-camp", search: "" })!;
  await router.navigate({ href, mask } as never);
  expect(history.location.pathname).toBe("/code-camp/manage/academy");
  // Without the fix the stored internal href is rewritten again as a legacy address and only the root matches.
  expect(router.state.location.pathname === "/app/code-camp").toBe(fixed);
  if (fixed) expect(router.state.matches.map((match) => match.routeId)).toEqual(["__root__", "/app/$academySlug", "/app/$academySlug/"]);
});
