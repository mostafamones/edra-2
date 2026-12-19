import "@tanstack/react-start/server-only";

import { createStudentRecordAs, updateStudentRecordAs, setStudentRecordsArchivedAs, previewStudentGroupChangeAs, setStudentRecordsGroupAs } from "./operations.server";
import type { RecordVersion } from "./types";

/** Cookie (web) entry points; the bearer API calls the `…As(authority, …)` operations directly. */
export async function createStudentRecord(value: unknown) {
  return createStudentRecordAs(undefined, value);
}

export async function updateStudentRecord(recordId: string, expectedVersion: number, value: unknown) {
  return updateStudentRecordAs(undefined, recordId, expectedVersion, value);
}

export async function setStudentRecordsArchived(academyId: string, academicYearId: string, records: RecordVersion[], archived: boolean) {
  return setStudentRecordsArchivedAs(undefined, academyId, academicYearId, records, archived);
}

export async function previewStudentGroupChange(scope: { academyId: string; academicYearId: string }, records: RecordVersion[], destination?: string | null) {
  return previewStudentGroupChangeAs(undefined, scope, records, destination);
}

export async function setStudentRecordsGroup(scope: { academyId: string; academicYearId: string }, records: RecordVersion[], primaryGroupId: string | null) {
  return setStudentRecordsGroupAs(undefined, scope, records, primaryGroupId);
}
