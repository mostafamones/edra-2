import { Badge } from "@/components/ui/badge";

import type { AnnouncementState } from "../validation";

const STATUS: Record<AnnouncementState, { label: string; variant: "secondary" | "outline" | "destructive" | "default" }> = {
  draft: { label: "Draft", variant: "outline" },
  scheduled: { label: "Scheduled", variant: "secondary" },
  failed: { label: "Not published", variant: "destructive" },
  published: { label: "Published", variant: "default" },
  withdrawn: { label: "Withdrawn", variant: "outline" },
};

export function StatusBadge({ state }: { state: AnnouncementState }) {
  return <Badge variant={STATUS[state].variant}>{STATUS[state].label}</Badge>;
}
