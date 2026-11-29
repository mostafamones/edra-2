import { createFileRoute } from "@tanstack/react-router";
import { redirect } from "@/lib/navigation";

import { staffAcademyPath } from "@/lib/routing";

// Starting a session happens on the Sessions page; keep older links working with the dialog open.
export const Route = createFileRoute("/app/$academySlug/attendance/new/")({ loader: async ({ params: { academySlug }, parentMatchPromise }) => (await parentMatchPromise).loaderData?.status === "ok" ? redirect(staffAcademyPath(academySlug, "/schedules?start=open")) : undefined });
