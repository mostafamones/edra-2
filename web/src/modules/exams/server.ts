export {
  announceResults, archiveExam, configureAvailability, confirmPhysical, correctKey, createExam, excludeQuestion, getExam, getStudent,
  listExams, listStudents, previewAudience, examAcademy, saveMarks, savePhysicalDraft, updateExam,
} from "./data";
export {
  archiveResponse, availabilityResponse, confirmationResponse, createExamResponse, examCorrectionResponse, examMarksResponse, examPublicationResponse, examResolutionResponse, examResponse, examStudentResponse, examStudentsResponse, examsResponse,
  physicalAnswersResponse, updateExamResponse, withExamAcademy,
} from "./v1";

// Student cookie web boundary (EDRA-232; review EDRA-235).
export { enterMyExam, getMyExamOverview, getMyExamReview, listMyExams } from "./student/data";
export { StudentExamStatus } from "./student/components/status";
// Student bearer boundary for native clients (src/modules/learning/exams.ts).
export {
  claimMyExamEditor, getMyExamAnswering, recordMyExamDeparture, releaseMyExamEditor, renewMyExamEditor, saveMyExamAnswers, submitMyExam,
} from "./student/data";
export { examImageStorageReady, signMyExamImages, signMyExamReviewImages, STUDENT_IMAGE_URL_SECONDS as STUDENT_EXAM_IMAGE_URL_SECONDS } from "./student/images";
export type { StudentExamErrorCode, StudentExamFailure } from "./student/types";
export { STUDENT_EXAM_PAGE_SIZE } from "./student/types";
export { StudentExamOverviewPage } from "./student/components/overview";

export { loadStudentExamOverview } from "./student/overview.server";
