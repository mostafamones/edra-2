import { AlertRetry } from "@/components/shared/alert-retry";
import { Empty, EmptyHeader, EmptyTitle } from "@/components/ui/empty";

export function ConcernFeedback({ children, retry }: { children: React.ReactNode; retry?: () => void }) {
  return <Empty className="p-6" role={retry ? "alert" : "status"}>
    <EmptyHeader><EmptyTitle className="text-sm">{children}</EmptyTitle></EmptyHeader>
    {retry && <AlertRetry onClick={retry} source="concerns/components/feedback" />}
  </Empty>;
}
