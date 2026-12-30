import { useEffect, useMemo, useRef, useState, useSyncExternalStore, type ReactNode } from 'react'
import { AppState, Platform, View, Pressable } from 'react-native'
import { ApiClient } from '../core/api.ts'
import type { AcademyContext, AccountScope } from '../core/ownership.ts'
import { AccessRoot } from '../features/access/AccessRoot.tsx'
import type { AuthController } from '../features/access/auth.ts'
// Extensionless so Metro picks `platform.ios.ts` on iOS.
import { createPlatformAccess } from '../features/access/platform'
import type { PlatformAccess } from '../features/access/platformTypes.ts'
import { systemConfirm, type AssessmentPlatform } from '../features/assignments/platform.ts'
import { workspacePrefetch } from '../features/assignments/workspace.ts'
import { afterDiscarding, discardDialog, unsavedEdits } from '../design/unsavedEdits.ts'
import type { AnnouncementDeps, AnnouncementRecord, Box, Target } from '../features/announcements/contract.ts'
import { AnnouncementEntryModel, type PrefillQuery } from '../features/home/announcementEntry.ts'
import { HomeHeader } from '../features/home/HomeScreen.tsx'
import { HomeView } from '../features/home/HomeView.tsx'
import { NotificationsModel } from '../features/home/notifications.tsx'
import { chatName, homeChats } from '../features/home/present.ts'
import { accountDevice } from '../features/account/device.ts'
import { pushTarget, type PushTarget } from '../features/account/push.ts'
import { nativePush } from '../features/account/pushNative.ts'
import { Unavailable } from '../features/sessions/screens/parts.tsx'
import { LaunchScreen } from '../design/LaunchScreen.tsx'
import type { SessionsPlatform } from '../features/sessions/screens/platform.ts'
import type { StudentProfileExtras } from '../features/teaching/TeachingPage.tsx'
import { isEditorPage, pastAsSession } from '../features/teaching/pages.ts'
import { studentEvents } from '../features/students/events.ts'
import { StudentIntentPrefetch } from '../features/students/intentPrefetch.ts'
import { studentAssessmentRecord, type StudentAssessmentLink } from '../features/students/present.ts'
import { isCouponRoute, isFullScreenStudentRoute, StudentsNavigator } from '../features/students/navigation.ts'
import { decodeSearch } from '../features/concerns/api.ts'
import { InboxModel, SearchModel, threadPrefetch, type ConcernDeps } from '../features/concerns/models.ts'
import { concernRouteOptions, ConcernsNavigator } from '../features/concerns/navigation.ts'
import { clearDownloads, concernMedia, lessonMedia } from '../platform/services/media.ts'
import { createConcernLive, type ConcernLive } from '../platform/services/realtime.ts'
import { BAR_BUTTON, BAR_HEIGHT, PageFrame } from '../chrome/PageTop.tsx'
import { NotificationsBell } from '../features/home/NotificationsBell.tsx'
import { AcademyLookContext } from '../features/access/AcademyFace.tsx'
import { setTimeFormat } from '../core/clock.ts'
import { learningRouteOptions, LearningNavigator, type LearningSegment } from '../features/learning/navigation.ts'
import { destinationOf, parseNavPrefs, targetOf, titleOf, type Destination, type NavPrefs } from './destinations.ts'
import { type SearchEntry, type UniversalSearchDeps } from './universalSearch.ts'
import { createCombinedConcernRecordSource } from '../features/records/sources.ts'
import { LearningModels } from '../features/learning/learningModels.ts'
import { seedRecord } from '../features/notes/present.ts'
import { AcademyChooser } from '../features/access/AcademyChooser.tsx'
import { Text as DSText } from '../design/components.tsx'
import { Avatar } from '../features/home/Avatar.tsx'
import { StartSessionSheet } from '../features/sessions/screens/StartSessionScreen.tsx'
import type { AppChrome, AppServices, EdraAppProps, ShellTab } from './contract.ts'
import {
  AnnouncementsScreen, AssignmentsScreen, ComposeButton, ConcernRouteScreen, ConcernsScreen, ConversationRoute, ConversationScreen, CouponRouteScreen,
  DeleteAccountScreen, EditProfileScreen, ExamWorkspaceRoute, LearningRouteScreen, LearningScreen, NotificationsScreen, PhoneScreen, SessionLessons, SessionScreen,
  SettingsScreen, StudentForm, StudentProfile, StudentsActions, StudentsScreen, TeachingPageScreen, TeachingScreen, WorkspaceScreen,
} from './screens.ts'
import type { Chat } from '../features/home/api.ts'
import { academyIcon, Shell, type SwitchGuard } from './shell.ts'
import { recordGuardDialog, switchDialog } from './guards.ts'
import type { NormalizedRecord } from '../features/records/contract.ts'
import { openRecord } from './recordRouting.ts'
import { warmUnread } from './warmup.ts'
import { NoteComposerSheet, NoteHistorySection, type NoteDeps, type NoteRequest, type NoteSeed } from '../features/notes/index.ts'
import type { LiveSession } from '../features/sessions/contract.ts'

let processAccess: PlatformAccess | null = null

/**
 * The Edra instructor app below the foundation's providers (safe area, status bar, theme): sign-in, then the
 * signed-in shell per account scope. Port of the SwiftUI `RootView`, `SignedInRoot` and `ShellView`.
 */
export function EdraApp({ chrome, sessions, assessments, services, access: injected }: EdraAppProps) {
  // The platform authority is created once per process; one ApiClient per mounted authority shares its refresh.
  const access = injected ?? (processAccess ??= createPlatformAccess())
  const client = useMemo(
    () => (access.configured ? new ApiClient({ origin: access.apiOrigin, auth: access.authority, fetch: services.fetch, newId: services.newId }) : null),
    // The client must not change with the services object's identity.
    [access],
  )
  // One realtime socket per process, signed with the same session token as the API.
  const live = useMemo(() => (access.configured ? createConcernLive(() => access.authority.accessToken(false)) : null), [access])
  return (
    <AccessRoot
      access={access}
      signedIn={(auth, scope, configured) => (
        <SignedInShell auth={auth} scope={scope} client={client!} live={live} selection={configured.selection} services={services} chrome={chrome} sessions={sessions} assessments={assessments} />
      )}
    />
  )
}

type ShellProps = {
  auth: AuthController
  scope: AccountScope
  client: ApiClient
  live: ConcernLive | null
  selection: Extract<PlatformAccess, { configured: true }>['selection']
  services: AppServices
  chrome: AppChrome
  sessions: SessionsPlatform
  assessments: AssessmentPlatform
}

