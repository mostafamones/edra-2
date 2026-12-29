import { useQuery } from "@tanstack/react-query";

import { useAuth } from "@/modules/auth";

import { bookingRegistrationsOptions } from "./options";

/** Registration count for the sidebar and search. Shares cache with the Registrations page. */
export function useBookingRegistrationStatus(enabled = true) {
  const id = useAuth().activeAcademy?.id ?? "";
  const registrations = useQuery({ ...bookingRegistrationsOptions(id, 0), enabled: enabled && Boolean(id) });
  const total = registrations.data?.total ?? 0;
  // Registrations stays out of navigation until the academy has at least one.
  return { total, hidden: !registrations.isSuccess || total === 0 };
}
