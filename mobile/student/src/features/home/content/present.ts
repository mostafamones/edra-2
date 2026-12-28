import type { AcademyAccess, AcademyDetail } from "../../../api/academies.ts";
import type {
  AttendanceSummary,
  ClassItem,
  ContinueCard,
  HomeAcademy,
  HomeSource,
  ResultsSummary,
  StudentHome,
  TodayItem,
} from "../../../api/studentHome.ts";
import type { IconName } from "../../../design/icons/Icon.tsx";
import { TYPOGRAPHY } from "../../../design/tokens/typography.ts";
import { classTarget } from "../../records/navigation.ts";
import type { HomeNavigation } from "../seams.ts";
import { HOME_CONTENT_MESSAGES as M } from "./messages.ts";

/**
 * Pure view models for Home's content: what each card and row says, where it leads (only through a bound
 * navigation hook) and which items an academy's access shows. No React, so every rule is unit-tested.
 */

export type HomeSectionKey = "continueLearning" | "today" | "records";

/**
 * Which content sections an academy's access shows: all for `active`, official records alone for
 * `suspended`, none before teaching starts or without an open year. The server already omits what it will
 * not serve; this keeps the presentation within the approved access states.
 */
export function sectionsFor(access: AcademyAccess): ReadonlySet<HomeSectionKey> {
  switch (access) {
    case "active":
      return new Set(["continueLearning", "today", "records"]);
    case "suspended":
      return new Set(["records"]);
    default:
      return new Set();
  }
}

/** A feed retry can discover a restriction before the academy detail refreshes. */
export function reconciledDetail(detail: AcademyDetail, academy: HomeAcademy | null): AcademyDetail {
  if (!academy) return detail;
  if (academy.access === "no_current_year" || detail.startYear !== academy.startYear) {
    return { ...detail, access: academy.access, startYear: academy.startYear, record: null };
  }
  return academy.access === "active" ? detail : { ...detail, access: academy.access };
}

/** One academy's or All academies' content, gated per owning academy's access. */
export type HomeContentView = Readonly<{
  cards: readonly ContinueCard[];
  nextClass: ClassItem | null;
  today: readonly TodayItem[];
  results: ResultsSummary | null;
  attendance: AttendanceSummary | null;
  /** Failed sources for this view (`continue_learning`, `today`, `results`, `attendance`). */
  unavailable: ReadonlySet<HomeSource>;
}>;

export function contentView(home: StudentHome): HomeContentView {
  const access = new Map(home.academies.map((academy) => [academy.id, academy.access]));
  const shows = (academyId: string, section: HomeSectionKey) => {
    const value = access.get(academyId);
    return value !== undefined && sectionsFor(value).has(section);
  };
  return {
    cards: home.continueLearning.filter((card) => shows(card.academyId, "continueLearning")),
    nextClass: home.nextClass && shows(home.nextClass.academyId, "today") ? home.nextClass : null,
    today: home.today.filter((item) => shows(item.academyId, "today")),
    results: home.results,
    attendance: home.attendance,
    unavailable: new Set(home.unavailable.map((entry) => entry.section)),
  };
}

/** The hero: Continue learning, else (a new term without progress) the next class, else the academy banner. */
export type Hero = Readonly<{ kind: "learning" }> | Readonly<{ kind: "upNext"; item: ClassItem }> | Readonly<{ kind: "banner" }>;

export function heroOf(view: HomeContentView): Hero {
  if (view.cards.length) return { kind: "learning" };
  if (!view.unavailable.has("continue_learning") && view.nextClass) return { kind: "upNext", item: view.nextClass };
  return { kind: "banner" };
}

const academyOf = (academies: readonly HomeAcademy[], id: string) => academies.find((academy) => academy.id === id) ?? null;

export type CardView = Readonly<{
  key: string;
  academyName: string | null;
  title: string;
  progress: string;
  artwork: string | null;
  artworkColor: string | null;
  /** Opens the lesson with its owning academy; absent until the lesson destination is bound. */
  onResume?: () => void;
  resumeLabel: string;
  accessibilityLabel: string;
}>;