/** Mounted once per account scope (`AccessRoot` keys it), so every model and history starts fresh. */
function SignedInShell({ auth, scope, client, live, selection, services, chrome, sessions: sessionsPlatform, assessments: assessmentPlatform }: ShellProps) {
  const [shell] = useState(() => new Shell({ auth, scope, client, selection, services, device: accountDevice() }))
  const { academies, profile } = shell
  useSyncExternalStore(shell.subscribe, () => shell.version)
  useSyncExternalStore(shell.account.subscribe, () => shell.account.version)
  // Every time label follows the account's time format; set before the screens below render.
  setTimeFormat(shell.account.account?.preferences.timeFormat)
  useSyncExternalStore(academies.subscribe, () => academies.version)
  useSyncExternalStore(profile.subscribe, () => profile.version)

  useEffect(() => void academies.load(), [academies])
  useEffect(() => void profile.load(), [profile])
  // The account (names, phone, preferences) and this device's push registration; the permission is only checked here.
  useEffect(() => {
    nativePush.configure()
    void shell.account.load()
    void shell.refreshPush()
    return () => shell.push?.dispose()
  }, [shell])
  // The bell's unread count follows the selected academy and refreshes on foreground.
  const [notifications] = useState(() => new NotificationsModel({ api: client, scope, isCurrent: academies.isCurrent, onUnauthenticated: () => auth.signOutFrom(scope) }))
  useEffect(() => void notifications.refresh(academies.context), [notifications, academies.context])
  useEffect(() => {
    const subscription = AppState.addEventListener('change', (next) => next === 'active' && void notifications.refresh())
    return () => subscription.remove()
  }, [notifications])
  // Revalidate access whenever the app becomes active again (SwiftUI scenePhase `.active`).
  useEffect(() => {
    let last = AppState.currentState
    const subscription = AppState.addEventListener('change', (next) => {
      if (next === 'active' && last !== 'active') void shell.foreground()
      last = next
    })
    return () => subscription.remove()
  }, [shell])

  const selected = academies.selected
  const context = academies.context
  const announcementDeps = useMemo<AnnouncementDeps | null>(() => (context ? {
    api: client,
    scope,
    context,
    isCurrent: academies.isCurrent,
    onUnauthenticated: () => auth.signOutFrom(scope),
    onForbidden: () => void academies.revalidate(),
    newId: services.newId,
  } : null), [context?.academyId, context?.epoch])
  const announcementEntry = useMemo(
    () => (announcementDeps ? new AnnouncementEntryModel(announcementDeps) : null),
    [announcementDeps],
  )
  useSyncExternalStore(
    announcementEntry?.subscribe ?? noSubscribe,
    () => announcementEntry?.version ?? 0,
  )
  const [announcementPresentation, setAnnouncementPresentation] = useState<{
    key: number
    initialBox: Box
    prefill?: { target: Target; records: AnnouncementRecord[] }
  } | null>(null)
  const announcementKeyRef = useRef(0)
  const pendingAfterAnnouncementRef = useRef<(() => void) | null>(null)

  useEffect(() => {
    setAnnouncementPresentation(null)
    pendingAfterAnnouncementRef.current = null
    if (!announcementEntry) return
    void announcementEntry.refresh()
    return () => announcementEntry.close()
  }, [announcementEntry])

  useEffect(() => {
    const subscription = AppState.addEventListener('change', (next) => {
      if (next === 'active') void announcementEntry?.refresh()
    })
    return () => subscription.remove()
  }, [announcementEntry])

  const openAnnouncements = (initialBox: Box, prefill?: { target: Target; records: AnnouncementRecord[] }) => {
    if (!announcementDeps) return
    pendingAfterAnnouncementRef.current = null
    setAnnouncementPresentation({ key: ++announcementKeyRef.current, initialBox, prefill })
  }

  const openAnnouncementPrefill = async (query: PrefillQuery) => {
    if (!announcementEntry) return
    const prefill = await announcementEntry.loadPrefill(query)
    if (prefill) {
      openAnnouncements('sent', prefill)
      return
    }
    if (announcementEntry.prefillError) {
      const message = announcementEntry.prefillError
      sessionsPlatform.present({
        style: 'alert',
        title: "Couldn't start announcement",
        message,
        actions: [
          { title: 'Retry', onPress: () => void openAnnouncementPrefill(query) },
          { title: 'Cancel', role: 'cancel', onPress: () => announcementEntry.dismissPrefillError() },
        ],
      })
    }
  }

  // Academic notes: one composer sheet over the current screen, owned by the academy selection (as announcements).
  const noteDeps: NoteDeps | null = announcementDeps
  const [noteRequest, setNoteRequest] = useState<NoteRequest | null>(null)
  const noteKeyRef = useRef(0)
  useEffect(() => setNoteRequest(null), [noteDeps])
  const openNote = (seed: NoteSeed) => {
    // Never a second presentation over an open composer or the announcements cover.
    if (!noteDeps || noteRequest || announcementPresentation) return
    setNoteRequest({ key: ++noteKeyRef.current, seed })
  }
  /** The composer over a page sheet (marking): a cover presented from that sheet, open while `seed` is set. */
  const noteSheetOver = (seed: NoteSeed | null, close: () => void) => (
    <LocalNoteSheet seed={seed} deps={noteDeps} platform={sessionsPlatform} onClose={close} />
  )

  /**
   * A linked record from Announcements, with the same guards as Concerns. A marking sheet that can't be left is
   * reported over the cover, which stays open; otherwise the cover closes first and unsaved editors are asked about.
   */
  const handleOpenAnnouncementRecord = (record: AnnouncementRecord) => {
    if (record.label === null || !context) return
    const capturedContext = context
    const blocked = recordGuardDialog(shell.assignments, 'record')
    if (blocked) return sessionsPlatform.present(blocked)
    pendingAfterAnnouncementRef.current = () => {
      if (!scope.isActive || !academies.isCurrent(capturedContext) || !context || !selected) return
      const academyName = selected.name
      afterDiscarding(() => {
        if (!scope.isActive || !academies.isCurrent(capturedContext)) return
        openRecordHere(record as NormalizedRecord, capturedContext, academyName)
      }, sessionsPlatform.present, unsavedEdits, record.kind === 'session' && teachingEditorOpen())
    }
    setAnnouncementPresentation(null)
  }

  const handleOpenConcernRecord = (record: NormalizedRecord) => {
    if (record.label === null || !context || !selected) return
    const capturedContext = context
    const academyName = selected.name
    if (!scope.isActive || !academies.isCurrent(capturedContext)) return
    const blocked = recordGuardDialog(shell.assignments, 'record')
    if (blocked) return sessionsPlatform.present(blocked)
    // A session replaces Teaching's stack; anything else is pushed above what's open.
    afterDiscarding(() => {
      if (!scope.isActive || !academies.isCurrent(capturedContext)) return
      openRecordHere(record, capturedContext, academyName)
    }, sessionsPlatform.present, unsavedEdits, record.kind === 'session' && teachingEditorOpen())
  }
  /** Routes a record in the current selection; Settings pushed over a tab closes so the record shows. */
  const openRecordHere = (record: NormalizedRecord, capturedContext: AcademyContext, academyName: string) => {
    shell.closeSettings()
    openRecord(record, {
      context: capturedContext,
      academyName,
      learning,
      students,
      selectTab: shell.selectTab,
      openPage: shell.openPage,
      showSession: shell.showSession,
      openAssignment: shell.openAssignment,
      hasUnsavedChanges: () => shell.assignments.switchNeedsConfirmation,
    })
  }
  /**
   * A student's exam or assignment from their profile, with the same guards as Concerns. It opens on the Students
   * stack (exam marking pushed, the assignment workspace presented) so Back returns to the profile.
   */
  const handleOpenStudentAssessment = (capturedContext: AcademyContext, assessment: StudentAssessmentLink, recordId: string, onStudentsStack = true) => {
    if (!scope.isActive || !academies.isCurrent(capturedContext) || !context || !selected) return
    const blocked = recordGuardDialog(shell.assignments, 'assessment')
    if (blocked) return sessionsPlatform.present(blocked)
    if (onStudentsStack && learningModels && assessment.kind === 'exam') return students.openExamStudent(assessment.id, recordId, assessment.title)
    if (onStudentsStack && chrome.modalRoutes && assessment.kind === 'assignment') return students.openAssignment({ id: assessment.id, title: assessment.title, focusRecordId: recordId })
    openRecord(studentAssessmentRecord(assessment, recordId), {
      context: capturedContext,
      academyName: selected.name,
      learning,
      students,
      selectTab: shell.selectTab,
      openPage: shell.openPage,
      showSession: shell.showSession,
      openAssignment: shell.openAssignment,
      hasUnsavedChanges: () => shell.assignments.switchNeedsConfirmation,
    })
  }
  /**
   * A student profile's notes, assessments and read-ahead, the same wherever it opens. On the Students stack an
   * assessment is pushed above the profile; from a Teaching group roster it opens on Learning, and the sheet it came
   * from reopens when the profile is back in view.
   */
  const studentProfileExtras = (capturedContext: AcademyContext, focused: boolean, onStudentsStack: boolean): StudentProfileExtras => ({
    focused,
    onOpenAssessment: (assessment, recordId) => handleOpenStudentAssessment(capturedContext, assessment, recordId, onStudentsStack),
    opensInStack: (assessment) => onStudentsStack && !recordGuardDialog(shell.assignments, 'assessment')
      && (assessment.kind === 'exam' ? !!learningModels : chrome.modalRoutes),
    onWarmAssessments: (assessments, recordId) => {
      learningModels?.examSheets.warm(assessments.filter((a) => a.kind === 'exam').map((a) => a.id), recordId)
      workspacePrefetch(shell.assignments).warm(assessments.filter((a) => a.kind === 'assignment').map((a) => ({ id: a.id, title: a.title })), capturedContext)
    },
    notes: noteDeps ? { deps: noteDeps, platform: sessionsPlatform, onAdd: (student, records) => openNote({ kind: 'student', student, ...(records?.length ? { records } : {}) }), onOpenRecord: handleOpenConcernRecord } : undefined,
  })
  // Assignment workspaces read ahead under one account and academy selection stop when either changes.
  useEffect(() => () => workspacePrefetch(shell.assignments).dispose(), [context?.academyId, context?.epoch, profile.userId])
  // The Students stack and its recents belong to one academy selection; an academy-level page (Coupons) stays open.
  const studentsRef = useRef<StudentsNavigator | null>(null)
  const students = useMemo(() => StudentsNavigator.continuing(context ? studentsRef.current : null), [context?.academyId, context?.epoch])
  studentsRef.current = students
  useSyncExternalStore(students.subscribe, () => students.version)
  // Concerns belong to one academy selection and the signed-in staff member.
  const concernDeps = useMemo<ConcernDeps | null>(() => (context && profile.userId ? {
    api: client, scope, context, isCurrent: academies.isCurrent, onUnauthenticated: () => auth.signOutFrom(scope),
    onForbidden: () => void academies.load(), newId: services.newId, userId: profile.userId, media: concernMedia(client), live,
  } : null), [context?.academyId, context?.epoch, profile.userId])
  // Read-ahead conversations end with the selection they were read under.
  useEffect(() => () => { if (concernDeps) threadPrefetch(concernDeps).dispose() }, [concernDeps])
  // Session-local student intent predictor and prefetcher, scoped to the signed-in account and academy selection.
  const studentPrefetch = useMemo(
    () => (context ? new StudentIntentPrefetch({ context, userId: profile.userId, deps: shell.teachingDeps }) : null),
    [context?.academyId, context?.epoch, profile.userId, shell.teachingDeps],
  )
  useEffect(() => () => studentPrefetch?.dispose(), [studentPrefetch])
  useEffect(() => (studentPrefetch ? studentEvents.subscribe(() => studentPrefetch.invalidateCache()) : undefined), [studentPrefetch])
  // Downloaded attachments are private to one academy selection and session.
  useEffect(() => clearDownloads, [context?.academyId, context?.epoch, profile.userId])
  const concerns = useMemo(() => new ConcernsNavigator(), [context?.academyId, context?.epoch])
  // Learning (lessons and assessments) belongs to one academy selection too; switching academies keeps the current view.
  const learningSegmentRef = useRef<LearningSegment>('lessons')
  const learning = useMemo(
    () => new LearningNavigator(context ? learningSegmentRef.current : 'lessons'),
    [context?.academyId, context?.epoch],
  )
  useSyncExternalStore(learning.subscribe, () => learning.version)
  learningSegmentRef.current = learning.segment
  const learningModels = useMemo(() => (context ? new LearningModels(context, shell.teachingDeps, lessonMedia()) : null), [context?.academyId, context?.epoch])
  // Lesson models live while a route shows them; an academy switch or sign-out stops them all (outside render).
  useEffect(() => () => learningModels?.dispose(), [learningModels])
  useEffect(() => learningModels?.lessons.keep(learning.lessonIds), [learningModels, learning, learning.version])
  // An assignment opened from Home shows in the Assessments view.
  useEffect(() => {
    if (shell.assignment) learning.show('assessments')
  }, [learning, shell.assignment])
  useSyncExternalStore(concerns.subscribe, () => concerns.version)
  const concernModels = useMemo(() => (concernDeps ? { inbox: new InboxModel(concernDeps), search: new SearchModel(concernDeps) } : null), [concernDeps])
  const confirm = assessmentPlatform.confirm ?? systemConfirm
  // Tabs mount (and load their screens' code) when first opened; their shell-owned data is still read once Home is idle.
  useEffect(() => {
    if (!learningModels && !concernModels) return
    const handle = requestIdleCallback(() => warmUnread([learningModels?.catalog, concernModels?.inbox]))
    return () => cancelIdleCallback(handle)
  }, [learningModels, concernModels])

  // The eight destinations are views of the five content stacks; the device's order pins the first three to the bar.
  const [navPrefs, setNavPrefs] = useState<NavPrefs>(() => parseNavPrefs(services.navigation?.read()))
  const destination = destinationOf(shell.tab, shell.teachingView, learning.segment)
  const goTo = (key: Destination) => {
    const to = targetOf(key, { view: shell.teachingView, segment: learning.segment })
    // Another Teaching destination, or the same one again, shows that view's root rather than a pushed page.
    const popTeaching = to.tab === 'teaching' && shell.tab === 'teaching' && shell.sessionsPath.length > 0
    const popStudents = to.tab === 'students' && shell.tab === 'students' && students.path.length > 0
    const dropsEditor = (popTeaching && teachingEditorOpen()) || (popStudents && students.path.some((route) => route.kind === 'form'))
    afterDiscarding(() => {
      // A destination always shows its page: Settings pushed over the current tab closes.
      shell.closeSettings()
      if (popTeaching) shell.popSessions(0)
      if (popStudents) students.pop(0)
      if (to.view) shell.setTeachingView(to.view)
      if (to.segment) learning.show(to.segment)
      shell.selectTab(to.tab)
    }, sessionsPlatform.present, unsavedEdits, dropsEditor)
  }
  /** Teaching's stack holds an editor (schedule, group, student form) that a reset would drop. */
  const teachingEditorOpen = () => shell.sessionsPath.some((route) => isEditorPage(route.page))
  /** Home's shortcuts that reset Teaching's stack (agenda, live sessions, a session) ask before dropping an editor. */
  const keepTeachingEdits = <A extends unknown[]>(run: (...args: A) => void) => (...args: A) =>
    afterDiscarding(() => run(...args), sessionsPlatform.present, unsavedEdits, teachingEditorOpen())
  /**
   * An academy switch resets every academy-scoped stack, so an editor with unsaved changes anywhere asks first; the
   * unsaved-marks guard follows as before.
   */
  const chooseAcademy = (id: string) => {
    if (id === context?.academyId) return
    afterDiscarding(() => {
      const guard = shell.chooseAcademy(id)
      if (guard) presentGuard(guard)
    }, sessionsPlatform.present)
  }
  // Universal staff search across all staff-relevant entities in the selected academy.
  const universalSearchDeps = useMemo<UniversalSearchDeps | null>(() => {
    if (!context) return null
    const captured = context
    const recordSource = createCombinedConcernRecordSource(
      {
        api: client,
        context: captured,
        scope,
        isCurrent: academies.isCurrent,
        onUnauthenticated: () => void auth.signOutFrom(scope),
        onForbidden: () => void academies.revalidate(),
      },
      captured,
    )
    return {
      recordSource,
      searchConcerns: async (q, signal) => {
        if (!scope.isActive || !academies.isCurrent(captured)) return null
        try {
          const hits = await client.get(
            `api/v1/academies/${encodeURIComponent(captured.academyId)}/concerns/search?q=${encodeURIComponent(q)}`,
            { signal, decode: decodeSearch },
          )
          if (!scope.isActive || !academies.isCurrent(captured) || signal.aborted) return null
          return { ok: true, hits }
        } catch (error) {
          if (signal.aborted || !scope.isActive || !academies.isCurrent(captured)) return null
          return { ok: false, message: error instanceof Error ? error.message : "Couldn't search concerns." }
        }
      },
    }
  }, [context?.academyId, context?.epoch])

  const handleOpenSearchEntry = (entry: SearchEntry) => {
    if (!context || !selected) return
    if (entry.kind === 'record') {
      handleOpenConcernRecord(entry.record)
      return
    }
    const blocked = recordGuardDialog(shell.assignments, 'record')
    if (blocked) return sessionsPlatform.present(blocked)
    shell.closeSettings()
    const existing = concernModels?.inbox.rows.find((row) => row.id === entry.hit.concernId)
    concerns.open({
      id: entry.hit.concernId,
      name: entry.hit.title,
      direct: existing?.direct ?? false,
      pinned: existing?.pinned ?? false,
      lastReadSeq: existing?.lastReadSeq ?? -1,
    })
    shell.selectTab('concerns')
  }
  // A tapped concern push: opened on the Concerns tab under its academy, switching the selection first when needed
  // (through the unsaved-marks guard). A cold-start tap waits for the academies to load.
  const pendingPush = useRef<PushTarget | null>(null)
  const openPushTarget = () => {
    const target = pendingPush.current
    if (!target || !academies.academies.length) return
    if (!academies.academies.some((academy) => academy.id === target.academyId)) {
      pendingPush.current = null
      return
    }
    if (context?.academyId !== target.academyId) {
      if (academies.pendingAcademy?.id === target.academyId) return
      // The switch drops academy-scoped editors: with unsaved changes the tap waits for Discard (Keep editing drops it).
      if (unsavedEdits.any) {
        pendingPush.current = null
        sessionsPlatform.present(discardDialog(() => {
          pendingPush.current = target
          openPushRef.current()
        }))
        return
      }
      const guard = shell.chooseAcademy(target.academyId)
      if (guard) {
        pendingPush.current = null
        presentGuard(guard)
      }
      return
    }
    pendingPush.current = null
    const blocked = recordGuardDialog(shell.assignments, 'record')
    if (blocked) return sessionsPlatform.present(blocked)
    const existing = concernModels?.inbox.rows.find((row) => row.id === target.concernId)
    concerns.open({
      id: target.concernId,
      name: existing?.title ?? target.title ?? 'Concern',
      direct: existing?.direct ?? false,
      pinned: existing?.pinned ?? false,
      lastReadSeq: existing?.lastReadSeq ?? -1,
    })
    shell.closeSettings()
    shell.selectTab('concerns')
  }
  const openPushRef = useRef(openPushTarget)
  openPushRef.current = openPushTarget
  useEffect(() => nativePush.onTap((data) => {
    const target = pushTarget(data)
    if (!target) return
    pendingPush.current = target
    openPushRef.current()
  }), [])
  useEffect(() => openPushRef.current(), [context?.academyId, context?.epoch, academies.academies.length])

  const reorder = (next: NavPrefs) => {
    setNavPrefs(next)
    services.navigation?.save(JSON.stringify(next))
  }
  const teachingTitle = titleOf(destinationOf('teaching', shell.teachingView, learning.segment))
  const learningTitle = titleOf(destinationOf('assessments', shell.teachingView, learning.segment))

  const presentGuard = (guard: SwitchGuard) => confirm(switchDialog(guard))

  /** A destination's root body: its content only while an academy is selected, never a stale one. */
  const body = (content: ReactNode) => {
    const { state } = academies
    if (state.kind === 'loading' && !academies.academies.length) return <LaunchScreen />
    if (state.kind === 'failed') return <Unavailable title="Couldn't load academies" message={state.message} action="Retry" onAction={() => void academies.load()} />
    if (selected) return content
    if (academies.academies.length) {
      return (
        <AcademyChooser
          academies={academies.academies}
          lost={academies.lostAcademy}
          icon={(a) => academyIcon(a.icon)}
          onChoose={chooseAcademy}
          account={<><Avatar uri={profile.avatarUrl} name={profile.name} size={40} /><DSText variant="body" style={{ flex: 1 }}>{profile.name ?? 'Your account'}</DSText></>}
          onOpenSettings={() => {
            shell.selectTab('home')
            shell.openSettings()
          }}
        />
      )
    }
    return <Unavailable title="No staff access" message="Your account doesn't have active staff access to an academy." />
  }

  const page = (title: string, content: ReactNode, trailing?: (diameter: number) => ReactNode, { bell = true }: { bell?: boolean } = {}) => (
    // WhatsApp-style: a fixed bar (picture, page action, notifications) over a large title that scrolls with the page.
    <PageFrame
      title={title}
      header={selected && <chrome.PageHeader title={title} topInset={BAR_HEIGHT + 14} />}
      leading={(
        <Pressable accessibilityRole="button" accessibilityLabel="Settings" hitSlop={6} onPress={() => shell.openSettingsOn(shell.tab)}
          style={({ pressed }) => pressed && { opacity: 0.62 }}>
          <Avatar uri={profile.avatarUrl} name={profile.name} size={BAR_BUTTON} />
        </Pressable>
      )}
      trailing={selected && (
        <>
          {bell && <NotificationsBell model={notifications} academyId={selected.id} announcementUnread={announcementEntry?.unread ?? null}
            onOpenChat={(chat) => shell.openChat(chat, shell.tab)}
            onOpenAnnouncementInbox={() => openAnnouncements('received')} diameter={BAR_BUTTON} platform={sessionsPlatform} />}
          {trailing?.(BAR_BUTTON)}
        </>
      )}
    >
      {body(content)}
    </PageFrame>
  )

  // Agenda (and its Schedules) creates a schedule, Groups a group (for managers); Sessions starts one from the picker.
  const teachingButton = (diameter: number) => destination === 'agenda'
    ? <sessionsPlatform.GlassButton icon="hugeicons-add-01" accessibilityLabel="New schedule" diameter={diameter} onPress={() => shell.openPage({ kind: 'editor', scheduleId: null })} />
    : destination === 'groups' && selected && GROUP_MANAGERS.has(selected.role)
      ? <sessionsPlatform.GlassButton icon="hugeicons-add-01" accessibilityLabel="New group" diameter={diameter} onPress={() => shell.openPage({ kind: 'groupEditor', groupId: null, levelId: null })} />
      : <sessionsPlatform.GlassButton icon="hugeicons-play" accessibilityLabel="Start session" diameter={diameter} onPress={() => shell.start.presentPicker()} />

  // Without a selected academy Home keeps the header (Settings, Sign out) over the academy state or the chooser.
  const home = selected ? (
    <HomeView
      academies={academies.academies}
      academy={selected}
      academyIcon={academyIcon(selected.icon)}
      icon={(a) => academyIcon(a.icon)}
      onChoose={chooseAcademy}
      avatarUrl={profile.avatarUrl}
      userName={profile.name}
      onOpenSettings={shell.openSettings}
      userId={profile.userId}
      profileStatus={profile.status}
      onRetryProfile={() => void profile.load()}
      home={shell.home}
      chats={shell.chats}
      otherChats={shell.otherChats}
      mergeChats={homeChats}
      notifications={notifications}
      sessions={shell.sessions}
      assignments={shell.activeAssignments}
      onOpenChat={shell.openChat}
      onWarmChats={concernDeps && context ? (chats) => threadPrefetch(concernDeps).warm(chats
        .filter((chat) => chat.academyId === context.academyId)
        .map((chat) => ({ id: chat.id, lastReadSeq: -1, formal: !chat.direct && !chat.pinned }))) : undefined}
      onOpenSession={keepTeachingEdits(shell.showSession)}
      onOpenAssignment={shell.openAssignment}
      onShowSessions={keepTeachingEdits(shell.showLiveSessions)}
      onShowAgenda={keepTeachingEdits(shell.showAgenda)}
      onShowAssessments={() => {
        learning.show('assessments')
        shell.selectTab('assessments')
      }}
      announcementUnread={announcementEntry?.unread ?? null}
      onShowAnnouncements={() => openAnnouncements((announcementEntry?.unread ?? 0) > 0 ? 'received' : 'sent')}
      onOpenAnnouncementInbox={() => openAnnouncements('received')}
      onOpenStudent={(student) => {
        shell.selectTab('students')
        students.openProfile(student)
      }}
      timetable={shell.timetable}
      onRefresh={() => Promise.all([
        shell.foreground(),
        shell.activeAssignments.load(academies.context),
        notifications.refresh(academies.context),
        announcementEntry?.refresh(),
      ])}
      platform={sessionsPlatform}
    />
  ) : (
    <View style={{ flex: 1 }}>
      {!academies.academies.length && (
        <HomeHeader academies={academies.academies} selectedId={null} icon={(a) => academyIcon(a.icon)} onChoose={() => {}}
          avatarUrl={profile.avatarUrl} onOpenSettings={shell.openSettings} platform={sessionsPlatform} />
      )}
      {body(null)}
    </View>
  )

  const manager = !!selected && ['owner', 'head_admin', 'admin'].includes(selected.role)
  // Coupons moved here from the Students top bar: they open on the Students stack, closing Settings first.
  const openCoupons = () => {
    shell.closeSettings()
    if (shell.homePath.at(-1)?.kind === 'settings') shell.popHome(shell.homePath.length - 1)
    shell.selectTab('students')
    students.openCoupons()
  }
  const settingsScreen = <SettingsScreen platform={sessionsPlatform} name={profile.name} avatarUrl={profile.avatarUrl} appearance={services.appearance} onSignOut={shell.signOut}
    academies={academies.academies} selectedId={selected?.id ?? null}
    onChooseAcademy={chooseAcademy}
    onOpenCoupons={context ? openCoupons : undefined} account={shell.account} onOpenAccount={shell.openAccountPage} />
  // Account pages pushed after Settings on the same stack. Edit profile is a guarded editor: its own Back decides leaving.
  const accountRoutes = shell.accountPath.map((route, index) => ({
    key: route.key,
    guarded: route.page === 'profile',
    element: route.page === 'profile'
      ? <EditProfileScreen key={route.key} model={shell.account} api={shell.accountApi} platform={sessionsPlatform} onClose={() => shell.popAccount(index)} />
      : route.page === 'phone'
        ? <PhoneScreen key={route.key} model={shell.account} api={shell.accountApi} platform={sessionsPlatform} onChanged={() => void profile.load()} />
        : route.page === 'delete'
          ? <DeleteAccountScreen key={route.key} model={shell.account} api={shell.accountApi} platform={sessionsPlatform} onDeleted={shell.accountDeleted} />
        : <NotificationsScreen key={route.key} model={shell.account} permission={shell.pushPermission} platform={sessionsPlatform}
            onCheckPermission={() => void shell.refreshPush()}
            onRequestPermission={() => void nativePush.request().then(shell.setPushPermission)}
            onOpenSettings={nativePush.openSettings} />,
  }))
  // Settings from a page's top bar is pushed over that tab's own stack, so back lands on the same page.
  const baseRouteCounts: Partial<Record<ShellTab, number>> = {}
  const withSettingsRoutes = <T extends { key: string; element: ReactNode },>(tab: ShellTab, routes: readonly T[]): readonly (T | { key: string; element: ReactNode; overlayHeader?: boolean; guarded?: boolean })[] => {
    baseRouteCounts[tab] = routes.length
    return shell.settingsTab === tab ? [...routes, { key: shell.settingsKey, element: settingsScreen, overlayHeader: true }, ...accountRoutes] : routes
  }
  const withSettingsPop = (tab: ShellTab, pop: (length: number) => void) => (length: number) => {
    const base = baseRouteCounts[tab] ?? 0
    if (shell.settingsTab === tab && length <= base) shell.closeSettings()
    else if (shell.settingsTab === tab) shell.popAccount(length - base - 1)
    if (length < base) pop(length)
  }

  const homeRoutes = shell.homePath.map((route) => {
    if (route.kind === 'settings') {
      return { key: route.key, element: settingsScreen }
    }
    const userId = profile.userId ?? ''
    // Every chat opens the full conversation. Another academy's private chat is read under its own academy, and stays
    // open only while the selection holds and that academy is still listed.
    const chatAcademy = (route.chat as { academyId?: string }).academyId ?? context?.academyId
    const chatHome = academies.academies.find((academy) => academy.id === chatAcademy)
    const own = chatAcademy === context?.academyId
    if (concernDeps && context && chatAcademy && (own || chatHome)) {
      const deps: ConcernDeps = own ? concernDeps : {
        ...concernDeps,
        context: Object.freeze({ academyId: chatAcademy, epoch: context.epoch }),
        isCurrent: (chatContext) => academies.isCurrent(context) && academies.academies.some((academy) => academy.id === chatContext.academyId),
      }
      return { key: route.key, edgeBack: true, overlayHeader: true, element: <ConversationRoute key={route.key} deps={deps} platform={sessionsPlatform}
        academyIcon={academyIcon((own ? selected : chatHome)?.icon ?? '')} academyName={(own ? selected : chatHome)?.name ?? null}
        onOpenRecord={own ? handleOpenConcernRecord : undefined}
        conversation={{ id: route.chat.id, name: chatName(route.chat, userId), direct: route.chat.direct, pinned: route.chat.pinned, lastReadSeq: -1,
          faces: route.chat.participants.filter((p) => p.userId !== userId) }} /> }
    }
    return { key: route.key, element: <Conversation key={route.key} shell={shell} chat={route.chat} userId={userId} title={chatName(route.chat, userId)} platform={sessionsPlatform} /> }
  })
  if (shell.homePath.at(-1)?.kind === 'settings') homeRoutes.push(...accountRoutes)

  const closeAssignment = () => shell.openAssignment(null)
  // Exams use the assignment workspace and marking sheet: same platform, haptics and notes.
  const examAssessments = { platform: assessmentPlatform, feedback: services.feedback, noteSheet: noteDeps ? noteSheetOver : undefined }

  const comingSoon = (title: string) => (
    <chrome.Stack root={page(title, <Unavailable title="Coming soon" />)} routes={NO_ROUTES} onPop={noop} />
  )

  // A conversation, a lesson or the assignment workspace is full screen, so the shell's navigation steps aside.
  // Memoized: a new value would re-render every academy-look consumer, hidden tabs included, on each shell change.
  const academyLook = useMemo(
    () => ({ artwork: selected?.bannerArtwork, artwork_color: selected?.bannerColor }),
    [selected?.bannerArtwork, selected?.bannerColor],
  )

  const routeBarHidden = shell.tab === 'concerns' ? concerns.path.length > 0 : shell.tab === 'assessments' ? learning.path.length > 0 || (Platform.OS === 'android' && !!shell.assignment)
    : shell.tab === 'students' ? Platform.OS === 'android' && students.path.some(isFullScreenStudentRoute)
    : shell.tab === 'home' && shell.homePath.some((route) => route.kind !== 'settings')

  // The first academy load continues the launch screen: no tabs, bars or account picture until there is a page to show.
  if (academies.state.kind === 'loading' && !academies.academies.length) return <LaunchScreen />

  return (
    // The selected academy's banner look, for the Staff room's academy mark wherever it shows.
    <AcademyLookContext.Provider value={academyLook}>
      <chrome.Tabs
        selected={shell.tab}
        onSelect={shell.selectTab}
        barHidden={routeBarHidden}
        nativeBarHidden
        revision={context ? `${context.academyId}:${context.epoch}` : undefined}
        shellNav={selected && universalSearchDeps ? {
          prefs: navPrefs,
          current: destination,
          hidden: routeBarHidden,
          academies: academies.academies,
          academy: selected,
          academyIcon,
          onSelect: goTo,
          searchDeps: universalSearchDeps,
          onOpenSearchEntry: handleOpenSearchEntry,
          onChooseAcademy: chooseAcademy,
          onReorder: reorder,
          platform: sessionsPlatform,
        } : undefined}
        tabs={[
          {
            key: 'home',
            title: 'Home',
            icon: 'hugeicons-home-07',
            content: <chrome.Stack root={home} routes={homeRoutes} onPop={shell.popHome} />,
          },
          {
            key: 'teaching',
            title: 'Teaching',
            icon: 'hugeicons-calendar-clock',
            content: (
              <chrome.Stack
                root={page(teachingTitle, selected && context && (
                  <TeachingScreen
                    key={`${context.academyId}:${context.epoch}`}
                    academyName={selected.name}
                    role={selected.role}
                    context={context}
                    agendaRequest={shell.agendaRequests}
                    agendaDay={shell.agendaDay}
                    view={shell.teachingView}
                    onView={shell.setTeachingView}
                    timetable={shell.timetable}
                    sessions={shell.sessions}
                    start={shell.start}
                    onOpenSession={shell.openSession}
                    onRefresh={() => Promise.all([shell.sessions.load(context), shell.timetable.load(context), shell.directory.load(context)])}
                    deps={shell.teachingDeps}
                    directory={shell.directory}
                    onOpenGroup={(groupId, name) => shell.openPage({ kind: 'group', groupId, name })}
                    onOpenSchedule={(scheduleId, title) => shell.openPage({ kind: 'schedule', scheduleId, title })}
                    onOpenPast={(past) => shell.openSession(pastAsSession(past))}
                    onAnnounce={announcementEntry?.canPublish ? (target) => void openAnnouncementPrefill(target) : undefined}
                    platform={sessionsPlatform}
                  />
                ), teachingButton)}
                routes={withSettingsRoutes('teaching', shell.sessionsPath.map((route, index) => ({
                  key: route.key,
                  guarded: isEditorPage(route.page),
                  // Session, group and student pages scroll under a transparent bar; the soft edge sits under the bar.
                  overlayHeader: !!route.session || route.page?.kind === 'group' || route.page?.kind === 'student',
                  element: route.session
                    ? <SessionScreen key={route.key} session={route.session} makeModel={shell.makeSessionModel} platform={sessionsPlatform}
                        onAnnounce={announcementEntry?.canPublish ? () => void openAnnouncementPrefill({ sessionId: route.session.id }) : undefined}
                        onAddNote={noteDeps ? () => openNote({ kind: 'session', session: noteSession(route.session) }) : undefined}
                        notes={noteDeps ? <NoteHistorySection deps={noteDeps} source={{ kind: 'session', id: route.session.id }} platform={sessionsPlatform} onOpenRecord={handleOpenConcernRecord} /> : undefined}
                        lessons={context ? <SessionLessons context={context} deps={shell.teachingDeps} sessionId={route.session.id} /> : undefined} />
                    : selected && context ? (
                      <TeachingPageScreen key={route.key} page={route.page} context={context} academy={selected} deps={shell.teachingDeps}
                        directory={shell.directory} timetable={shell.timetable} sessions={shell.sessions} start={shell.start}
                        openPage={shell.openPage} onViewedStudent={(student) => students.viewed(student)} intentPrefetch={studentPrefetch ?? undefined}
                        studentProfile={studentProfileExtras(context, shell.tab === 'teaching' && index === shell.sessionsPath.length - 1 && !shell.settingsTab, false)}
                        close={(below = 0) => shell.popSessions(Math.max(0, index - below))} platform={sessionsPlatform} />
                    ) : null,
                })))}
                onPop={withSettingsPop('teaching', shell.popSessions)}
              />
            ),
          },
          {
            key: 'assessments',
            title: 'Learning',
            icon: 'hugeicons-book-open-01',
            content: (
              <chrome.Stack
                root={page(learningTitle, context && learningModels ? (
                  <LearningScreen key={`${context.academyId}:${context.epoch}`} context={context} deps={shell.teachingDeps} catalog={learningModels.catalog} navigator={learning} platform={sessionsPlatform}
                    assessments={<AssignmentsScreen model={shell.assignments} platform={assessmentPlatform} open={chrome.modalRoutes ? null : shell.assignment} onOpen={shell.openAssignment}
                      noteSheet={noteDeps ? noteSheetOver : undefined}
                      list={{ context, deps: shell.teachingDeps, manager, platform: sessionsPlatform, initialType: learning.segment === 'exams' ? 'exam' : 'all',
                        onOpenExam: (exam) => learning.push({ kind: 'exam', examId: exam.id, title: exam.title }) }} />} />
                ) : null, selected && learning.segment === 'lessons'
                  // New lesson. Assignments and exams are authored on the web.
                  ? (diameter) => <sessionsPlatform.GlassButton icon="hugeicons-add-01" diameter={diameter}
                    accessibilityLabel="New lesson" onPress={() => learning.push({ kind: 'create' })} />
                  : undefined)}
                routes={withSettingsRoutes('assessments', [
                  ...(context && learningModels ? learning.path.map((route, index) => ({
                    key: route.key,
                    ...learningRouteOptions(route),
                    element: <LearningRouteScreen key={route.key} route={route} index={index} context={context} deps={shell.teachingDeps} navigator={learning} models={learningModels}
                      platform={sessionsPlatform} assessments={examAssessments} onAddNote={noteDeps ? openNote : undefined} />,
                  })) : []),
                  ...(chrome.modalRoutes && shell.assignment && context ? [{
                    key: `assignment:${shell.assignment.id}`,
                    // The assessment workspace is a destination in the Learning stack. Marking,
                    // answer-key, and announce surfaces remain sheets over this page.
                    modal: false,
                    element: <WorkspaceScreen key={shell.assignment.id} summary={shell.assignment} context={context} parent={shell.assignments} platform={assessmentPlatform} onClose={closeAssignment}
                      noteSheet={noteDeps ? noteSheetOver : undefined} />,
                  }] : []),
                ])}
                onPop={withSettingsPop('assessments', (length) => {
                  if (length < learning.path.length) {
                    learning.pop(length)
                    // Back on the list: reread it only if a lesson changed meanwhile.
                    if (length === 0) void learningModels?.catalog.refreshIfStale()
                  } else closeAssignment()
                })}
              />
            ),
          },
          {
            key: 'students',
            title: 'Students',
            icon: 'hugeicons-users',
            content: (
              <chrome.Stack
                root={page('Students', selected && context && (
                  <StudentsScreen key={`${context.academyId}:${context.epoch}`} context={context} deps={shell.teachingDeps} navigator={students} platform={sessionsPlatform} searchRequest={shell.searchRequests}
                    manager={manager} onAddNote={noteDeps ? (student) => openNote({ kind: 'student', student }) : undefined} />
                ), (diameter) => <StudentsActions diameter={diameter} navigator={students} manager={manager} platform={sessionsPlatform} />, { bell: false })}
                routes={withSettingsRoutes('students', selected && context ? students.path.map((route, index) => ({
                  key: route.key,
                  guarded: route.kind === 'form',
                  modal: isFullScreenStudentRoute(route),
                  overlayHeader: route.kind === 'profile',
                  element: isCouponRoute(route)
                    ? <CouponRouteScreen key={`${route.key}:${context.academyId}:${context.epoch}`} route={route} context={context} deps={shell.teachingDeps} academyName={selected.name} timeZone={shell.timetable.timeZone}
                        navigator={students} platform={sessionsPlatform} />
                    : route.kind === 'examStudent'
                    ? (learningModels ? <ExamWorkspaceRoute key={route.key} models={learningModels} deps={shell.teachingDeps} examId={route.examId} title={route.title} focusRecordId={route.recordId}
                        assessments={examAssessments} onClose={() => students.pop(index)} /> : null)
                    : route.kind === 'assignment'
                    ? <WorkspaceScreen key={route.key} summary={route.assignment} context={context} parent={shell.assignments} platform={assessmentPlatform} onClose={() => students.pop(index)}
                        noteSheet={noteDeps ? noteSheetOver : undefined} />
                    : route.kind === 'profile'
                    ? <StudentProfile key={route.key} {...studentProfileExtras(context, index === students.path.length - 1, true)} context={context} deps={shell.teachingDeps} student={route.student}
                        timeZone={shell.timetable.timeZone} onEdit={(recordId) => students.openForm(recordId)} intentPrefetch={studentPrefetch ?? undefined} platform={sessionsPlatform} />
                    : <StudentForm key={route.key} context={context} deps={shell.teachingDeps} recordId={route.recordId} platform={sessionsPlatform}
                        onDone={(created) => (created ? students.replaceTop({ kind: 'profile', student: created }) : students.pop(index))} />,
                })) : NO_ROUTES)}
                onPop={withSettingsPop('students', students.pop)}
              />
            ),
          },
          {
            key: 'concerns',
            title: 'Concerns',
            icon: 'hugeicons-bubble-chat',
            content: (
              <chrome.Stack
                root={page('Concerns', selected && concernModels && profile.userId && (
                  <ConcernsScreen key={`${context?.academyId}:${context?.epoch}`} inbox={concernModels.inbox} search={concernModels.search} userId={profile.userId}
                    academyIcon={academyIcon(selected.icon)} platform={sessionsPlatform}
                    onOpen={(row) => concerns.open({ id: row.id, name: row.name, direct: row.direct, pinned: row.pinned, lastReadSeq: row.lastReadSeq })}
                    onWarm={concernDeps ? (seeds) => threadPrefetch(concernDeps).warm(seeds) : undefined} />
                ), selected && concernDeps
                  ? (diameter) => <ComposeButton diameter={diameter} canCreate={['owner', 'head_admin', 'admin'].includes(selected.role)} navigator={concerns} platform={sessionsPlatform} />
                  : undefined)}
                routes={withSettingsRoutes('concerns', concernDeps && concernModels && selected ? concerns.path.map((route, index) => ({
                  key: route.key,
                  ...concernRouteOptions(route),
                  element: <ConcernRouteScreen key={route.key} route={route} index={index} navigator={concerns} deps={concernDeps} inbox={concernModels.inbox}
                    academyIcon={academyIcon(selected.icon)} academyName={selected.name} platform={sessionsPlatform} onOpenRecord={handleOpenConcernRecord} />,
                })) : NO_ROUTES)}
                onPop={withSettingsPop('concerns', (length) => { concerns.pop(length); void concernModels?.inbox.load() })}
              />
            ),
          },
        ]}
      />
      {selected && context && (
        <StartSessionSheet
          key={`${context.academyId}:${context.epoch}`}
          academy={{ name: selected.name, icon: academyIcon(selected.icon) }}
          context={context}
          schedules={shell.schedules}
          start={shell.start}
          platform={sessionsPlatform}
        />
      )}
      {selected && context && announcementDeps && (
        <sessionsPlatform.Sheet
          visible={announcementPresentation !== null}
          onDismiss={() => {
            setAnnouncementPresentation(null)
            const pending = pendingAfterAnnouncementRef.current
            pendingAfterAnnouncementRef.current = null
            pending?.()
          }}
          fullScreen
          dismissDisabled
        >
          {announcementPresentation && (
            <AnnouncementsScreen
              key={announcementPresentation.key}
              deps={announcementDeps}
              platform={sessionsPlatform}
              initialBox={announcementPresentation.initialBox}
              prefill={announcementPresentation.prefill}
              onClose={() => setAnnouncementPresentation(null)}
              onRefreshUnread={() => void announcementEntry?.refreshUnread()}
              onOpenRecord={handleOpenAnnouncementRecord}
            />
          )}
        </sessionsPlatform.Sheet>
      )}
      {selected && context && noteDeps && (
        <NoteComposerSheet request={noteRequest} deps={noteDeps} platform={sessionsPlatform} onClose={() => setNoteRequest(null)} />
      )}
    </AcademyLookContext.Provider>
  )
}

