import { ACADEMY_ACCESS, type AcademyAccess } from "./academies.ts";
import { type ApiClient } from "./client.ts";
import { read, UUID } from "./publicClient.ts";
import type { AccountScope } from "../core/scope.ts";

export const RESULTS_PERIODS = ["30_days", "90_days", "academic_year"] as const;
export type ResultsPeriod = (typeof RESULTS_PERIODS)[number];
const KINDS = ["assignment", "exam"] as const;
export type ResultKind = (typeof KINDS)[number];
const REVIEW_STATES = ["not_applicable", "unavailable", "locked", "released"] as const;

export type ResultAcademy = Readonly<{ id: string; name: string; access: AcademyAccess }>;
type ResultBase = Readonly<{
  id: string;
  academyId: string;
  title: string;
  kind: ResultKind;
  /** Cairo calendar day for the first publication, or for the pending submission. */
  date: string;
  /** Advisory. The Work request repeats the authority check. */
  openWork: boolean;
  review: (typeof REVIEW_STATES)[number];
}>;

export type PublishedResult = ResultBase & Readonly<{
  status: "published";
  submittedAt: string | null;
  publishedAt: string;
  correctedAt: string | null;
  total: string;
  maxScore: string;
  feedback: string | null;
  percentage: number;
}>;

export type PendingResult = ResultBase & Readonly<{ status: "pending"; submittedAt: string; percentage: null }>;
export type ResultItem = PublishedResult | PendingResult;

type Selection = Readonly<{ academyId: string | null; period: ResultsPeriod; kind: ResultKind | null }>;
export type ResultsCall = Selection & Readonly<{ scope: AccountScope; signal?: AbortSignal }>;
export type StudentResults = Readonly<{
  scope: Selection;
  timeZone: string;
  window: Readonly<{ from: string | null; through: string }>;
  academies: readonly ResultAcademy[];
  summary: Readonly<{ count: number; averagePercent: number | null }>;
  items: readonly ResultItem[];
}>;

export interface ResultsService {
  read(call: ResultsCall): Promise<StudentResults>;
}

const DAY = /^\d{4}-\d{2}-\d{2}$/;
const POINTS = /^\d+(?:\.\d{1,2})?$/;
const nullable = <T>(value: unknown, decode: (value: unknown) => T) => value === null ? null : decode(value);
const array = (value: unknown): unknown[] => {
  if (!Array.isArray(value)) throw new TypeError("Results array expected");
  return value;
};
const nonNegative = (value: unknown) => {
  if (typeof value !== "number" || !Number.isFinite(value) || value < 0) throw new TypeError("Invalid Results value");
  return value;
};

function decodeItem(value: unknown): ResultItem {
  const x = read.object(value);
  const kind = read.oneOf(x.kind, KINDS);
  const review = read.oneOf(x.review, REVIEW_STATES);
  const openWork = x.open_work;
  if (typeof openWork !== "boolean" || (kind === "assignment") !== (review === "not_applicable")
    || (kind === "exam" && openWork !== (review !== "unavailable"))) {
    throw new TypeError("Invalid Results access");
  }
  const base = {
    id: read.string(x.id, UUID), academyId: read.string(x.academy_id, UUID), title: read.string(x.title),
    kind, date: read.string(x.date, DAY), openWork, review,
  };
  const status = read.oneOf(x.status, ["published", "pending"]);
  if (status === "pending") {
    if (x.percentage !== null || review === "released" || "total" in x || "max_score" in x || "feedback" in x) {
      throw new TypeError("Pending result contains publication fields");
    }
    return { ...base, status, submittedAt: read.time(x.submitted_at), percentage: null };
  }
  const maxScore = read.string(x.max_score, POINTS);
  const feedback = nullable(x.feedback, read.string);
  if (!(Number(maxScore) > 0) || (kind === "exam" && feedback !== null)) throw new TypeError("Invalid published result");
  return {
    ...base, status, maxScore, feedback, total: read.string(x.total, POINTS), percentage: nonNegative(x.percentage),
    submittedAt: nullable(x.submitted_at, read.time), publishedAt: read.time(x.published_at), correctedAt: nullable(x.corrected_at, read.time),
  };
}

function decodeResults(value: unknown, requested: Selection): StudentResults {
  const body = read.object(value);
  const select = read.object(body.scope);
  const scope = {
    academyId: nullable(select.academy_id, (id) => read.string(id, UUID)),
    period: read.oneOf(select.period, RESULTS_PERIODS),
    kind: nullable(select.kind, (kind) => read.oneOf(kind, KINDS)),
  };
  if (scope.academyId !== requested.academyId || scope.period !== requested.period || scope.kind !== requested.kind) {
    throw new TypeError("Unexpected Results scope");
  }
  const dates = read.object(body.window);
  const window = { from: nullable(dates.from, (date) => read.string(date, DAY)), through: read.string(dates.through, DAY) };
  const timeZone = read.string(body.time_zone);
  // Reject unsupported zones before a result reaches date formatting in the view.
  new Intl.DateTimeFormat("en-GB", { timeZone });
  const academies = array(body.academies).map((value): ResultAcademy => {
    const a = read.object(value);
    return { id: read.string(a.id, UUID), name: read.string(a.name), access: read.oneOf(a.access, ACADEMY_ACCESS) };
  });
  const byId = new Map(academies.map((a) => [a.id, a]));
  if (byId.size !== academies.length || (scope.academyId && (academies.length !== 1 || !byId.has(scope.academyId)))) {
    throw new TypeError("Unexpected Results academies");
  }
  const items = array(body.items).map(decodeItem);
  const keys = new Set<string>();
  for (const item of items) {
    const access = byId.get(item.academyId)?.access;
    const key = `${item.academyId}/${item.kind}/${item.id}`;
    if (!access || access === "no_current_year" || (access !== "active" && (item.openWork || item.status === "pending" || item.submittedAt !== null))
      || keys.has(key) || (scope.kind && item.kind !== scope.kind) || item.date > window.through || (window.from && item.date < window.from)) {
      throw new TypeError("Out-of-scope result");
    }
    keys.add(key);
  }

  const rawSummary = read.object(body.summary);
  const count = nonNegative(rawSummary.count);
  const averagePercent = nullable(rawSummary.average_percent, nonNegative);
  if (count !== items.filter((item) => item.status === "published").length || (count === 0) !== (averagePercent === null)) {
    throw new TypeError("Invalid Results summary");
  }
  return { scope, timeZone, window, academies, summary: { count, averagePercent }, items };
}

export class ApiResultsService implements ResultsService {
  private readonly api: ApiClient;

  constructor(api: ApiClient) {
    this.api = api;
  }

  read(call: ResultsCall): Promise<StudentResults> {
    return this.api.get("api/v1/student/results", {
      scope: call.scope,
      signal: call.signal,
      query: { academy_id: call.academyId, period: call.period, kind: call.kind },
      decode: (body) => decodeResults(body, call),
    });
  }
}
