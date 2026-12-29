import { queryOptions } from "@tanstack/react-query";

import { getYearLearning } from "./actions";

export const yearLearningKey = (academyId: string) => ["year-learning", academyId] as const;

export const yearLearningOptions = (academyId: string) => queryOptions({
  queryKey: yearLearningKey(academyId),
  queryFn: async () => {
    const result = await getYearLearning(academyId);
    if (!result.ok) throw new Error(result.error);
    return result.value;
  },
});
