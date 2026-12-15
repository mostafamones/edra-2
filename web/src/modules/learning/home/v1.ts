import "@tanstack/react-start/server-only";

import { z } from "zod";

import { withStudentApi, type StaffApiContext } from "@/lib/api/handler";
import { apiError, apiJson, preflight, snakeKeys } from "@/lib/api/http";
import { ACADEMY_TIME_ZONE, academyDateTime, academyInstant } from "@/lib/academy-time";
import type { Authority, Db } from "@/lib/supabase/authority";
import { readOwnProfile } from "@/modules/account/server";
import { listMyAnnouncements } from "@/modules/announcements/server";
import { shiftDay } from "@/modules/calendar/events";
import { learningErrorCode, readLessonCurriculum, type Curriculum } from "@/modules/content/server";
import { readMyStudentCards, type StudentCard } from "@/modules/students/server";

import { readMyAssessmentDates, readMyAttendance, readMyClasses, readMyResults, StudentUnavailable } from "../records";
import { allowedAreas, attendanceSummary, classItems, continueLearning, nextClass, resultsSummary, todayItems } from "./project";

/**
 * GET /api/v1/student/home — the native student Home for All academies or one connected academy,
 * documented in docs/api/student-home.openapi.yaml. Identity comes from the bearer session only
 * (withStudentApi refuses staff, revoked and recovery sessions). `academy_id` merely selects one of
 * the caller's own connected academies; every source is then read as the student through the same
 * SECURITY DEFINER reads as the web portal, which recheck the account, current record, suspension
 * and publication. Each academy and source is read independently: a failure is named in
 * `unavailable` while the rest of Home stays usable. A restriction is not a failure.
 */

const READ = "GET, OPTIONS";
/** Home reads at most this many curriculum pages (100 lessons each) per academy, like the web Home. */
const LESSON_PAGES = 10;
const CLASS_DAYS = 6;

type Section = "account" | "notifications" | "continue_learning" | "today" | "results" | "attendance";
type Gap = { section: Section; academyId: string | null };

const query = z.object({ academy_id: z.guid().optional() }).strict();

/** Runs a read; StudentUnavailable (the record changed meanwhile) is an empty value, anything else a named gap. */
async function attempt<T>(gaps: Gap[], gap: Gap, read: () => Promise<T>, empty: T): Promise<T | null> {
  try {
    return await read();
  } catch (error) {
    if (error instanceof StudentUnavailable || learningErrorCode(error) === "student_unavailable") return empty;
    gaps.push(gap);
    return null;
  }
}

async function curriculum(authority: Authority, academyId: string): Promise<Pick<Curriculum, "lessons" | "resume">> {
  const lessons: Curriculum["lessons"] = [];
  let resume: Curriculum["resume"] = null;
  for (let page = 0, more = true; more && page < LESSON_PAGES; page++) {
    const result = await readLessonCurriculum({ academyId, scope: "mine", search: "", page }, authority);
    lessons.push(...result.lessons);
    resume ??= result.resume;
    more = result.hasMore;
  }
  return { lessons, resume };
}

const unitSchema = z.array(z.object({ id: z.guid(), name: z.string(), artwork: z.string().nullable(), artworkColor: z.string().nullable() }));
async function units(db: Db, academyId: string) {
  const { data, error } = await db.rpc("list_my_curriculum_units", { p_academy_id: academyId });
  if (error) throw error.message === "student_unavailable" ? new StudentUnavailable() : new Error(error.message);
  return unitSchema.parse(data);
}

async function unread(authority: Authority, cards: StudentCard[], gaps: Gap[]) {
  const counts = await Promise.all(cards.filter((card) => card.record).map(async (card) => {
    const result = await listMyAnnouncements({ academyId: card.academy.id, cursor: null, limit: 1 }, authority);
    if (result.ok) return result.data.unread ?? 0;
    if (result.code === "student_unavailable") return 0;
    gaps.push({ section: "notifications", academyId: card.academy.id });
    return 0;
  }));
  return counts.reduce((sum, count) => sum + count, 0);
}

async function account(authority: Authority, gaps: Gap[]) {
  try {
    const profile = await readOwnProfile(authority);
    return { name: profile.name, avatarUrl: profile.avatarUrl, avatarExpiresAt: profile.avatarExpiresAt };
  } catch {
    gaps.push({ section: "account", academyId: null });
    return { name: null, avatarUrl: null, avatarExpiresAt: null };
  }
}

