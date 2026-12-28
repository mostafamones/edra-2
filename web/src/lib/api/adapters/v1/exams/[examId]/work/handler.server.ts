import "@tanstack/react-start/server-only";
import { withStaffApi } from "@/lib/api/handler";
import { preflight } from "@/lib/api/http";
import {
  archiveResponse, availabilityResponse, confirmationResponse, examCorrectionResponse, examMarksResponse, examPublicationResponse, examResolutionResponse, examStudentResponse, physicalAnswersResponse, withExamAcademy,
} from "@/modules/exams/server";

type Params = { examId: string; recordId?: string };

/** Bearer staff exam marking routes (`/api/v1/exams/{examId}/students/{recordId}…`, `…/results/publications`). */
export const student = {
  GET: (request: Request, p: Params) => withStaffApi(request, "GET, OPTIONS", "read", (c) =>
    withExamAcademy(c, p.examId, (academyId) => examStudentResponse(c, academyId, p.examId, p.recordId!))),
  OPTIONS: (request: Request) => preflight(request, "GET, OPTIONS"),
};
export const resolution = {
  POST: (request: Request, p: Params) => withStaffApi(request, "POST, OPTIONS", "read", (c) =>
    withExamAcademy(c, p.examId, (academyId) => examResolutionResponse(c, request, academyId, p.examId))),
  OPTIONS: (request: Request) => preflight(request, "POST, OPTIONS"),
};
export const physicalAnswers = {
  PATCH: (request: Request, p: Params) => withStaffApi(request, "PATCH, OPTIONS", "write", (c) =>
    withExamAcademy(c, p.examId, (academyId) => physicalAnswersResponse(c, request, academyId, p.examId, p.recordId!))),
  OPTIONS: (request: Request) => preflight(request, "PATCH, OPTIONS"),
};
export const confirmation = {
  POST: (request: Request, p: Params) => withStaffApi(request, "POST, OPTIONS", "write", (c) =>
    withExamAcademy(c, p.examId, (academyId) => confirmationResponse(c, request, academyId, p.examId, p.recordId!))),
  OPTIONS: (request: Request) => preflight(request, "POST, OPTIONS"),
};
export const marks = {
  PATCH: (request: Request, p: Params) => withStaffApi(request, "PATCH, OPTIONS", "write", (c) =>
    withExamAcademy(c, p.examId, (academyId) => examMarksResponse(c, request, academyId, p.examId, p.recordId!))),
  OPTIONS: (request: Request) => preflight(request, "PATCH, OPTIONS"),
};
export const publications = {
  POST: (request: Request, p: Params) => withStaffApi(request, "POST, OPTIONS", "write", (c) =>
    withExamAcademy(c, p.examId, (academyId) => examPublicationResponse(c, request, academyId, p.examId))),
  OPTIONS: (request: Request) => preflight(request, "POST, OPTIONS"),
};
export const availability = {
  POST: (request: Request, p: Params) => withStaffApi(request, "POST, OPTIONS", "write", (c) =>
    withExamAcademy(c, p.examId, (academyId) => availabilityResponse(c, request, academyId, p.examId))),
  OPTIONS: (request: Request) => preflight(request, "POST, OPTIONS"),
};
export const archive = {
  POST: (request: Request, p: Params) => withStaffApi(request, "POST, OPTIONS", "write", (c) =>
    withExamAcademy(c, p.examId, (academyId) => archiveResponse(c, request, academyId, p.examId))),
  OPTIONS: (request: Request) => preflight(request, "POST, OPTIONS"),
};
export const corrections = {
  POST: (request: Request, p: Params) => withStaffApi(request, "POST, OPTIONS", "write", (c) =>
    withExamAcademy(c, p.examId, (academyId) => examCorrectionResponse(c, request, academyId, p.examId))),
  OPTIONS: (request: Request) => preflight(request, "POST, OPTIONS"),
};
