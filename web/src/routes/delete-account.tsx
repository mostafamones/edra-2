import { createFileRoute } from "@tanstack/react-router";

import { authHref, staffEntryHref } from "@/lib/routing";
import { MarketingDeleteAccount } from "@/modules/marketing/delete-account";
import { getSignedIn } from "@/routes/-functions/shell";

export const Route = createFileRoute("/delete-account")({
  head: () => ({ meta: [{ title: "Delete your account · Edra" }] }),
  loader: () => getSignedIn(),
  component: DeleteAccount,
});

function DeleteAccount() {
  const isSignedIn = Route.useLoaderData();
  return <MarketingDeleteAccount isSignedIn={isSignedIn} primaryHref={isSignedIn ? staffEntryHref() : authHref("signup")} signInHref={authHref()} />;
}
