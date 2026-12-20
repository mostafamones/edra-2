import type { ApiClient } from '../core/api.ts'
import { Model } from '../core/model.ts'
import type { AcademyContext, AccountScope } from '../core/ownership.ts'
import { AcademiesController, type Academy } from '../features/access/academies.ts'
import type { AuthController, SelectionStore } from '../features/access/auth.ts'
import type { AssignmentRouteSummary } from '../features/assignments/workspace.ts'
import { AssignmentsModel, markingGuard, type MarkingGuard } from '../features/assignments/assignments.ts'
import type { MarkingModel } from '../features/assignments/marking.ts'
import { bindRequestPort } from '../features/sessions/binding.ts'
import { SessionDetailModel, type SessionRouteTarget } from '../features/sessions/detail.ts'
import { LiveSessionsModel } from '../features/sessions/live.ts'
import { decodeInbox, decodeStaffHome, type Chat, type StaffHome } from '../features/home/api.ts'
import { ConversationModel } from '../features/home/conversation.ts'
import { OtherChats } from '../features/home/otherChats.ts'
import { ProfileModel } from '../features/home/profile.ts'
import { AcademyRead } from '../features/home/read.ts'
import { TimetableModel } from '../features/teaching/timetable.ts'
import type { TeachingPage } from '../features/teaching/TeachingPage.tsx'
import { SchedulesModel } from '../features/sessions/schedules.ts'
import { StartSessionModel } from '../features/sessions/start.ts'
import type { AppServices, ShellTab } from './contract.ts'

export type ShellDeps = Readonly<{
  auth: Pick<AuthController, 'signOut' | 'signOutFrom'>
  scope: AccountScope
  /** The app's one client over the one auth authority, shared by every account scope. */
  client: ApiClient
  selection: SelectionStore
  services: AppServices
}>

/**
 * A voluntary academy switch while a marking sheet is open. `marks`: Save (or Retry) / Discard / Keep editing;
 * `work`: Retry / Switch without confirming / Keep open; `busy`: a request is finishing, so nothing is offered.
 */
export type SwitchGuard = Readonly<{
  academy: Academy
  marking: MarkingModel
  kind: MarkingGuard
  /** Saves (or retries) the draft, then switches if acknowledged and nothing changed the academy meanwhile. */
  save: () => Promise<void>
  /** Repeats the unconfirmed work status, then switches if acknowledged and nothing changed meanwhile. */
  retryWork: () => Promise<void>
  /** Drops the draft or unconfirmed request and switches; nothing while a request is in flight or the state changed. */
  discard: () => void
}>

/** Teaching's stack: session screens and the pages above the landing screen (groups, schedules). */
export type SessionRoute = Readonly<{ key: string; session: SessionRouteTarget; page?: undefined }> | Readonly<{ key: string; page: TeachingPage; session?: undefined }>

/** Home's history: Settings (account-level) and conversations opened from the chats (academy-scoped). */
export type HomeRoute = Readonly<{ key: string; kind: 'settings' } | { key: string; kind: 'conversation'; chat: Chat }>

/** Recent chats on Home: the newest ongoing concerns of each academy (private chats only from the others). */
export const HOME_CHATS = 20

/**
 * One account scope's signed-in shell (port of SwiftUI `SignedInRoot` + `ShellView` state): its models, the
 * selected tab and each tab's history. Built when the scope mounts; nothing carries over.
 */
export class Shell extends Model {
  tab: ShellTab = 'home'
  /** Session screens belong to the selected academy; they close when the selection changes. */
  sessionsPath: readonly SessionRoute[] = []
  /** The open assessment workspace; it belongs to the selected academy too. */
  assignment: AssignmentRouteSummary | null = null
  /** Home's history. Settings is account-level, so an academy change keeps it; conversations close. */
  homePath: readonly HomeRoute[] = []
  /** Incremented when a Home shortcut explicitly asks Teaching to show today's Agenda. */
  agendaRequests = 0

