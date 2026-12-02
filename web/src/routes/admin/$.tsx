import { createFileRoute } from "@tanstack/react-router";
import { notFound } from "@/lib/navigation";

export const Route = createFileRoute("/admin/$")({
  loader: () => notFound(),
  component: () => null,
});
