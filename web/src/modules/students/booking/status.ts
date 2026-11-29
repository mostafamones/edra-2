import { useQuery } from "@tanstack/react-query";

import { useAuth } from "@/modules/auth";

import { bookingRegistrationsOptions, bookingSettingsOptions } from "./options";

/** Registration count and form state for the sidebar. Shares cache with the Students and Registrations pages. */
export function useBookingRegistrationStatus() {
  const id = useAuth().activeAcademy?.id ?? "";
  const settings = useQuery({ ...bookingSettingsOptions(id), enabled: Boolean(id) });
  const registrations = useQuery({ ...bookingRegistrationsOptions(id, 0), enabled: Boolean(id) });
  const total = registrations.data?.total ?? 0;
  // Disabled only once both reads have answered: closed form and nothing registered.
  const unavailable = settings.isSuccess && registrations.isSuccess && !settings.data.settings.open && total === 0;
  return { total, unavailable };
}
