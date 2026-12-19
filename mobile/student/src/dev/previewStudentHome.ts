import type { AcademyAccess } from "../api/academies.ts";
import type { ClassItem, ContinueCard, HomeAcademy, StudentHome, StudentHomeCall, StudentHomeResult, StudentHomeService, TodayItem } from "../api/studentHome.ts";
import { localDate } from "../features/home/content/present.ts";
import { PREVIEW_HOME, PREVIEW_JOIN, type PreviewJoinScenario } from "./samples.ts";

/** Ids shared with `PreviewAcademiesService` (src/dev/previewJoin.ts). */
export const PREVIEW_ACADEMY_ID = "00000000-0000-4000-8000-0000000000a1";
export const PREVIEW_OTHER_ID = "00000000-0000-4000-8000-0000000000a2";
const TIME_ZONE = "Africa/Cairo";
const uuid = (suffix: string) => `00000000-0000-4000-8000-${suffix.padStart(12, "0")}`;

const wait = (ms: number, signal?: AbortSignal) =>
  new Promise<void>((resolve) => {
    const timer = setTimeout(resolve, ms);
    signal?.addEventListener("abort", () => {
      clearTimeout(timer);
      resolve();
    });
  });

const ALLOWED: Record<AcademyAccess, HomeAcademy["allowed"]> = {
  active: { learning: true, work: true, records: true, id: true },
  suspended: { learning: false, work: false, records: true, id: true },
  not_started: { learning: false, work: false, records: true, id: true },
  no_current_year: { learning: false, work: false, records: false, id: false },
};

/**
 * A deterministic student Home for the joining preview, shaped like `GET /api/v1/student/home` and following
 * the connected preview academies and their access. Times are relative to now. Scenarios: rich content,
 * a new term led by the next class, a quiet day, failed sources, a first read that fails, and a first answer
 * that arrives late (to switch academies before it lands). Nothing leaves the device.
 */
export class PreviewStudentHomeService implements StudentHomeService {
  private readonly scenario: PreviewJoinScenario;
  private readonly connected: () => readonly (readonly [string, AcademyAccess])[];
  private reads = 0;

  constructor(scenario: PreviewJoinScenario, connected: () => readonly (readonly [string, AcademyAccess])[]) {
    this.scenario = scenario;
    this.connected = connected;
  }

  async read({ signal, academyId }: StudentHomeCall): Promise<StudentHomeResult> {
    this.reads += 1;
    await wait(this.scenario === "landingContentSlow" && this.reads === 1 ? 3500 : 700, signal);
    if (signal?.aborted) return { ok: false, error: "cancelled" };
    if (this.scenario === "landingContentFails" && this.reads === 1) return { ok: false, error: "network" };
    const academies = this.connected().map(([id, access]) => academyOf(id, access));
    if (academyId !== null && !academies.some((academy) => academy.id === academyId)) return { ok: false, error: "not_connected" };
    return { ok: true, value: this.home(academies, academyId, new Date()) };
  }

