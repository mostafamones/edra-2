import type { LessonPagesBinding } from "../lessons/LessonsTab.tsx";
import type { ReactNode } from "react";

import type { AcademyDetail, ConnectedAcademy } from "../../api/academies.ts";
import type { StudentHomeService } from "../../api/studentHome.ts";
import type { StudentSearchService } from "../../api/studentSearch.ts";
import type { IconName } from "../../design/icons/Icon.tsx";
import { Model } from "../../core/model.ts";
import { LatestRequest, type AccountScope } from "../../core/scope.ts";
import { sectionsFor, type HomeSectionKey } from "./content/present.ts";
import type { LessonsDestinations } from "../lessons/destinations.ts";
import type { HomeSelection } from "./selection.ts";
import type { RecordsServices } from "../records/RecordsStack.tsx";
import type { ClassTarget } from "../../api/attendance.ts";

/**
 * Home's data source and typed seams for later milestones. Every control that depends on an unbound seam is
 * hidden, so Home never shows a dead control.
 *
 * - `feed`: the trusted student Home read (Continue learning, next class, Today, My records, preferred name
 *   and unread count). Production binds it; without it Home shows the academy context only.
 * - `navigation`: destinations opened from Home's content (lessons, classes, work, records). Rows and
 *   buttons whose destination is unbound are shown without an action.
 * - `summary`: preferred name and unread state where no feed answer exists (empty Home).
 * - `notifications`: the Notifications destination (bell beside the greeting).
 * - `id`: milestone 11, the student ID (header shortcut). `academyId` is the selected academy, or `null` in
 *   All academies for the first available ID.
 * - `tabs`: tab destinations (milestone 12 Lessons, later Work). The native tab bar appears once one is bound.
 */
export type HomeSeams = Readonly<{
  work?: import("../../api/work.ts").WorkService | null;
  records?: RecordsServices;
  lessonPages?: LessonPagesBinding;
  lesson?: LessonsDestinations["lesson"];
  feed?: StudentHomeService | null;
  search?: StudentSearchService | null;
  navigation?: HomeNavigation | null;
  summary?: StudentSummarySource | null;
  notifications?: Readonly<{ open: () => void }> | null;
  profile?: Readonly<{ open: () => void }> | null;
  id?: Readonly<{ open: (academyId: string | null) => void }> | null;
  tabs?: TabDestinations | null;
}>;

/**
 * Destinations opened from Home's content. Each target carries its owning academy (never the All context),
 * except records screens, which take `null` for All academies and filter by academy themselves. The
 * destination rechecks access; opening never grants anything.
 */
export type HomeNavigation = Readonly<{
  /** Lessons/player (milestone 12): resume this lesson directly. */
  openLesson?: (target: Readonly<{ academyId: string; lessonId: string; title: string; unitId: string | null }>) => void;
  /** Class detail: a started session or a planned occurrence. */
  openClass?: (target: ClassTarget) => void;
  /** Work: one assignment. */
  openAssignment?: (target: Readonly<{ academyId: string; assignmentId: string }>) => void;
  /** Work: one exam's overview (never starts an attempt). */
  openExam?: (target: Readonly<{ academyId: string; examId: string }>) => void;
  /** Records: Results, filtered to the academy or All academies. */
  openResults?: (target: Readonly<{ academyId: string | null }>) => void;
  /** Records: Attendance, filtered to the academy or All academies. */
  openAttendance?: (target: Readonly<{ academyId: string | null }>) => void;
}>;

/** What Home's later sections and tabs read: the account, the selection and the selected academy. */
export type HomeContext = Readonly<{
  openWork?: (target: import("../work/work.ts").WorkTarget, origin: import("../work/work.ts").WorkOrigin) => void;
  scope: AccountScope;
  selection: HomeSelection;
  academies: readonly ConnectedAcademy[];
  /** The selected academy's access and current-year record; `null` for All academies. */
  detail: AcademyDetail | null;
  /** Increments on every successful pull-to-refresh; reload with it. */
  refreshCount: number;
  /** The shell's shared header actions, so a tab keeps the academy selector and avatar in the same context. */
  shell: HomeShell;
}>;