/** A session route's title, start time and location for a whole-class note (time and location when the route has them). */
function noteSession(session: Pick<LiveSession, 'id' | 'schedule_title'> & Partial<Pick<LiveSession, 'started_at' | 'location'>>) {
  return { id: session.id, title: session.schedule_title, startedAt: session.started_at ?? null, location: session.location ?? null }
}

/** A composer cover rendered inside another presentation; each opening gets a fresh composer. */
function LocalNoteSheet({ seed, deps, platform, onClose }: { seed: NoteSeed | null; deps: NoteDeps | null; platform: SessionsPlatform; onClose: () => void }) {
  const counter = useRef(0)
  const request = useMemo(() => (seed ? { key: ++counter.current, seed } : null), [seed])
  return <NoteComposerSheet request={request} deps={deps} platform={platform} onClose={onClose} />
}

/** Who can create groups: the server's academy managers (`isAcademyManager`). */
const GROUP_MANAGERS = new Set(['owner', 'head_admin', 'admin'])

const noSubscribe = () => () => {}

/** A conversation route: its model lives as long as the route and belongs to the academy it was opened in. */
function Conversation({ shell, chat, userId, title, platform }: { shell: Shell; chat: Chat; userId: string; title: string; platform: SessionsPlatform }) {
  const [model] = useState(() => shell.makeConversation(chat))
  if (!model) return null
  return <ConversationScreen model={model} title={title} direct={chat.direct} userId={userId} platform={platform} />
}

const NO_ROUTES: readonly never[] = []
const noop = () => {}
