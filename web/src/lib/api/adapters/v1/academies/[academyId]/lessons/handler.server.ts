import "@tanstack/react-start/server-only";

import { withStaffApi } from "@/lib/api/handler";
import { preflight } from "@/lib/api/http";
import { accessHistoryResponse, accessListResponse, grantResponse, revokeResponse } from "@/modules/content/access/v1";
import {
  assessmentOptionsResponse, createLessonResponse, lessonActionResponse, lessonHistoryResponse, lessonResponse, lessonsResponse,
  publicationCommandResponse, publicationResponse, requirementOptionsResponse, saveDraftResponse, saveVersionResponse, uploadResponse,
} from "@/modules/content/v1";

type Params = { academyId: string; lessonId: string; recordId?: string };
type AcademyParams = { academyId: string };

/** Bearer staff learning access routes (`/api/v1/academies/{academyId}/lessons/{lessonId}/access…`). */
export const access = {
  GET: (request: Request, p: Params) => withStaffApi(request, "GET, OPTIONS", "read", (c) => accessListResponse(c, p.academyId, p.lessonId, new URL(request.url).searchParams)),
  OPTIONS: (request: Request) => preflight(request, "GET, OPTIONS"),
};
export const history = {
  GET: (request: Request, p: Params) => withStaffApi(request, "GET, OPTIONS", "read", (c) => accessHistoryResponse(c, p.academyId, p.lessonId, p.recordId!)),
  OPTIONS: (request: Request) => preflight(request, "GET, OPTIONS"),
};
export const grant = {
  POST: (request: Request, p: Params) => withStaffApi(request, "POST, OPTIONS", "write", (c) => grantResponse(c, request, p.academyId, p.lessonId, p.recordId!)),
  OPTIONS: (request: Request) => preflight(request, "POST, OPTIONS"),
};
export const revoke = {
  POST: (request: Request, p: Params) => withStaffApi(request, "POST, OPTIONS", "write", (c) => revokeResponse(c, request, p.academyId, p.lessonId, p.recordId!)),
  OPTIONS: (request: Request) => preflight(request, "POST, OPTIONS"),
};

/** Bearer staff lesson routes (`/api/v1/academies/{academyId}/lessons…`): catalog, drafts, lifecycle, publication and uploads. */
export const lessons = {
  GET: (request: Request, p: AcademyParams) => withStaffApi(request, "GET, POST, OPTIONS", "read", (c) => lessonsResponse(c, p.academyId, new URL(request.url).searchParams)),
  POST: (request: Request, p: AcademyParams) => withStaffApi(request, "GET, POST, OPTIONS", "write", (c) => createLessonResponse(c, request, p.academyId)),
  OPTIONS: (request: Request) => preflight(request, "GET, POST, OPTIONS"),
};
export const lesson = {
  GET: (request: Request, p: Params) => withStaffApi(request, "GET, PATCH, OPTIONS", "read", (c) => lessonResponse(c, p.academyId, p.lessonId)),
  PATCH: (request: Request, p: Params) => withStaffApi(request, "GET, PATCH, OPTIONS", "write", (c) => saveDraftResponse(c, request, p.academyId, p.lessonId)),
  OPTIONS: (request: Request) => preflight(request, "GET, PATCH, OPTIONS"),
};
export const lessonHistory = {
  GET: (request: Request, p: Params) => withStaffApi(request, "GET, OPTIONS", "read", (c) => lessonHistoryResponse(c, p.academyId, p.lessonId)),
  OPTIONS: (request: Request) => preflight(request, "GET, OPTIONS"),
};
export const actions = {
  POST: (request: Request, p: Params) => withStaffApi(request, "POST, OPTIONS", "write", (c) => lessonActionResponse(c, request, p.academyId, p.lessonId)),
  OPTIONS: (request: Request) => preflight(request, "POST, OPTIONS"),
};
export const versions = {
  POST: (request: Request, p: Params) => withStaffApi(request, "POST, OPTIONS", "write", (c) => saveVersionResponse(c, request, p.academyId, p.lessonId)),
  OPTIONS: (request: Request) => preflight(request, "POST, OPTIONS"),
};
export const publication = {
  GET: (request: Request, p: Params) => withStaffApi(request, "GET, POST, OPTIONS", "read", (c) => publicationResponse(c, p.academyId, p.lessonId)),
  POST: (request: Request, p: Params) => withStaffApi(request, "GET, POST, OPTIONS", "write", (c) => publicationCommandResponse(c, request, p.academyId, p.lessonId)),
  OPTIONS: (request: Request) => preflight(request, "GET, POST, OPTIONS"),
};
export const requirementOptions = {
  GET: (request: Request, p: Params) => withStaffApi(request, "GET, OPTIONS", "read", (c) => requirementOptionsResponse(c, p.academyId, p.lessonId)),
  OPTIONS: (request: Request) => preflight(request, "GET, OPTIONS"),
};
export const assessmentOptions = {
  GET: (request: Request, p: Params) => withStaffApi(request, "GET, OPTIONS", "read", (c) => assessmentOptionsResponse(c, p.academyId, p.lessonId)),
  OPTIONS: (request: Request) => preflight(request, "GET, OPTIONS"),
};
export const uploads = {
  POST: (request: Request, p: Params) => withStaffApi(request, "POST, OPTIONS", "write", (c) => uploadResponse(c, request, p.academyId, p.lessonId)),
  OPTIONS: (request: Request) => preflight(request, "POST, OPTIONS"),
};