/** Continue card geometry in points at 1x text; spacing mirrors the design tokens used by `HomeSections`. */
export const HERO_LAYOUT = {
  /** Vertical banner padding (2 x 20) net of the content's optical inset (2 x 8). */
  frame: 24,
  titleLines: 2,
  /** Line height of the Continue card title (25 pt Poppins Bold). */
  titleLineHeight: 32,
  /** Space between the title and the progress count. */
  countGap: 4,
  /** Minimum space between the progress count and Continue. */
  actionGap: 16,
  /** Visible Continue pill: label line plus vertical padding, never below the compact height. */
  actionPadding: 12,
  actionMinHeight: 32,
} as const;

/** Text scale for hero geometry: smaller-than-default text keeps the default card. */
function heroScale(fontScale: number): number {
  return Number.isFinite(fontScale) ? Math.max(1, fontScale) : 1;
}

function lineHeight(role: "caption" | "title" | "cardTitle" | "label"): number {
  return TYPOGRAPHY[role].lineHeight ?? 0;
}

/** The Continue pill's exact height at the current text scale, so label rounding never grows it. */
export function heroActionHeight(fontScale: number): number {
  const scale = heroScale(fontScale);
  return Math.max(HERO_LAYOUT.actionMinHeight, Math.ceil(lineHeight("label") * scale + HERO_LAYOUT.actionPadding));
}

/**
 * The hero's exact height: academy and a two-line title above a bottom row with Continue and the
 * progress count, at the current text scale. The card is fixed at this height and its text block
 * absorbs sub-point text rounding, so one- and two-line titles render the same height. Larger
 * Dynamic Type grows it proportionally.
 */
export function heroHeight(fontScale: number): number {
  const scale = heroScale(fontScale);
  const text = (lineHeight("caption") + HERO_LAYOUT.titleLineHeight * HERO_LAYOUT.titleLines) * scale;
  return Math.ceil(HERO_LAYOUT.frame + text + HERO_LAYOUT.actionGap) + heroActionHeight(fontScale);
}

export function progressLabel(progress: ContinueCard["progress"]): string {
  return `${progress.completed} of ${progress.total} complete`;
}

export function cardView(card: ContinueCard, academies: readonly HomeAcademy[], navigation?: HomeNavigation | null, position?: { index: number; count: number }): CardView {
  const academy = academyOf(academies, card.academyId);
  const title = card.unit?.name ?? card.lesson.title;
  const progress = progressLabel(card.progress);
  const openLesson = navigation?.openLesson;
  const ownArtwork = card.unit?.artwork ?? null;
  const place = position && position.count > 1 ? `${position.index + 1} of ${position.count}` : null;
  return {
    key: `${card.academyId}:${card.unit?.id ?? card.lesson.id}`,
    academyName: academy?.name ?? null,
    title,
    progress,
    // A unit without its own artwork, or a lesson outside any unit, uses the academy's banner.
    artwork: ownArtwork ?? academy?.bannerArtwork ?? null,
    artworkColor: ownArtwork ? (card.unit?.artworkColor ?? null) : (academy?.bannerColor ?? null),
    onResume: openLesson ? () => openLesson({ academyId: card.academyId, lessonId: card.lesson.id, title: card.lesson.title, unitId: card.unit?.id ?? null }) : undefined,
    resumeLabel: `${M.continueAction} ${card.lesson.title}`,
    accessibilityLabel: [academy?.name, title, progress, place].filter(Boolean).join(", "),
  };
}

/** The carousel's first card: the selected academy's first card, else the first. */
export function startIndex(cards: readonly ContinueCard[], academyId: string | null): number {
  if (!academyId) return 0;
  return Math.max(0, cards.findIndex((card) => card.academyId === academyId));
}

/** Keeps a carousel position valid when the cards change (refresh). */
export function clampIndex(index: number, count: number): number {
  return count ? Math.min(Math.max(0, index), count - 1) : 0;
}

// Times -------------------------------------------------------------------------------------------------

const dayFormatters = new Map<string, Intl.DateTimeFormat>();
/** `YYYY-MM-DD` of an instant in `timeZone`. */
export function localDate(iso: string, timeZone: string): string {
  let format = dayFormatters.get(timeZone);
  if (!format) {
    format = new Intl.DateTimeFormat("en-CA", { timeZone, year: "numeric", month: "2-digit", day: "2-digit" });
    dayFormatters.set(timeZone, format);
  }
  const parts = Object.fromEntries(format.formatToParts(new Date(iso)).map((part) => [part.type, part.value]));
  return `${parts.year}-${parts.month}-${parts.day}`;
}

