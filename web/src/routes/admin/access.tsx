import { createFileRoute } from "@tanstack/react-router";
import { AdminAccessView } from "@/modules/admin";

export const Route = createFileRoute("/admin/access")({
  head: () => ({ meta: [{ title: "Access · Edra Admin" }] }),
  component: AdminAccessView,
});
