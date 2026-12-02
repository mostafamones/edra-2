import { AlertRetry } from "@/components/shared/alert-retry";
import { Alert, AlertTitle } from "@/components/ui/alert";
import { useRouter } from "@/lib/navigation";
import { StudentExamsError } from "@/modules/exams";

// Router's `reset` only clears the boundary; a failed loader's match stays in error until it reloads.
export function ExamsRouteError() {
  const { refresh } = useRouter();
  return <StudentExamsError retry={refresh} />;
}
export function UnitRouteError() {
  const { refresh } = useRouter();
  return <main className="page-shell">
    <Alert variant="destructive">
      <AlertTitle>Could not load this unit.</AlertTitle>
      <AlertRetry onClick={refresh} source="learning/unit-route" />
    </Alert>
  </main>;
}
