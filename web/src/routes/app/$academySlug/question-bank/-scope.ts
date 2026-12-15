import { notFound } from "@/lib/navigation";
import { isAcademyManager } from "@/modules/academies/roles";

type StaffResult = { status: string; academy?: { id: string; role: Parameters<typeof isAcademyManager>[0] } } | null | undefined;

/** The library opens for every active staff member of the academy resolved by the staff layout; the server re-checks each read. */
export function staffAcademy(result: StaffResult) {
  if (result?.status !== "ok" || !result.academy) return null;
  return { id: result.academy.id, manager: isAcademyManager(result.academy.role) };
}

/** PDF import opens only for managers. */
export function managerAcademy(result: StaffResult) {
  const academy = staffAcademy(result);
  if (!academy) return null;
  if (!academy.manager) notFound();
  return academy.id;
}
