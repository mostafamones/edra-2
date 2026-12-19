import type { AcademyAccess } from "../api/academies.ts";
import { ApiError } from "../api/client.ts";
import type { PublishedResult, ResultAcademy, ResultItem, ResultsService } from "../api/results.ts";
import { localDate } from "../features/home/content/present.ts";
import { PREVIEW_ACADEMY_ID, PREVIEW_OTHER_ID } from "./previewStudentHome.ts";
import { PREVIEW_JOIN } from "./samples.ts";

const TIME_ZONE = "Africa/Cairo";
const DAY = 86_400_000;
const id = (suffix: string) => `00000000-0000-4000-8000-${suffix.padStart(12, "0")}`;
const previewAcademies: readonly (readonly [string, AcademyAccess])[] = [[PREVIEW_ACADEMY_ID, "active"], [PREVIEW_OTHER_ID, "active"]];
type Connection = () => readonly (readonly [string, AcademyAccess])[];

/** Entirely synthetic, using the existing preview Work IDs for the records that offer a destination. */
export function createPreviewResults(connected: Connection = () => previewAcademies): ResultsService {
  const now = Date.now();
  const at = (daysAgo: number) => new Date(now - daysAgo * DAY).toISOString();
  const date = (daysAgo: number) => localDate(at(daysAgo), TIME_ZONE);
  const a = PREVIEW_ACADEMY_ID, b = PREVIEW_OTHER_ID;
  type Sample = Pick<PublishedResult, "academyId" | "kind" | "title" | "openWork" | "review"> & { suffix: string; daysAgo: number; score: number; max: number; corrected?: number; hasReceipt?: boolean; feedback?: string };
  const samples: Sample[] = [
    { academyId: a, kind: "exam", title: "Light exam", suffix: "b8", daysAgo: 0.07, score: 8, max: 10, openWork: true, review: "locked", hasReceipt: true },
    { academyId: a, kind: "exam", title: "Momentum exam", suffix: "b71", daysAgo: 2, score: 24, max: 25, openWork: false, review: "unavailable" },
    { academyId: b, kind: "assignment", title: "Essay planning", suffix: "b72", daysAgo: 4, score: 18, max: 20, openWork: false, review: "not_applicable" },
    { academyId: a, kind: "assignment", title: "Wave speed", suffix: "b73", daysAgo: 7, score: 17, max: 20, openWork: false, review: "not_applicable" },
    { academyId: b, kind: "assignment", title: "Reading comprehension", suffix: "4", daysAgo: 10, score: 18, max: 20, openWork: true, review: "not_applicable", hasReceipt: true, feedback: "Strong use of evidence." },
    { academyId: a, kind: "exam", title: "Motion · corrected result", suffix: "b9", daysAgo: 13, score: 8, max: 10, corrected: 5, openWork: true, review: "released", hasReceipt: true },
    { academyId: b, kind: "assignment", title: "Close reading", suffix: "b74", daysAgo: 16, score: 22, max: 25, openWork: false, review: "not_applicable" },
    { academyId: a, kind: "assignment", title: "Vector diagrams", suffix: "b75", daysAgo: 22, score: 16, max: 20, openWork: false, review: "not_applicable" },
    { academyId: a, kind: "exam", title: "Energy checkpoint", suffix: "b76", daysAgo: 28, score: 19, max: 25, openWork: false, review: "unavailable" },
    { academyId: b, kind: "assignment", title: "Sentence structure", suffix: "b77", daysAgo: 55, score: 17, max: 20, openWork: false, review: "not_applicable" },
    { academyId: a, kind: "exam", title: "Kinematics", suffix: "b78", daysAgo: 76, score: 15, max: 20, openWork: false, review: "unavailable" },
    { academyId: b, kind: "assignment", title: "Argument outline", suffix: "b79", daysAgo: 125, score: 17, max: 20, openWork: false, review: "not_applicable" },
  ];
  const pending: ResultItem = {
    id: id("b7"), academyId: a, kind: "exam", title: "Optics · awaiting result", date: date(0.1), status: "pending",
    submittedAt: at(0.1), percentage: null, review: "locked", openWork: true,
  };
  return {
    async read({ academyId, period, kind, scope, signal }) {
      if (!scope.isActive || signal?.aborted) throw new ApiError("cancelled");
      const academies: ResultAcademy[] = connected().flatMap(([id, access]) => academyId === null || id === academyId
        ? [{ id, access, name: id === a ? PREVIEW_JOIN.academy : PREVIEW_JOIN.otherAcademy }]
        : []);
      if (academyId && !academies.length) throw new ApiError("rejected", {
        failure: { status: 404, code: "NOT_FOUND", message: "Academy not found.", requestId: null, retryAfter: null, details: null },
      });
      const access = new Map(academies.map((academy) => [academy.id, academy.access]));
      const days = period === "academic_year" ? 150 : period === "90_days" ? 89 : 29;
      const from = date(days);
      const official = samples.flatMap((sample): PublishedResult[] => {
        const state = access.get(sample.academyId);
        if (!state || state === "no_current_year" || date(sample.daysAgo) < from || (kind && sample.kind !== kind)) return [];
        const active = state === "active";
        return [{
          id: id(sample.suffix), academyId: sample.academyId, title: sample.title, kind: sample.kind, status: "published",
          date: date(sample.daysAgo), publishedAt: at(sample.daysAgo),
          submittedAt: active && sample.hasReceipt ? at(sample.daysAgo + 0.04) : null,
          correctedAt: sample.corrected === undefined ? null : at(sample.corrected),
          total: String(sample.score), maxScore: String(sample.max), percentage: sample.score / sample.max * 100,
          feedback: sample.feedback ?? null, openWork: active && sample.openWork,
          review: !active && sample.kind === "exam" ? "unavailable" : sample.review,
        }];
      });
      const items = access.get(a) === "active" && kind !== "assignment" ? [...official.slice(0, 1), pending, ...official.slice(1)] : official;
      return {
        scope: { academyId, period, kind }, timeZone: TIME_ZONE, window: { from, through: date(0) }, academies, items,
        summary: {
          count: official.length,
          averagePercent: official.length ? Math.round(official.reduce((sum, item) => sum + item.percentage, 0) / official.length) : null,
        },
      };
    },
  };
}