  private home(academies: readonly HomeAcademy[], academyId: string | null, now: Date): StudentHome {
    const inScope = (id: string) => academyId === null || id === academyId;
    const access = new Map(academies.map((academy) => [academy.id, academy]));
    const may = (id: string, key: keyof HomeAcademy["allowed"]) => inScope(id) && Boolean(access.get(id)?.allowed[key]);
    const inPerson = (id: string) => inScope(id) && id === PREVIEW_ACADEMY_ID && access.get(id)?.access !== "no_current_year";
    const at = (minutes: number) => new Date(now.getTime() + minutes * 60_000).toISOString();
    const newTerm = this.scenario === "landingNewTerm";
    const quiet = this.scenario === "landingQuiet" || newTerm;

    const cards: ContinueCard[] = newTerm
      ? []
      : [
          {
            academyId: PREVIEW_ACADEMY_ID,
            unit: { id: uuid("e1"), name: PREVIEW_HOME.unit, artwork: "physics/orbit", artworkColor: null },
            lesson: { id: uuid("120"), title: PREVIEW_HOME.lesson },
            progress: { completed: 3, total: 8 },
            lastActiveAt: at(-60 * 20),
          },
          {
            academyId: PREVIEW_OTHER_ID,
            unit: { id: uuid("e2"), name: PREVIEW_HOME.otherUnit, artwork: null, artworkColor: null },
            lesson: { id: uuid("115"), title: PREVIEW_HOME.otherLesson },
            progress: { completed: 1, total: 5 },
            lastActiveAt: null,
          },
          {
            academyId: PREVIEW_ACADEMY_ID,
            unit: null,
            lesson: { id: uuid("104"), title: PREVIEW_HOME.looseLesson },
            progress: { completed: 0, total: 1 },
            lastActiveAt: null,
          },
        ].filter((card) => may(card.academyId, "learning"));

    const physicsClass = (startsIn: number): ClassItem => ({
      kind: "class",
      academyId: PREVIEW_ACADEMY_ID,
      sessionId: null,
      scheduleId: uuid("c1"),
      title: PREVIEW_HOME.classTitle,
      startsAt: at(startsIn),
      endsAt: at(startsIn + 90),
      location: PREVIEW_HOME.room,
      live: false,
    });
    const candidates: (TodayItem | null)[] = [
      { kind: "exam", academyId: PREVIEW_ACADEMY_ID, id: uuid("b1"), title: PREVIEW_HOME.exam, phase: "closes", opensAt: at(-60 * 48), closesAt: at(45) },
      inPerson(PREVIEW_ACADEMY_ID) ? physicsClass(150) : null,
      { kind: "assignment_due", academyId: PREVIEW_OTHER_ID, id: uuid("b2"), title: PREVIEW_HOME.assignment, dueAt: at(-30) },
      { kind: "exam", academyId: PREVIEW_OTHER_ID, id: uuid("b3"), title: PREVIEW_HOME.otherExam, phase: "opens", opensAt: at(240), closesAt: at(60 * 30) },
    ];
    const today = quiet ? [] : candidates.filter((item): item is TodayItem => item !== null && (item.kind === "class" || may(item.academyId, "work")));

    const nextClass = inPerson(PREVIEW_ACADEMY_ID) ? physicsClass(newTerm ? 60 * 24 + 90 : 150) : null;
    const records = academies.filter((academy) => inScope(academy.id) && academy.allowed.records);
    const partial = this.scenario === "landingPartial";
    return {
      academyId,
      date: localDate(now.toISOString(), TIME_ZONE),
      timeZone: TIME_ZONE,
      account: { name: PREVIEW_JOIN.preferredName, avatarUrl: null },
      unread: this.scenario === "landingShell" ? 2 : 0,
      academies,
      continueLearning: cards,
      nextClass,
      today: partial ? [] : today,
      results: records.length
        ? newTerm || !records.some((academy) => academy.id === PREVIEW_ACADEMY_ID)
          ? { count: 0, latest: null }
          : {
              count: 4,
              latest: { academyId: PREVIEW_ACADEMY_ID, kind: "exam", id: uuid("b9"), title: PREVIEW_HOME.result, total: "8.00", maxScore: "10.00", publishedAt: at(-60 * 26) },
            }
        : null,
      attendance: inPerson(PREVIEW_ACADEMY_ID) && records.some((academy) => academy.id === PREVIEW_ACADEMY_ID) ? (newTerm ? { attended: 0, total: 0 } : { attended: 24, total: 26 }) : null,
      unavailable: partial
        ? [
            { section: "today", academyId: academyId ?? PREVIEW_OTHER_ID },
            { section: "results", academyId: academyId ?? PREVIEW_ACADEMY_ID },
          ]
        : [],
    };
  }
}

function academyOf(id: string, access: AcademyAccess): HomeAcademy {
  const other = id === PREVIEW_OTHER_ID;
  return {
    id,
    name: other ? PREVIEW_JOIN.otherAcademy : PREVIEW_JOIN.academy,
    bannerArtwork: other ? "languages/open-book" : "physics/orbit",
    bannerColor: null,
    startYear: access === "no_current_year" ? null : 2026,
    access,
    hasStudentCode: !other && access !== "no_current_year",
    allowed: ALLOWED[access],
  };
}
