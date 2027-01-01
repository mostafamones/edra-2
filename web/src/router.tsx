import { createRouter } from "@tanstack/react-router";
import { getQueryClient } from "@/lib/query-client";
import { parseMaskedPublicHref } from "@/lib/routing/masked";
import { routerRewrite } from "@/lib/routing/rewrite";
import { searchRecord, stringifySearch } from "@/routes/-functions/search";
import { routeTree } from "./routeTree.gen";

export function getRouter() {
  return parseMaskedPublicHref(createRouter({
    routeTree,
    context: { queryClient: getQueryClient() },
    rewrite: routerRewrite,
    parseSearch: searchRecord,
    stringifySearch,
    scrollRestoration: true,
    defaultPreload: "intent",
    defaultPreloadStaleTime: 30_000,
  }));
}

declare module "@tanstack/react-router" {
  interface Register { router: ReturnType<typeof getRouter> }
}
