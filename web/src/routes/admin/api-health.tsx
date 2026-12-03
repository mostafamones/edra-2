import { createFileRoute } from "@tanstack/react-router";
import { AdminApiHealthView } from "@/modules/admin";

export const Route = createFileRoute("/admin/api-health")({
  head: () => ({ meta: [{ title: "API Health · Edra Admin" }] }),
  component: AdminApiHealthView,
});