async function academyHome(authority: Authority, card: StudentCard, today: string, gaps: Gap[]) {
  const { db } = authority;
  const id = card.academy.id;
  const areas = allowedAreas(card.access, card.record !== null);
  const inPerson = card.record?.participationType === "in_person";
  // Midday bounds a day either side survive daylight-saving midnights; items are cut to today's Cairo date.
  const from = academyInstant(shiftDay(today, -1), "12:00")!, to = academyInstant(shiftDay(today, 1), "12:00")!;
  const none = Promise.resolve(null);
  const [learning, unitList, classes, dates, results, attendance] = await Promise.all([
    areas.learning ? attempt(gaps, { section: "continue_learning", academyId: id }, () => curriculum(authority, id), { lessons: [], resume: null }) : none,
    areas.learning ? attempt(gaps, { section: "continue_learning", academyId: id }, () => units(db, id), []) : none,
    inPerson && areas.records ? attempt(gaps, { section: "today", academyId: id }, () => readMyClasses(id, today, shiftDay(today, CLASS_DAYS), db), { sessions: [], planned: [] }) : none,
    areas.work ? attempt(gaps, { section: "today", academyId: id }, () => readMyAssessmentDates(id, from, to, db), { assignments: [], exams: [] }) : none,
    areas.records ? attempt(gaps, { section: "results", academyId: id }, () => readMyResults(id, db), []) : none,
    inPerson && areas.records ? attempt(gaps, { section: "attendance", academyId: id }, () => readMyAttendance(id, db), []) : none,
  ]);
  return { id, inPerson: inPerson && areas.records, learning, unitList, classes: classes ? classItems(id, classes, academyInstant) : [], dates, results, attendance };
}

export const home = {
  GET: (request: Request) => withStudentApi(request, READ, "read", async (context: StaffApiContext) => {
    const params = query.safeParse(Object.fromEntries(new URL(request.url).searchParams));
    if (!params.success) return apiError(context, "INVALID_REQUEST");
    const { authority } = context;
    const cards = await readMyStudentCards(authority.db);
    if (!cards) return apiError(context, "SERVICE_UNAVAILABLE");
    const selected = params.data.academy_id;
    if (selected && !cards.some((card) => card.academy.id === selected)) return apiError(context, "NOT_FOUND");

    const now = new Date();
    const today = academyDateTime(now.toISOString()).date;
    const gaps: Gap[] = [];
    const scoped = cards.filter((card) => !selected || card.academy.id === selected);
    const [profile, unreadCount, reads] = await Promise.all([
      account(authority, gaps), unread(authority, cards, gaps), Promise.all(scoped.map((card) => academyHome(authority, card, today, gaps))),
    ]);

    const classes = reads.flatMap((read) => read.classes);
    const attendanceReads = reads.filter((read) => read.inPerson && read.attendance !== null);
    return apiJson(context, snakeKeys({
      scope: { academyId: selected ?? null },
      date: today,
      timeZone: ACADEMY_TIME_ZONE,
      account: profile,
      notifications: { unread: unreadCount },
      academies: cards.map((card) => ({
        id: card.academy.id, name: card.academy.name, slug: card.academy.slug, icon: card.academy.icon,
        bannerArtwork: card.academy.bannerArtwork, bannerColor: card.academy.bannerColor,
        startYear: card.startYear, access: card.access, participationType: card.record?.participationType ?? null,
        hasStudentCode: card.studentCode !== null,
        allowed: allowedAreas(card.access, card.record !== null),
      })),
      continueLearning: continueLearning(reads.filter((read) => read.learning).map((read) => ({ academyId: read.id, curriculum: read.learning!, units: read.unitList }))),
      nextClass: nextClass(classes, now),
      today: todayItems(today, reads.map((read) => ({ academyId: read.id, classes: read.classes, dates: read.dates }))),
      records: {
        results: reads.some((read) => read.results !== null)
          ? resultsSummary(reads.filter((read) => read.results !== null).map((read) => ({ academyId: read.id, items: read.results! })))
          : null,
        attendance: attendanceReads.length ? attendanceSummary(attendanceReads.map((read) => ({ items: read.attendance! }))) : null,
      },
      unavailable: [...new Map(gaps.map((gap) => [`${gap.section}:${gap.academyId}`, gap])).values()],
    }));
  }),
  OPTIONS: (request: Request) => preflight(request, READ),
};
