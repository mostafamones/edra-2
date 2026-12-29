import { ACADEMY_ROLE_LABELS } from "@/modules/academies/roles";

import type { InvitationRow } from "./types";

export const ROLE_LABELS = ACADEMY_ROLE_LABELS;

export const STATUS_LABELS: Record<InvitationRow["status"], string> = {
  pending: "Pending",
  accepted: "Accepted",
  revoked: "Revoked",
  expired: "Expired",
};

/** "+201012345678" or "201012345678" → "01012345678": Egyptian numbers show without the country code. */
export function displayStaffPhone(phone: string) {
  const match = /^\+?20(1\d{9})$/.exec(phone);
  return match ? `0${match[1]}` : phone;
}

export function formatDate(value: string) {
  return new Date(value).toLocaleString("en-GB", { dateStyle: "medium", timeStyle: "short" });
}