const dayNumber = (date: string) => Date.UTC(Number(date.slice(0, 4)), Number(date.slice(5, 7)) - 1, Number(date.slice(8, 10))) / 86_400_000;

/** Days from `today` (`YYYY-MM-DD`) to the instant's date in `timeZone`. */
export function dayOffset(iso: string, today: string, timeZone: string): number {
  return dayNumber(localDate(iso, timeZone)) - dayNumber(today);
}

/** "4:30 PM" or "16:30" (respecting `hour12` when supplied) in the academy time zone. */
export function clockTime(iso: string, timeZone: string, locale?: string, hour12?: boolean): string {
  return new Date(iso).toLocaleTimeString(locale, {
    timeZone,
    hour: hour12 === false ? "2-digit" : "numeric",
    minute: "2-digit",
    ...(hour12 === undefined ? {} : { hour12 }),
  });
}

/** "Today", "Tomorrow", else the weekday ("Thursday") in the academy time zone. */
export function dayLabel(iso: string, today: string, timeZone: string, locale?: string): string {
  const offset = dayOffset(iso, today, timeZone);
  if (offset === 0) return "Today";
  if (offset === 1) return "Tomorrow";
  return new Date(iso).toLocaleDateString(locale, { timeZone, weekday: "long" });
}

/** A time on today's date, else prefixed with its day ("Thursday 3:00 PM"). */
function when(iso: string, today: string, timeZone: string, locale?: string, hour12?: boolean): string {
  const time = clockTime(iso, timeZone, locale, hour12);
  return dayOffset(iso, today, timeZone) === 0 ? time : `${dayLabel(iso, today, timeZone, locale)} ${time}`;
}

export type UpNextView = Readonly<{ when: string; title: string; location: string | null; academyName: string | null; onPress?: () => void; accessibilityLabel: string }>;

export function upNextView(item: ClassItem, home: Pick<StudentHome, "date" | "timeZone" | "academies" | "academyId">, navigation?: HomeNavigation | null, locale?: string, hour12?: boolean): UpNextView {
  const label = item.live ? "Live now" : `${dayLabel(item.startsAt, home.date, home.timeZone, locale)} · ${clockTime(item.startsAt, home.timeZone, locale, hour12)}`;
  const academyName = home.academyId === null ? academyOf(home.academies, item.academyId)?.name ?? null : null;
  const openClass = navigation?.openClass;
  const target = classTarget(item);
  return {
    when: label,
    title: item.title,
    location: item.location,
    academyName,
    onPress: openClass && target ? () => openClass(target) : undefined,
    accessibilityLabel: [M.upNext, academyName, item.title, label, item.location].filter(Boolean).join(", "),
  };
}

export type TodayRowView = Readonly<{
  key: string;
  icon: IconName;
  title: string;
  subtitle: string | null;
  /** Trailing value (a time, or "Open"). */
  value: string;
  /** Trailing meta: room, "Live now", "Due", "Past due", "Opens", "Closes", "Until …". */
  meta: string | null;
  onPress?: () => void;
}>;

/**
 * One Today row. In All academies the subtitle names the owning academy. Opening and closing exam edges are
 * labelled in words; a past due time reads "Past due" (late, not closed); a live class reads "Live now".
 */
export function todayRow(
  item: TodayItem,
  home: Pick<StudentHome, "date" | "timeZone" | "academies" | "academyId">,
  now: Date,
  navigation?: HomeNavigation | null,
  locale?: string,
  hour12?: boolean,
): TodayRowView {
  const subtitle = home.academyId === null ? (academyOf(home.academies, item.academyId)?.name ?? null) : null;
  const { date, timeZone } = home;
  switch (item.kind) {
    case "class": {
      const openClass = navigation?.openClass;
      const target = classTarget(item);
      return {
        key: `class:${item.sessionId ?? `${item.scheduleId}:${item.startsAt}`}:${item.academyId}`,
        icon: "school-01",
        title: item.title,
        subtitle,
        value: clockTime(item.startsAt, timeZone, locale, hour12),
        meta: item.live ? "Live now" : item.location,
        onPress: openClass && target ? () => openClass(target) : undefined,
      };
    }
    case "assignment_due": {
      const openAssignment = navigation?.openAssignment;
      return {
        key: `assignment:${item.id}`,
        icon: "file-edit",
        title: item.title,
        subtitle,
        value: when(item.dueAt, date, timeZone, locale, hour12),
        meta: Date.parse(item.dueAt) < now.getTime() ? "Past due" : "Due",
        onPress: openAssignment ? () => openAssignment({ academyId: item.academyId, assignmentId: item.id }) : undefined,
      };
    }
    case "exam": {
      const openExam = navigation?.openExam;
      const onPress = openExam ? () => openExam({ academyId: item.academyId, examId: item.id }) : undefined;
      const base = { key: `exam:${item.id}`, icon: "clock-01" as const, title: item.title, subtitle, onPress };
      if (item.phase === "opens") return { ...base, value: when(item.opensAt, date, timeZone, locale, hour12), meta: "Opens" };
      if (item.phase === "closes" && item.closesAt) return { ...base, value: when(item.closesAt, date, timeZone, locale, hour12), meta: "Closes" };
      return { ...base, value: "Open", meta: item.closesAt ? formatTimeLeft(item.closesAt, now) : null };
    }
  }
}

