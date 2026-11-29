import { Skeleton } from "@/components/ui/skeleton";

/** Loading state in the same shell as the settings pages, so the page doesn't shift when it loads. */
export function AcademyPending() {
  return (
    <main className="page-shell min-w-0">
      <div role="status" aria-label="Loading" className="mx-auto flex w-full max-w-3xl flex-col gap-8">
        <Skeleton className="h-64 w-full rounded-xl" />
        <Skeleton className="h-40 w-full rounded-xl" />
      </div>
    </main>
  );
}
