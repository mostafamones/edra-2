import { createFileRoute } from "@tanstack/react-router";

import { authHref, staffEntryHref } from "@/lib/routing";
import { MarketingHome } from "@/modules/marketing/home";
// TEMPORARY: dev-only landing variant switcher, remove before opening a PR.
import { LandingSwitcher } from "@/modules/marketing/variants/switcher";
import { getSignedIn } from "@/routes/-functions/shell";

export const Route = createFileRoute("/")({ loader: () => getSignedIn(), component: Home });

function Home() {
  const isSignedIn = Route.useLoaderData();

  const props = { isSignedIn, primaryHref: isSignedIn ? staffEntryHref() : authHref("signup"), signInHref: authHref() };
  // TEMPORARY: dev-only landing variant switcher, remove before opening a PR.
  if (import.meta.env.DEV) return <LandingSwitcher {...props} />;
  return <MarketingHome {...props} />;
}