  readonly academies: AcademiesController
  /** The account's own name and picture; account-level, so academy changes keep it. */
  readonly profile: ProfileModel
  readonly sessions: LiveSessionsModel
  readonly schedules: SchedulesModel
  /** Every schedule of the selected academy, for Teaching's calendar and agenda. */
  readonly timetable: TimetableModel
  /** Every schedule including archived ones, for Teaching's Schedules view and schedule pages. */
  readonly directory: TimetableModel
  /** What Teaching's views and pages need to read for the selected academy. */
  readonly teachingDeps: Readonly<{ api: ReturnType<typeof bindRequestPort>; isCurrent: (context: AcademyContext) => boolean; owner: AcademiesController['ownership'] }>
  readonly start: StartSessionModel
  readonly assignments: AssignmentsModel
  /** Home's own active list, so the Assessments tab's status filter never changes the shortcut. */
  readonly activeAssignments: AssignmentsModel
  /** The web Staff Home projection for the selected academy. */
  readonly home: AcademyRead<StaffHome>
  /** Recent chats for the selected academy. */
  readonly chats: AcademyRead<readonly Chat[]>
  /** Private chats from the account's other academies, shown with the selected academy's chats. */
  readonly otherChats: OtherChats

  private readonly deps: ShellDeps
  private readonly api: ReturnType<typeof bindRequestPort>
  private pushes = 0

  constructor(deps: ShellDeps) {
    super()
    this.deps = deps
    const { auth, scope, client, selection, services } = deps
    // Every callback is bound to this account: a late 401 from it can't sign out the next one.
    const onUnauthenticated = () => auth.signOutFrom(scope)
    this.academies = new AcademiesController({
      api: client,
      scope,
      selection,
      onUnauthenticated,
      hasUnsavedChanges: () => this.assignments.switchNeedsConfirmation,
      onContextChange: (context) => this.contextChanged(context),
    })
    this.profile = new ProfileModel({ api: client, scope, onUnauthenticated })
    this.api = bindRequestPort(client, scope)
    const isCurrent = this.academies.isCurrent
    const owner = this.academies.ownership
    this.sessions = new LiveSessionsModel({ api: this.api, isCurrent, owner })
    this.schedules = new SchedulesModel({ api: this.api, isCurrent, owner })
    this.timetable = new TimetableModel({ api: this.api, isCurrent, owner })
    this.directory = new TimetableModel({ api: this.api, isCurrent, owner, archive: 'all' })
    this.teachingDeps = Object.freeze({ api: this.api, isCurrent, owner })
    this.start = new StartSessionModel({
      api: this.api,
      isCurrent,
      owner,
      onStarted: (context) => Promise.all([this.sessions.load(context), this.timetable.load(context)]).then(() => {}),
      newKey: services.newId,
    })
    const assignmentsEnv = {
      api: client,
      isCurrent,
      onUnauthenticated,
      onForbidden: owner.onForbidden,
      newKey: services.newId,
      feedback: services.feedback,
    }
    this.assignments = new AssignmentsModel(assignmentsEnv)
    this.activeAssignments = new AssignmentsModel(assignmentsEnv)
    const read = { api: client, scope, isCurrent, onUnauthenticated, onForbidden: owner.onForbidden }
    this.home = new AcademyRead({ ...read, path: (id) => `api/v1/academies/${encodeURIComponent(id)}/home`, decode: decodeStaffHome })
    const inbox = (id: string) => `api/v1/academies/${encodeURIComponent(id)}/concerns?status=ongoing&limit=${HOME_CHATS}`
    this.chats = new AcademyRead({ ...read, path: inbox, decode: decodeInbox })
    this.otherChats = new OtherChats({ api: client, scope, path: inbox, onUnauthenticated })
    // A started (or opened) session: its identity comes from the server acknowledgment.
    this.start.subscribe(() => {
      const destination = this.start.destination
      if (!destination) return
      this.start.destination = null
      this.showSession(destination)
    })
  }

