import { createFileRoute } from "@tanstack/react-router";
import { redirect } from "@/lib/navigation";

import { staffAcademyPath } from "@/lib/routing";

// Sessions live on the schedules page now; keep older links working.
export const Route = createFileRoute("/app/$academySlug/attendance/")({ loader: async ({ params: { academySlug }, parentMatchPromise }) => (await parentMatchPromise).loaderData?.status === "ok" ? redirect(staffAcademyPath(academySlug, "/schedules")) : undefined });
