import type { ApiClient } from '../core/api.ts'
import { Model } from '../core/model.ts'
import type { AcademyContext, AccountScope } from '../core/ownership.ts'
import { AcademiesController, type Academy } from '../features/access/academies.ts'
import { AccountApi, type Upload } from '../features/account/api.ts'
import { AccountModel } from '../features/account/model.ts'
import { PushDevices, type DeviceIdStore, type PushPermission, type TokenSource } from '../features/account/push.ts'
import type { AccountPage } from '../features/home/SettingsScreen.tsx'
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
import type { TeachingPage } from '../features/teaching/pages.ts'
import type { TeachingView } from '../features/teaching/ui.tsx'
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
  /** Device pieces of the account settings; absent (tests, no native modules), pictures can't upload and no push registers. */
  device?: AccountDevice
}>

export type AccountDevice = Readonly<{
  upload: Upload
  push?: Readonly<{ tokens: TokenSource; store: DeviceIdStore; permission: () => Promise<PushPermission> }>
}>

/** An account page pushed after Settings on the stack that holds it. */
export type AccountRoute = Readonly<{ key: string; page: AccountPage }>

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
  /** The tab a chat was opened from (another page's notifications); backing out of Home's stack returns there. */
  private homeReturn: ShellTab | null = null
  /** Settings pushed on another tab's stack from its top bar picture, so back stays on that tab. */
  settingsTab: ShellTab | null = null
  settingsKey = 'settings'
  /** Incremented when Home explicitly asks Teaching to show its Agenda (on `agendaDay`, or today). */
  agendaRequests = 0
  /** The academy-local day the latest agenda request opens on; null for today. */
  agendaDay: string | null = null
  /** The view Teaching shows (Agenda, Groups, or Sessions' Schedules and History); a destination selects it. */
  teachingView: TeachingView = 'agenda'
  /** Incremented when the navigation's Search button asks the Students directory to focus its search field. */
  searchRequests = 0
  /** Account pages pushed after Settings (Edit profile, Phone number, Notifications), on Settings' own stack. */
  accountPath: readonly AccountRoute[] = []
  /** This device's notification permission, as last checked (never asked outside Settings > Notifications). */
  pushPermission: PushPermission = 'unavailable'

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
  /** The account's names, picture, login phone and preferences (`/api/v1/account`); account-level like the profile. */
  readonly account: AccountModel
  readonly accountApi: AccountApi
  /** This device's push registration; null without the native notifications module. */
  readonly push: PushDevices | null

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
    const upload = deps.device?.upload ?? (async () => { throw new Error('unavailable') })
    this.accountApi = new AccountApi({ api: client, signal: scope.signal, newId: services.newId, upload })
    const push = deps.device?.push
    this.push = push ? new PushDevices({ api: this.accountApi, tokens: push.tokens, store: push.store, newId: services.newId, isActive: () => scope.isActive }) : null
    this.account = new AccountModel({
      api: this.accountApi,
      scope,
      onUnauthenticated,
      // A new name or picture shows in Settings and every top bar (the profile also renews the picture URL).
      onIdentityChanged: () => void this.loadAccountAndProfile(),
      onPreferences: (preferences) => void this.push?.sync(this.pushPermission, preferences),
    })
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
    // Choosing a tab by hand replaces any remembered return, so a later back never jumps somewhere stale.
    this.homeReturn = null
    this.setTab(tab)
    this.changed()
  }

  /**
   * Every tab change goes through here. Settings pushed over a tab belongs to that visit: leaving the tab closes it,
   * so it never waits on top of the tab's stack while records are pushed beneath it.
   */
  private setTab(tab: ShellTab) {
    if (this.settingsTab && this.settingsTab !== tab) {
      this.settingsTab = null
      this.accountPath = []
    }
    this.tab = tab
  }

  setTeachingView = (view: TeachingView) => {
    if (view === this.teachingView) return
    this.teachingView = view
    if (view === 'schedules' && this.academies.context) void this.directory.load(this.academies.context)
    this.changed()
  }

  /** The navigation's Search button: the Students directory with its search field focused. */
  showSearch = () => {
    this.setTab('students')
    this.searchRequests += 1
    this.changed()
  }

  /** Opens Teaching's Agenda root from Home's Live Sessions shortcut without disturbing ordinary tab state. */
  showLiveSessions = () => this.showAgenda(null)

  /** Teaching's Agenda on an academy-local day (Home's Tomorrow rows), or today for null. */
  showAgenda = (day: string | null) => {
    this.agendaDay = day
    this.setTab('teaching')
    this.teachingView = 'agenda'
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
    this.setTab('teaching')
    this.sessionsPath = [this.route(session)]
    this.changed()
  }

  /** Opens (or, with null, closes) an assessment workspace; from Home it also selects Assessments. */
  openAssignment = (assignment: AssignmentRouteSummary | null) => {
    if (assignment) this.setTab('assessments')
    this.assignment = assignment
    this.changed()
  }

  get settingsOpen(): boolean {
    return this.settingsTab !== null || this.homePath.some((route) => route.kind === 'settings')
  }

  /** Settings replaces Home's history (it is the account's own page, opened from Home's top bar picture). */
  openSettings = () => {
    // One Settings at a time: Home's replaces any pushed over another tab.
    this.settingsTab = null
    this.openOnHome({ key: `settings#${++this.pushes}`, kind: 'settings' }, undefined)
  }

  /** Settings from a page's top bar picture: pushed over that tab, so back returns to the same page. */
  openSettingsOn = (tab: ShellTab) => {
    if (tab === 'home') return this.openSettings()
    this.setTab(tab)
    this.settingsTab = tab
    this.settingsKey = `settings#${++this.pushes}`
    // A fresh Settings: no account pages left from an earlier visit, and no second Settings on Home.
    this.accountPath = []
    this.homePath = this.homePath.filter((route) => route.kind !== 'settings')
    this.changed()
  }

  /** A user pop of Settings pushed on another tab. */
  closeSettings = () => {
    if (!this.settingsTab) return
    this.settingsTab = null
    this.accountPath = []
    this.changed()
  }

  /** An account page from Settings, pushed on the same stack. */
  openAccountPage = (page: AccountPage) => {
    if (!this.settingsOpen) return
    this.accountPath = [...this.accountPath, { key: `account:${page}#${++this.pushes}`, page }]
    this.changed()
  }

  /** A user pop back to `length` account pages (0 shows Settings again). */
  popAccount = (length: number) => {
    if (length >= this.accountPath.length) return
    this.accountPath = this.accountPath.slice(0, Math.max(0, length))
    this.changed()
  }

  /** Checks (never asks) the notification permission, then registers or removes this device to match. */
  refreshPush = async () => {
    const check = this.deps.device?.push?.permission
    if (!check) return
    const permission = await check().catch(() => 'unavailable' as const)
    if (!this.deps.scope.isActive) return
    this.setPushPermission(permission)
  }

  setPushPermission = (permission: PushPermission) => {
    if (permission !== this.pushPermission) {
      this.pushPermission = permission
      this.changed()
    }
    void this.push?.sync(permission, this.account.preferences)
  }

  /**
   * A chat from Home's recent chats or the notifications bell, pushed on Home. Opened `from` another tab, backing out
   * of it returns to that tab.
   */
  openChat = (chat: Chat, from?: ShellTab) => {
    this.openOnHome({ key: `chat:${chat.id}#${++this.pushes}`, kind: 'conversation', chat }, from)
  }

  private openOnHome(route: HomeRoute, from: ShellTab | undefined) {
    if (from !== undefined) {
      this.homeReturn = from === 'home' ? null : from
      this.setTab('home')
    }
    this.homePath = [route]
    this.accountPath = []
    this.changed()
  }

  /** A user pop of the Home stack; account pages after Home's Settings count as part of it. */
  popHome = (length: number) => {
    const settingsOnHome = this.homePath.at(-1)?.kind === 'settings'
    if (settingsOnHome && this.accountPath.length && length >= this.homePath.length) return this.popAccount(length - this.homePath.length)
    if (length >= this.homePath.length) return
    if (settingsOnHome) this.accountPath = []
    this.homePath = this.homePath.slice(0, Math.max(0, length))
    if (!this.homePath.length && this.homeReturn) {
      this.setTab(this.homeReturn)
      this.homeReturn = null
    }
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

  /** Settings' Sign out; also reachable with zero academies. This device's push token goes first (bounded). */
  signOut = () => {
    if (!this.push) return void this.deps.auth.signOut()
    void this.push.unregister().catch(() => {}).finally(() => void this.deps.auth.signOut())
  }

  /**
   * Loads `/api/v1/account` and hydrates `profile` from it to avoid a duplicate `/api/v1/me` call.
   * Falls back to `/api/v1/me` on older servers that do not expose `/api/v1/account`.
   */
  loadAccountAndProfile = async () => {
    await this.account.load()
    if (!this.deps.scope.isActive) return
    if (this.account.status === 'ready' && this.account.account) {
      this.profile.applyAccount(this.account.account)
      return
    }
    if (this.account.status === 'unsupported') {
      await this.profile.load()
    }
  }

  /**
   * The app became active: revalidate access (missed changes surface here or as a 403), then refresh live sessions
   * and Home. The account reloads alongside, renewing the one-hour picture URL and hydrating `profile`.
   */
  foreground = async () => {
    void this.loadAccountAndProfile()
    void this.refreshPush()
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
   * Switching an academy stays on the current destination while clearing academy-scoped pushed routes, pending
   * edits, scan confirmations and any unacknowledged start, then loads the new academy's lists. Losing access
   * (`context === null`) returns to Home so the academy chooser can take over.
   */
  private contextChanged(context: AcademyContext | null) {
    if (!context) {
      this.setTab('home')
      this.teachingView = 'agenda'
    }
    this.homePath = this.homePath.filter((route) => route.kind === 'settings')
    this.sessionsPath = []
    this.assignment = null
    this.agendaDay = null
    this.start.reset()
    void this.sessions.load(context)
    void this.timetable.load(context)
    // Load the archived-inclusive directory only while Teaching > Schedules is active; clear stale academy data otherwise.
    void this.directory.load(this.teachingView === 'schedules' ? context : null)
    // Avoid duplicate active-assignments requests when the Assessments filter is already on the default active view.
    if (this.assignments.filter === 'active') {
      void this.assignments.load(context).then(() => {
        if (this.academies.context === context && this.assignments.filter === 'active') {
          this.activeAssignments.mirrorFrom(this.assignments)
        }
      })
    } else {
      void this.assignments.load(context)
      void this.activeAssignments.load(context)
    }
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
