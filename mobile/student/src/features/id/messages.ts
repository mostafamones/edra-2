import type { StudentId } from "../../api/studentIds.ts";
import { yearSpan } from "../academy/messages.ts";
import { JOIN_MESSAGES } from "../joining/messages.ts";

/** Copy for the student ID. Status feedback and labels only, no helper text. */
export const ID_MESSAGES = {
  title: "Student ID",
  loadFailed: "Couldn't load your student ID.",
  network: JOIN_MESSAGES.network,
  rateLimited: JOIN_MESSAGES.rateLimited,
  studentRequired: JOIN_MESSAGES.studentRequired,
  empty: "No student ID yet",
  studentCode: "Student code",
  enlarge: "Enlarge QR code",
  close: "Close",
  academyDetails: "Academy details",
  suspended: "Online access suspended",
  notStarted: "Classes haven’t started yet",
} as const;

/** "Academic year 2026 to 2027", for screen readers; the card shows "2026–27". */
export function spokenYear(startYear: number): string {
  return `Academic year ${startYear} to ${startYear + 1}`;
}

/** The card's artwork header as one accessible element: academy name and year. */
export function cardHeaderLabel(id: StudentId): string {
  return id.startYear === null ? id.academy.name : `${id.academy.name}, ${spokenYear(id.startYear)}`;
}

export const cardYear = (id: StudentId): string | null => (id.startYear === null ? null : yearSpan(id.startYear));

/** Rows for Academy details (never on the card face). */
export function detailRows(id: StudentId): readonly (readonly [string, string])[] {
  const rows: [string, string][] = [];
  if (id.record.levelName) rows.push(["Level", id.record.levelName]);
  if (id.details.trackName) rows.push(["Track", id.details.trackName]);
  if (id.details.groupName) rows.push(["Group", id.details.groupName]);
  rows.push(["Participation", id.details.participationType === "in_person" ? "In person" : "Online only"]);
  return rows;
}
