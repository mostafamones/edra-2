import { queryOptions } from "@tanstack/react-query";

import { getStudentBookingSettings, listStudentBookingRegistrations } from "./actions";

export const bookingSettingsOptions = (academyId: string) => queryOptions({
  queryKey: ["student-booking-settings", academyId] as const,
  queryFn: async () => {
    const result = await getStudentBookingSettings(academyId);
    if (!result.ok) throw new Error(result.error);
    return result.settings;
  },
});

export const bookingRegistrationsOptions = (academyId: string, page: number) => queryOptions({
  queryKey: ["student-booking-registrations", academyId, page] as const,
  queryFn: () => listStudentBookingRegistrations(academyId, page),
});
