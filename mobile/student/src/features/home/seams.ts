import type { ReactNode } from "react";

import type { AcademyDetail, ConnectedAcademy } from "../../api/academies.ts";
import type { IconName } from "../../design/icons/Icon.tsx";
import { Model } from "../../core/model.ts";
import { LatestRequest, type AccountScope } from "../../core/scope.ts";
import type { HomeSelection } from "./selection.ts";

/**
 * Typed seams for the Home shell's later milestones. Production binds `id` and `tabs.lessons`
 * (`productionSeams.tsx`); every control that depends on an unbound seam is hidden, so the shell never shows
 * a dead control.
 *
 * - `summary`: preferred name and unread state from the upcoming web student summary API.
 * - `notifications`: the Notifications destination (bell beside the greeting).
 * - `id`: milestone 11, the student ID (header shortcut). `academyId` is the selected academy, or `null` in
 *   All academies for the first available ID.
 * - `content`: milestone 10, Continue learning, Today and My records.
 * - `tabs`: tab destinations (milestone 12 Lessons with milestone 13's unit and lesson pages, later Work). The
 *   native tab bar appears once one is bound.
 */
export type HomeSeams = Readonly<{
  summary?: StudentSummarySource | null;
  notifications?: Readonly<{ open: () => void }> | null;
  id?: Readonly<{ open: (academyId: string | null) => void }> | null;
  content?: HomeContent | null;
  tabs?: TabDestinations | null;
}>;

/** What Home's later sections and tabs read: the account, the selection and the selected academy. */
export type HomeContext = Readonly<{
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
  select: (selection: HomeSelection) => void;
  /** All academies is offered (more than one academy). */
  offersAll: boolean;
  /** The summary's preferred name for the avatar, else `null`. */
  preferredName: string | null;
  openScanner: () => void;
  openPaste: () => void;
  signOut: () => void;
}>;

/**
 * One Home section; return `null` to render nothing. Called as a function, so return an element
 * (`<Today context={context} />`) rather than calling hooks here. Owns its own loading, empty and error states.
 */
export type HomeSection = (context: HomeContext) => ReactNode;

/**
 * Milestone 10. Rendered only where access allows: all sections for an active academy and All academies,
 * `records` alone for a suspended academy (official records stay readable), none before teaching starts
 * or without an open year. `continueLearning` takes the hero's place; without it the academy banner shows.
 */
export type HomeContent = Readonly<{
  continueLearning?: HomeSection;
  today?: HomeSection;
  records?: HomeSection;
}>;

export type TabKey = "lessons" | "work";
/** A tab's root content in the shared academy context. Its own native stack lives inside it. */
export type TabDestinations = Readonly<Partial<Record<TabKey, HomeSection>>>;

/**
 * The upcoming web student summary (preferred name and unread notifications), not yet in the API. Until it
 * is bound Home greets with "Hi", shows the account icon and no unread dot.
 */
export type StudentSummary = Readonly<{
  /** The student's preferred (display) name, else `null`. Never an academy record name. */
  preferredName: string | null;
  /** Whether any notification is unread across academies; `null` when unknown. */
  hasUnread: boolean | null;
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

/** Which Home content sections an academy's access allows (see `HomeContent`). */
export function allowedSections(detail: AcademyDetail | null): ReadonlySet<keyof HomeContent> {
  if (!detail) return new Set(["continueLearning", "today", "records"]);
  switch (detail.access) {
    case "active":
      return new Set(["continueLearning", "today", "records"]);
    case "suspended":
      return new Set(["records"]);
    default:
      return new Set();
  }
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

