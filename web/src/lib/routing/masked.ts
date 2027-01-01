import type { AnyRouter } from "@tanstack/react-router";

/**
 * A masked entry keeps its real location in history state with the internal href (`/app/{slug}…`). The router parses
 * it through the input rewrite again, which reads that as a legacy `/app/…` address and loses the page. Parse the stored
 * public href instead, so settings opened over a page stay over it.
 */
export function parseMaskedPublicHref<T extends AnyRouter>(router: T) {
  const parse = router.parseLocation;
  router.parseLocation = (location, previous) => {
    // The stored entry is the built location, which carries `publicHref` beside the history fields it is typed as.
    const temp = location.state.__tempLocation as (typeof location.state.__tempLocation & { publicHref?: string }) | undefined;
    return parse(temp?.publicHref ? { ...location, state: { ...location.state, __tempLocation: { ...temp, href: temp.publicHref } } } : location, previous);
  };
  return router;
}
