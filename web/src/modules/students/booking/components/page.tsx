import { AcademyGate } from "@/modules/auth";

import { BookingRegistrationsList } from "./registrations";
import { BookingSettingsPanel } from "./settings";

/** Manage → Students: the booking form's settings, below enrollment and student codes. */
export function StudentBookingSettings() {
  return <AcademyGate>{(academy) => <BookingSettingsPanel academy={academy} />}</AcademyGate>;
}

/** Manage → Registrations: the registrations the booking form produced. */
export function StudentRegistrations() {
  return <AcademyGate>{(academy) => <BookingRegistrationsList academy={academy} />}</AcademyGate>;
}
