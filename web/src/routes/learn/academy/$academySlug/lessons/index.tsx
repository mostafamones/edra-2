import { createFileRoute } from "@tanstack/react-router";
import { redirect } from "@/lib/navigation";
import { academyListRedirect } from "@/routes/-functions/student";
export const Route = createFileRoute("/learn/academy/$academySlug/lessons/")({ loader: async ({ params, location, parentMatchPromise }) => { if ((await parentMatchPromise)?.status !== "success") return; redirect(academyListRedirect("lessons", params.academySlug, location.searchStr)); } });
