import { createFileRoute } from "@tanstack/react-router";
import { loadParentReportShell } from "@/routes/-functions/shell";
import { PublicParentReportPage } from "@/modules/family";

export const Route = createFileRoute("/invite/report/")({
  // Only enforces the canonical student host; the secret stays in the fragment and never reaches the server here.
  loader: () => loadParentReportShell(),
  head: () => ({ meta: [{ title: "Report · Edra" }, { name: "referrer", content: "no-referrer" }, { name: "robots", content: "noindex, nofollow" }] }),
  component: PublicParentReportPage,
});