/** Compact remaining time: `45m left`, `27h left` (up to 48h), `3d left` (under 7d), then `1w left`. */
function formatTimeLeft(iso: string, now: Date): string | null {
  const diffMs = Date.parse(iso) - now.getTime();
  if (!Number.isFinite(diffMs) || diffMs <= 0) return null;
  const totalMinutes = Math.ceil(diffMs / 60_000);
  if (totalMinutes < 60) return `${Math.max(1, totalMinutes)}m left`;
  const totalHours = Math.ceil(diffMs / 3_600_000);
  if (totalHours <= 48) return `${totalHours}h left`;
  const totalDays = Math.ceil(totalHours / 24);
  if (totalDays < 7) return `${totalDays}d left`;
  return `${Math.floor(totalDays / 7)}w left`;
}

const TIMED_META = new Set(["Opens", "Closes", "Due", "Past due"]);

/** "Worksheet 5, Newton Academy, Due 9:59 PM"; "Physics class, 4:30 PM, Room 3". */
export function todayAccessibilityLabel(row: TodayRowView): string {
  const timing = row.meta && TIMED_META.has(row.meta) ? `${row.meta} ${row.value}` : [row.value, row.meta].filter(Boolean).join(", ");
  return [row.title, row.subtitle, timing].filter(Boolean).join(", ");
}

// Records -----------------------------------------------------------------------------------------------

/** "17.50" → "17.5", "20.00" → "20". */
export function decimal(value: string): string {
  return value.includes(".") ? value.replace(/\.?0+$/, "") : value;
}

export type RecordRowView = Readonly<{ key: "results" | "attendance"; icon: IconName; title: string; subtitle: string | null; value: string; onPress?: () => void }>;

/**
 * My records: Results (latest announced total, or "None yet" before the first) and Attendance (attended of
 * finalized classes, or "None yet" before the first). A null summary hides its row. Rows open their records
 * screen with the owning academy, or All academies, only once that destination is bound.
 */
export function recordRows(view: Pick<HomeContentView, "results" | "attendance" | "unavailable">, academyId: string | null, navigation?: HomeNavigation | null): RecordRowView[] {
  const rows: RecordRowView[] = [];
  const openResults = navigation?.openResults;
  const openAttendance = navigation?.openAttendance;
  if (view.results && !view.unavailable.has("results")) {
    const latest = view.results.latest;
    rows.push({
      key: "results",
      icon: "trophy",
      title: M.results,
      subtitle: latest ? M.latestScore : null,
      value: latest ? `${decimal(latest.total)} / ${decimal(latest.maxScore)}` : M.noneYet,
      onPress: openResults ? () => openResults({ academyId }) : undefined,
    });
  }
  if (view.attendance && !view.unavailable.has("attendance")) {
    const { attended, total } = view.attendance;
    rows.push({
      key: "attendance",
      icon: "checkmark-circle-02",
      title: M.attendance,
      subtitle: null,
      value: total ? `${attended} of ${total}` : M.noneYet,
      onPress: openAttendance ? () => openAttendance({ academyId }) : undefined,
    });
  }
  return rows;
}

/** The failed record sources' messages, so a failure is never shown as an empty value. */
export function recordFailures(unavailable: ReadonlySet<HomeSource>): string[] {
  const failures: string[] = [];
  if (unavailable.has("results")) failures.push(M.resultsUnavailable);
  if (unavailable.has("attendance")) failures.push(M.attendanceUnavailable);
  return failures;
}
