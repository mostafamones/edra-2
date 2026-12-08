/**
 * The narrow student-code contract other modules may import (attendance uses it to normalize a
 * scanned or typed code identically to the database's `normalize_student_code`).
 */
export { normalizeStudentCode, STUDENT_CODE_MAX_LENGTH } from "./codes/pattern";
/** Attendance writes refresh the affected students' Progress and viewing timeline. */
export { invalidateStudentProgress } from "./records/progress-keys";
