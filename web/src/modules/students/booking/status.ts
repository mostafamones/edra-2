import { useQuery } from "@tanstack/react-query";

import { useAuth } from "@/modules/auth";

import { getStudentBookingSettings, listStudentBookingRegistrations } from "./actions";

/** Registration count and form state for the sidebar. Shares cache keys with the Students and Registrations pages. */
export function useBookingRegistrationStatus() {
  const id = useAuth().activeAcademy?.id;
  const settings = useQuery({
    queryKey: ["student-booking-settings", id],
    enabled: Boolean(id),
    queryFn: async () => {
      const result = await getStudentBookingSettings(id!);
      if (!result.ok) throw new Error(result.error);
      return result.settings;
    },
  });
  const registrations = useQuery({ queryKey: ["student-booking-registrations", id, 0], enabled: Boolean(id), queryFn: () => listStudentBookingRegistrations(id!, 0) });
  const total = registrations.data?.total ?? 0;
  // Disabled only once both reads have answered: closed form and nothing registered.
  const unavailable = settings.isSuccess && registrations.isSuccess && !settings.data.settings.open && total === 0;
  return { total, unavailable };
}
