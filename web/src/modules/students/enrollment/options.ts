import { queryOptions } from "@tanstack/react-query";

import { getStudentEnrollmentSettings } from "./actions";

export const enrollmentSettingsOptions = (academyId: string) => queryOptions({
  queryKey: ["student-enrollment", academyId] as const,
  queryFn: async () => {
    const result = await getStudentEnrollmentSettings(academyId);
    if (!result.ok) throw new Error(result.error);
    return result.settings;
  },
});