/** What a tab's header needs from the shell. Choosing an academy changes the selection for every tab. */
export type HomeShell = Readonly<{
  reloadAcademies: () => void;
  refreshLearning: () => void;
  avatarUrl: string | null;
  select: (selection: HomeSelection) => void;
  /** All academies is offered (more than one academy). */
  offersAll: boolean;
  /** The summary's preferred name for the avatar, else `null`. */
  preferredName: string | null;
  openScanner: () => void;
  openPaste: () => void;
  openProfile?: () => void;
  signOut: () => void;
}>;

/**
 * A tab's root content in the shared academy context; return `null` to render nothing. Called as a function,
 * so return an element (`<Lessons context={context} />`) rather than calling hooks here.
 */
export type HomeSection = (context: HomeContext) => ReactNode;

export type TabKey = "lessons" | "work";
/** Tab roots in the shared academy context. Each owns its nested native stack. */
export type TabDestinations = Readonly<Partial<Record<TabKey, HomeSection>>>;

/**
 * The student summary (preferred name and unread notifications). Connected Home takes it from the feed;
 * this seam serves empty Home. Unbound, Home greets with "Hi", shows the account icon and no unread dot.
 */
export type StudentSummary = Readonly<{
  /** The student's preferred (display) name, else `null`. Never an academy record name. */
  preferredName: string | null;
  /** Whether any notification is unread across academies; `null` when unknown. */
  hasUnread: boolean | null;
  /** The profile picture (signed, short-lived); initials or the account icon without it. */
  avatarUrl?: string | null;
}>;

export interface StudentSummarySource {
  read(call: Readonly<{ scope: AccountScope; signal?: AbortSignal }>): Promise<StudentSummary | null>;
}

/** Reads the summary once per Home mount and on refresh. A failure leaves the neutral greeting; nothing commits after the account ends. */
export class StudentSummaryModel extends Model {
  summary: StudentSummary | null = null;
  private readonly request = new LatestRequest();
  private readonly source: StudentSummarySource | null;
  private readonly scope: AccountScope;
  private disposed = false;

  constructor(source: StudentSummarySource | null | undefined, scope: AccountScope) {
    super();
    this.source = source ?? null;
    this.scope = scope;
  }

  load(): void {
    if (!this.source || this.disposed) return;
    const ticket = this.request.begin();
    void this.source.read({ scope: this.scope, signal: ticket.signal }).then(
      (summary) => {
        if (this.disposed || !this.scope.isActive || !ticket.isCurrent() || !summary) return;
        this.summary = summary;
        this.changed();
      },
      () => {},
    );
  }

  dispose(): void {
    this.disposed = true;
    this.request.cancel();
  }
}

/** Which Home content sections an academy's access allows (see `sectionsFor`); all for All academies. */
export function allowedSections(detail: AcademyDetail | null): ReadonlySet<HomeSectionKey> {
  return detail ? sectionsFor(detail.access) : sectionsFor("active");
}

/** The connected shell's tabs, in order. Home is always first; the others appear once bound. */
export const SHELL_TABS = [
  { key: "home", title: "Home", icon: "home-07" },
  { key: "lessons", title: "Lessons", icon: "book-open-01" },
  { key: "work", title: "Work", icon: "file-edit" },
] as const satisfies readonly { key: "home" | TabKey; title: string; icon: IconName }[];

export function hasTabs(tabs: TabDestinations | null | undefined): tabs is TabDestinations {
  return Boolean(tabs && (tabs.lessons || tabs.work));
}

/** The tabs a shell shows for its bound destinations. */
export function shellTabs(tabs: TabDestinations | null | undefined) {
  return SHELL_TABS.filter((tab) => tab.key === "home" || Boolean(tabs?.[tab.key]));
}

