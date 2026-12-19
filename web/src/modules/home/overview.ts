import { queryOptions } from "@tanstack/react-query";
import { createClient } from "@/lib/supabase/client";

import { overviewSchema, type Week } from "./schema";

export { overviewSchema, type Overview, type Week } from "./schema";

/** Present and late over present, late and absent; null when nothing was counted. */
export const rate = (weeks: Pick<Week, "attended" | "counted">[]) => {
  const counted = weeks.reduce((sum, week) => sum + week.counted, 0);
  return counted ? Math.round(weeks.reduce((sum, week) => sum + week.attended, 0) / counted * 100) : null;
};
export const homeOverviewOptions = (academyId: string) => queryOptions({
  queryKey: ["home", academyId, "overview"] as const,
  staleTime: 30_000,
  refetchInterval: 60_000,
  queryFn: async ({ signal }) => {
    const { data, error } = await createClient().rpc("staff_home", { p_academy_id: academyId }).abortSignal(signal);
    if (error) throw new Error("Couldn’t refresh the academy overview. Try again.");
    return overviewSchema.parse(data);
  },
});
