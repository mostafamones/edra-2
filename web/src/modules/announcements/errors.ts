/** Stable failure codes of announcement operations, shared by the web actions and the bearer API. */
export const ANNOUNCEMENT_ERRORS = {
  validation: "Check the announcement and try again.",
  forbidden: "You are not a staff member of this academy.",
  not_permitted: "You do not have permission to do this.",
  no_scope: "You have no announcement audience assigned. Ask an academy manager.",
  audience_rejected: "Part of this audience is outside the grades and groups assigned to you.",
  target_unavailable: "Part of this audience is no longer available. Review the audience.",
  class_unavailable: "This class is no longer available.",
  record_unavailable: "An attached record is no longer available. Remove it and try again.",
  record_released: "Students can already see this record. Choose Now instead of On publish.",
  no_recipients: "This audience has no recipients.",
  year_closed: "The academic year is closed.",
  author_unavailable: "The author is no longer active in this academy.",
  not_found: "This announcement is no longer available.",
  stale: "Someone changed this announcement. Reload and try again.",
  invalid_state: "This announcement has changed state. Reload and try again.",
  withdrawn: "This announcement was withdrawn.",
  student_unavailable: "Announcements are not available for this academy.",
  unavailable: "Couldn’t reach Edra. Check your connection and try again.",
} as const;

export type AnnouncementErrorCode = keyof typeof ANNOUNCEMENT_ERRORS;
export type AnnouncementFailure = { ok: false; code: AnnouncementErrorCode; message: string };
export type AnnouncementResult<T> = { ok: true; data: T } | AnnouncementFailure;

export const announcementFailure = (code: string): AnnouncementFailure => {
  const known = (Object.hasOwn(ANNOUNCEMENT_ERRORS, code) ? code : "unavailable") as AnnouncementErrorCode;
  return { ok: false, code: known, message: ANNOUNCEMENT_ERRORS[known] };
};

/** A database error: P0001 carries a stable code; anything else is reported as unavailable. */
export const failureFromDatabase = (error: { code?: string; message?: string }) =>
  announcementFailure(error.code === "P0001" && error.message ? error.message : "unavailable");

/** Why a scheduled announcement could not publish, for its failure notice. */
export const FAILURE_REASONS: Record<string, string> = {
  author_unavailable: "The author is no longer active in this academy.",
  not_permitted: "The author is no longer allowed to publish this audience.",
  no_scope: "The author no longer has an announcement audience assigned.",
  audience_rejected: "Part of the audience is now outside the author’s assigned grades and groups.",
  target_unavailable: "Part of the audience is no longer available.",
  no_recipients: "The audience had no recipients.",
  year_closed: "The academic year closed.",
  validation: "The announcement could not be published.",
};
