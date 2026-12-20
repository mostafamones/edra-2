import { createFileRoute } from "@tanstack/react-router";
import { redirect } from "@/lib/navigation";

/** Notifications live in the sidebar bell; older links land on Home. */
export const Route = createFileRoute("/learn/notifications/")({ loader: () => redirect("/learn") });
