import { createFileRoute } from "@tanstack/react-router";
import { AdminOverviewView } from "@/modules/admin";

export const Route = createFileRoute("/admin/")({
  head: () => ({ meta: [{ title: "Overview · Edra Admin" }] }),
  component: AdminOverviewView,
});