  selectTab = (tab: ShellTab) => {
    if (tab === this.tab) return
    this.tab = tab
    this.changed()
  }

  /** Opens Teaching's Agenda root from Home's Live Sessions shortcut without disturbing ordinary tab state. */
  showLiveSessions = () => {
    this.tab = 'teaching'
    this.sessionsPath = []
    this.agendaRequests += 1
    this.changed()
  }

  openSession = (session: SessionRouteTarget) => {
    this.sessionsPath = [...this.sessionsPath, this.route(session)]
    this.changed()
  }

  /** Pushes a Teaching page (group, schedule, schedule editor) on the Teaching stack. */
  openPage = (page: TeachingPage) => {
    this.sessionsPath = [...this.sessionsPath, { key: `${page.kind}#${++this.pushes}`, page }]
    this.changed()
  }

  /** From Home or Teaching's agenda: the Teaching tab with only this session open. */
  showSession = (session: SessionRouteTarget) => {
    this.tab = 'teaching'
    this.sessionsPath = [this.route(session)]
    this.changed()
  }

  /** Opens (or, with null, closes) an assessment workspace; from Home it also selects Assessments. */
  openAssignment = (assignment: AssignmentRouteSummary | null) => {
    if (assignment) this.tab = 'assessments'
    this.assignment = assignment
    this.changed()
  }

  get settingsOpen(): boolean {
    return this.homePath.some((route) => route.kind === 'settings')
  }

  /** Settings replaces Home's history (it is the account's own page, opened from the header avatar). */
  openSettings = () => {
    this.homePath = [{ key: `settings#${++this.pushes}`, kind: 'settings' }]
    this.changed()
  }

  /** A chat from Home's recent chats, pushed on Home. */
  openChat = (chat: Chat) => {
    this.homePath = [{ key: `chat:${chat.id}#${++this.pushes}`, kind: 'conversation', chat }]
    this.changed()
  }

  /** A user pop of the Home stack. */
  popHome = (length: number) => {
    if (length >= this.homePath.length) return
    this.homePath = this.homePath.slice(0, Math.max(0, length))
    this.changed()
    // Back on Home: unread counts may have changed.
    if (!this.homePath.length) this.loadChats(this.academies.context)
  }

  /** Home's chats: the selected academy's, and private chats from the others. */
  private loadChats(context: AcademyContext | null) {
    void this.chats.load(context)
    void this.otherChats.load(context, this.academies.academies.map((academy) => academy.id))
  }

  /**
   * A conversation belongs to the account scope and academy selection it was opened in, and is read under the
   * chat's own academy: a private chat from another academy stays open only while that academy is still listed.
   */
  makeConversation = (chat: Chat) => {
    const selected = this.academies.context
    if (!selected) return null
    const own = chat.academyId === selected.academyId
    return new ConversationModel({
      api: this.deps.client,
      scope: this.deps.scope,
      context: own ? selected : Object.freeze({ academyId: chat.academyId, epoch: selected.epoch }),
      concernId: chat.id,
      isCurrent: own ? this.academies.isCurrent
        : (context) => this.academies.isCurrent(selected) && this.academies.academies.some((academy) => academy.id === context.academyId),
      onUnauthenticated: () => this.deps.auth.signOutFrom(this.deps.scope),
      onForbidden: this.academies.ownership.onForbidden,
      newId: this.deps.services.newId,
    })
  }

  /** A user pop. Back at the root, the session may have ended or been archived meanwhile: refresh the live list. */
  popSessions = (length: number) => {
    if (length >= this.sessionsPath.length) return
    this.sessionsPath = this.sessionsPath.slice(0, Math.max(0, length))
    this.changed()
    if (!this.sessionsPath.length) {
      void this.sessions.load(this.academies.context)
      void this.timetable.load(this.academies.context)
    }
  }

