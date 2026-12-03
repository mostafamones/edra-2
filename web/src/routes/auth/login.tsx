import { createFileRoute } from "@tanstack/react-router";
import { useSearchParams } from "@/lib/navigation";
import { searchRecord } from "@/routes/-functions/search";

import { useAuth } from "@/modules/auth";
import { LoginForm } from "@/modules/auth/components/forms/login";
import { safeNextPath } from "@/modules/auth/return-path";

export const Route = createFileRoute("/auth/login")({ head: () => ({ meta: [{ title: "Sign in · Edra" }] }), component: Page });

function Page() {
  const { platform } = useAuth();
  const params = searchRecord(useSearchParams().toString());
  const nextPlatform = platform === "student" || platform === "admin" ? platform : "staff";
  const nextPath = safeNextPath(params.next, "/", nextPlatform);

  return <LoginForm nextPath={nextPath} passwordReset={params.reset === "1"} phoneVerified={params.verified === "1"} hideSignup={platform === "admin"} />;
}