  /** Home academy choice. Returns a guard to present when the switch would lose unsaved marks; reselecting changes nothing. */
  chooseAcademy = (academyId: string): SwitchGuard | null => {
    if (this.academies.choose(academyId) !== 'confirm') return null
    const academy = this.academies.pendingAcademy
    const marking = this.assignments.activeMarking
    // The dialog owns the choice from here; a dismissal without a choice must not leave a pending switch behind.
    this.academies.dismissPendingSwitch()
    const kind = markingGuard(marking)
    if (!academy || !marking || !kind) return null
    const context = this.academies.context
    // The dialog can outlive the state it was opened for: every choice re-checks it.
    const unchanged = () => this.academies.context === context && this.assignments.activeMarking === marking && markingGuard(marking) === kind
    return {
      academy,
      marking,
      kind,
      save: async () => {
        if (kind !== 'marks' || !unchanged()) return
        if ((await marking.save()) && this.academies.context === context) this.academies.select(academy.id)
      },
      retryWork: async () => {
        if (kind !== 'work' || !unchanged()) return
        if ((await marking.retryWork()) && this.academies.context === context) this.academies.select(academy.id)
      },
      discard: () => {
        if (kind === 'busy' || !unchanged() || !this.assignments.discardActiveMarking()) return
        this.academies.select(academy.id)
      },
    }
  }

  /** Settings' Sign out; also reachable with zero academies. */
  signOut = () => {
    void this.deps.auth.signOut()
  }

  /**
   * The app became active: revalidate access (missed changes surface here or as a 403), then refresh live sessions
   * and Home. The profile reloads alongside, which also renews its one-hour picture URL (chats renew theirs).
   */
  foreground = async () => {
    void this.profile.load()
    if (!(await this.academies.revalidate())) return
    const context = this.academies.context
    await Promise.all([this.sessions.load(context), this.timetable.load(context), this.home.load(context), this.chats.load(context),
      this.otherChats.load(context, this.academies.academies.map((academy) => academy.id))])
  }

  /** The session screen belongs to the account scope and academy selection it was opened in. */
  makeSessionModel = (session: SessionRouteTarget) => {
    const context = this.academies.context
    return new SessionDetailModel(session, {
      api: this.api,
      isCurrent: () => !!context && this.academies.isCurrent(context),
      owner: this.academies.ownership,
      newKey: this.deps.services.newId,
      lateAfter: this.deps.services.lateDeadlines(session.academy_id),
    })
  }

  /**
   * Switching or losing an academy (suspension, removal) returns to Home and leaves its screens, which cancels
   * their work and drops pending edits, scan confirmations and any unacknowledged start, then loads the new
   * academy's lists.
   */
  private contextChanged(context: AcademyContext | null) {
    this.tab = 'home'
    this.homePath = this.homePath.filter((route) => route.kind === 'settings')
    this.sessionsPath = []
    this.assignment = null
    this.start.reset()
    void this.sessions.load(context)
    // Prefetch the start picker's schedules so it opens already populated.
    if (context) void this.schedules.load(context)
    void this.timetable.load(context)
    void this.directory.load(context)
    void this.assignments.load(context)
    void this.activeAssignments.load(context)
    void this.home.load(context)
    this.loadChats(context)
    this.changed()
  }

  private route(session: SessionRouteTarget): SessionRoute {
    return { key: `${session.id}#${++this.pushes}`, session }
  }
}

/** The API's academy icon id → bundled Hugeicons asset (`Academy.iconAsset` in the SwiftUI app). */
export function academyIcon(icon: string): string {
  return ACADEMY_ICONS.get(icon) ?? 'hugeicons-school-01'
}

const ACADEMY_ICONS = new Map([
  ['book', 'hugeicons-book-open-01'],
  ['graduate', 'hugeicons-graduation-cap'],
  ['science', 'hugeicons-microscope'],
  ['code', 'hugeicons-code'],
  ['art', 'hugeicons-paint-board'],
  ['music', 'hugeicons-music-note-01'],
  ['trophy', 'hugeicons-trophy'],
  ['world', 'hugeicons-globe-02'],
])
