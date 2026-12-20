import { useEffect, useMemo, useRef, useState, useSyncExternalStore, type ReactNode } from 'react'
import { AppState, Platform, View } from 'react-native'
import { ApiClient } from '../core/api.ts'
import type { AcademyContext, AccountScope } from '../core/ownership.ts'
import { AccessRoot } from '../features/access/AccessRoot.tsx'
import type { AuthController } from '../features/access/auth.ts'
// Extensionless so Metro picks `platform.ios.ts` on iOS.
import { createPlatformAccess } from '../features/access/platform'
import type { PlatformAccess } from '../features/access/platformTypes.ts'
import { AssignmentsScreen } from '../features/assignments/AssignmentsScreen.tsx'
import { systemConfirm, type AssessmentPlatform } from '../features/assignments/platform.ts'
import { WorkspaceScreen } from '../features/assignments/WorkspaceScreen.tsx'
import { AnnouncementsScreen } from '../features/announcements/AnnouncementsScreen.tsx'
import type { AnnouncementDeps, AnnouncementRecord, Box, Target } from '../features/announcements/contract.ts'
import { AnnouncementEntryModel, type PrefillQuery } from '../features/home/announcementEntry.ts'
import { ConversationScreen } from '../features/home/ConversationScreen.tsx'
import { HomeHeader } from '../features/home/HomeScreen.tsx'
import { HomeView } from '../features/home/HomeView.tsx'
import { NotificationsModel } from '../features/home/notifications.tsx'
import { chatName, homeChats } from '../features/home/present.ts'
import { SettingsScreen } from '../features/home/SettingsScreen.tsx'
import { Loading, Unavailable } from '../features/sessions/screens/parts.tsx'
import type { SessionsPlatform } from '../features/sessions/screens/platform.ts'
import { SessionScreen } from '../features/sessions/screens/SessionScreen.tsx'
import { isEditorPage, pastAsSession, TeachingPageScreen } from '../features/teaching/TeachingPage.tsx'
import { SessionLessons } from '../features/teaching/SessionLessons.tsx'
import { TeachingScreen } from '../features/teaching/TeachingScreen.tsx'
import { StudentForm } from '../features/students/StudentForm.tsx'
import { StudentProfile } from '../features/students/StudentProfile.tsx'
import { studentAssessmentRecord, type StudentAssessmentLink } from '../features/students/present.ts'
import { isCouponRoute, StudentsNavigator } from '../features/students/navigation.ts'
import { StudentsScreen } from '../features/students/StudentsScreen.tsx'
import { StudentsActions } from '../features/students/StudentsActions.tsx'
import { CouponRouteScreen } from '../features/coupons/routes.tsx'
import { ConcernsScreen } from '../features/concerns/ConcernsScreen.tsx'
import { InboxModel, SearchModel, type ConcernDeps } from '../features/concerns/models.ts'
import { ConcernsNavigator } from '../features/concerns/navigation.ts'
import { ComposeButton, concernRoutes, ConversationRoute } from '../features/concerns/routes.tsx'
import { clearDownloads, concernMedia, lessonMedia } from '../platform/services/media.ts'
import { LearningScreen } from '../features/learning/LearningScreen.tsx'
import { LearningNavigator } from '../features/learning/navigation.ts'
import { learningRoutes, LearningModels } from '../features/learning/routes.tsx'
import { AcademyChooser } from '../features/access/AcademyChooser.tsx'
import { Text as DSText } from '../design/components.tsx'
import { Avatar } from '../features/home/Avatar.tsx'
import { StartSessionSheet } from '../features/sessions/screens/StartSessionScreen.tsx'
import type { AppChrome, AppServices, EdraAppProps } from './contract.ts'
import type { Chat } from '../features/home/api.ts'
import { academyIcon, Shell, type SwitchGuard } from './shell.ts'
import { recordGuardDialog, switchDialog } from './guards.ts'
import type { NormalizedRecord } from '../features/records/contract.ts'
import { openRecord } from './recordRouting.ts'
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
  return (
    <AccessRoot
      access={access}
      signedIn={(auth, scope, configured) => (
        <SignedInShell auth={auth} scope={scope} client={client!} selection={configured.selection} services={services} chrome={chrome} sessions={sessions} assessments={assessments} />
      )}
    />
  )
}

type ShellProps = {
  auth: AuthController
  scope: AccountScope
  client: ApiClient
  selection: Extract<PlatformAccess, { configured: true }>['selection']
  services: AppServices
  chrome: AppChrome
  sessions: SessionsPlatform
  assessments: AssessmentPlatform
}

/** Mounted once per account scope (`AccessRoot` keys it), so every model and history starts fresh. */
function SignedInShell({ auth, scope, client, selection, services, chrome, sessions: sessionsPlatform, assessments: assessmentPlatform }: ShellProps) {
  const [shell] = useState(() => new Shell({ auth, scope, client, selection, services }))
  const { academies, profile } = shell
  useSyncExternalStore(shell.subscribe, () => shell.version)
  useSyncExternalStore(academies.subscribe, () => academies.version)
  useSyncExternalStore(profile.subscribe, () => profile.version)

  useEffect(() => void academies.load(), [academies])
  useEffect(() => void profile.load(), [profile])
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

  const handleOpenAnnouncementRecord = (record: AnnouncementRecord) => {
    if (record.label === null || !context) return
    const capturedContext = context
    pendingAfterAnnouncementRef.current = () => {
      if (!scope.isActive || !academies.isCurrent(capturedContext) || !context || !selected) return
      openRecord(record as NormalizedRecord, {
        context,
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
    setAnnouncementPresentation(null)
  }

  const handleOpenConcernRecord = (record: NormalizedRecord) => {
    if (record.label === null || !context || !selected) return
    const capturedContext = context
    if (!scope.isActive || !academies.isCurrent(capturedContext)) return
    const blocked = recordGuardDialog(shell.assignments, 'record')
    if (blocked) return sessionsPlatform.present(blocked)
    openRecord(record, {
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
  /** A student's exam or assignment from their profile, through the shared record route and the same guards as Concerns. */
  const handleOpenStudentAssessment = (capturedContext: AcademyContext, assessment: StudentAssessmentLink, recordId: string) => {
    if (!scope.isActive || !academies.isCurrent(capturedContext) || !context || !selected) return
    const blocked = recordGuardDialog(shell.assignments, 'assessment')
    if (blocked) return sessionsPlatform.present(blocked)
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
  // The Students stack and its recents belong to one academy selection.
  const students = useMemo(() => new StudentsNavigator(), [context?.academyId, context?.epoch])
  useSyncExternalStore(students.subscribe, () => students.version)
  // Concerns belong to one academy selection and the signed-in staff member.
  const concernDeps = useMemo<ConcernDeps | null>(() => (context && profile.userId ? {
    api: client, scope, context, isCurrent: academies.isCurrent, onUnauthenticated: () => auth.signOutFrom(scope),
    onForbidden: () => void academies.load(), newId: services.newId, userId: profile.userId, media: concernMedia(client),
  } : null), [context?.academyId, context?.epoch, profile.userId])
  // Downloaded attachments are private to one academy selection and session.
  useEffect(() => clearDownloads, [context?.academyId, context?.epoch, profile.userId])
  const concerns = useMemo(() => new ConcernsNavigator(), [context?.academyId, context?.epoch])
  // Learning (lessons and assessments) belongs to one academy selection too.
  const learning = useMemo(() => new LearningNavigator(), [context?.academyId, context?.epoch])
  useSyncExternalStore(learning.subscribe, () => learning.version)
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

  const presentGuard = (guard: SwitchGuard) => confirm(switchDialog(guard))

  /** A destination's root body: its content only while an academy is selected, never a stale one. */
  const body = (content: ReactNode) => {
    const { state } = academies
    if (state.kind === 'loading' && !academies.academies.length) return <Loading label="Loading academies…" />
    if (state.kind === 'failed') return <Unavailable title="Couldn't load academies" message={state.message} action="Retry" onAction={() => void academies.load()} />
    if (selected) return content
    if (academies.academies.length) {
      return (
        <AcademyChooser
          academies={academies.academies}
          lost={academies.lostAcademy}
          icon={(a) => academyIcon(a.icon)}
          onChoose={(id) => {
            const guard = shell.chooseAcademy(id)
            if (guard) presentGuard(guard)
          }}
          account={<><Avatar uri={profile.avatarUrl} size={40} /><DSText variant="body" style={{ flex: 1 }}>{profile.name ?? 'Your account'}</DSText></>}
          onOpenSettings={() => {
            shell.selectTab('home')
            shell.openSettings()
          }}
        />
      )
    }
    return <Unavailable title="No staff access" message="Your account doesn't have active staff access to an academy." />
  }

  const page = (title: string, content: ReactNode, trailing?: (diameter: number) => ReactNode) => (
    <View style={{ flex: 1 }}>
      {selected && <chrome.PageHeader title={title} subtitle={selected.name} trailing={trailing} />}
      {body(content)}
    </View>
  )

  const startButton = (diameter: number) => (
    <sessionsPlatform.GlassButton icon="hugeicons-add-01" accessibilityLabel="Start session" diameter={diameter} onPress={() => shell.start.presentPicker()} />
  )

  // Without a selected academy Home keeps the header (Settings, Sign out) over the academy state or the chooser.
  const home = selected ? (
    <HomeView
      academies={academies.academies}
      academy={selected}
      academyIcon={academyIcon(selected.icon)}
      icon={(a) => academyIcon(a.icon)}
      onChoose={(id) => {
        const guard = shell.chooseAcademy(id)
        if (guard) presentGuard(guard)
      }}
      avatarUrl={profile.avatarUrl}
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
      onOpenSession={shell.showSession}
      onOpenAssignment={shell.openAssignment}
      onShowSessions={shell.showLiveSessions}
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

  const homeRoutes = shell.homePath.map((route) => {
    if (route.kind === 'settings') {
      return { key: route.key, element: <SettingsScreen platform={sessionsPlatform} name={profile.name} avatarUrl={profile.avatarUrl} appearance={services.appearance} onSignOut={shell.signOut} /> }
    }
    const userId = profile.userId ?? ''
    // Chats of the selected academy open the full conversation; another academy's private chat keeps the simple view.
    const chatAcademy = (route.chat as { academyId?: string }).academyId ?? context?.academyId
    if (concernDeps && chatAcademy === context?.academyId) {
      return { key: route.key, element: <ConversationRoute key={route.key} deps={concernDeps} platform={sessionsPlatform}
        academyIcon={academyIcon(selected?.icon ?? '')} academyName={selected?.name ?? null}
        onOpenRecord={handleOpenConcernRecord}
        conversation={{ id: route.chat.id, name: chatName(route.chat, userId), direct: route.chat.direct, pinned: route.chat.pinned, lastReadSeq: -1 }} /> }
    }
    return { key: route.key, element: <Conversation key={route.key} shell={shell} chat={route.chat} userId={userId} title={chatName(route.chat, userId)} platform={sessionsPlatform} /> }
  })

  const closeAssignment = () => shell.openAssignment(null)

  const comingSoon = (title: string) => (
    <chrome.Stack root={page(title, <Unavailable title="Coming soon" />)} routes={NO_ROUTES} onPop={noop} />
  )

  return (
    <>
      <chrome.Tabs
        selected={shell.tab}
        onSelect={shell.selectTab}
        barHidden={shell.tab === 'concerns' ? concerns.path.length > 0 : shell.tab === 'assessments' ? learning.path.length > 0 || (Platform.OS === 'android' && !!shell.assignment)
          : shell.tab === 'home' && shell.homePath.some((route) => route.kind !== 'settings')}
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
                root={page('Teaching', selected && context && (
                  <TeachingScreen
                    key={`${context.academyId}:${context.epoch}`}
                    academyName={selected.name}
                    context={context}
                    agendaRequest={shell.agendaRequests}
                    timetable={shell.timetable}
                    sessions={shell.sessions}
                    start={shell.start}
                    onOpenSession={shell.openSession}
                    onRefresh={() => Promise.all([shell.sessions.load(context), shell.timetable.load(context), shell.directory.load(context)])}
                    deps={shell.teachingDeps}
                    directory={shell.directory}
                    onOpenGroup={(groupId, name) => shell.openPage({ kind: 'group', groupId, name })}
                    onOpenSchedule={(scheduleId, title) => shell.openPage({ kind: 'schedule', scheduleId, title })}
                    onCreateSchedule={() => shell.openPage({ kind: 'editor', scheduleId: null })}
                    onCreateGroup={(levelId) => shell.openPage({ kind: 'groupEditor', groupId: null, levelId })}
                    onOpenPast={(past) => shell.openSession(pastAsSession(past))}
                    onAnnounce={announcementEntry?.canPublish ? (target) => void openAnnouncementPrefill(target) : undefined}
                    platform={sessionsPlatform}
                  />
                ), startButton)}
                routes={shell.sessionsPath.map((route, index) => ({
                  key: route.key,
                  guarded: isEditorPage(route.page),
                  element: route.session
                    ? <SessionScreen key={route.key} session={route.session} makeModel={shell.makeSessionModel} platform={sessionsPlatform}
                        onAnnounce={announcementEntry?.canPublish ? () => void openAnnouncementPrefill({ sessionId: route.session.id }) : undefined}
                        onAddNote={noteDeps ? () => openNote({ kind: 'session', session: noteSession(route.session) }) : undefined}
                        notes={noteDeps ? <NoteHistorySection deps={noteDeps} source={{ kind: 'session', id: route.session.id }} platform={sessionsPlatform} onOpenRecord={handleOpenConcernRecord} /> : undefined}
                        lessons={context ? <SessionLessons context={context} deps={shell.teachingDeps} sessionId={route.session.id} /> : undefined} />
                    : selected && context ? (
                      <TeachingPageScreen key={route.key} page={route.page} context={context} academy={selected} deps={shell.teachingDeps}
                        directory={shell.directory} timetable={shell.timetable} sessions={shell.sessions} start={shell.start}
                        openPage={shell.openPage} onViewedStudent={(student) => students.viewed(student)} close={(below = 0) => shell.popSessions(Math.max(0, index - below))} platform={sessionsPlatform} />
                    ) : null,
                }))}
                onPop={shell.popSessions}
              />
            ),
          },
          {
            key: 'assessments',
            title: 'Learning',
            icon: 'hugeicons-book-open-01',
            content: (
              <chrome.Stack
                root={page('Learning', context && learningModels ? (
                  <LearningScreen key={`${context.academyId}:${context.epoch}`} context={context} deps={shell.teachingDeps} catalog={learningModels.catalog} navigator={learning} platform={sessionsPlatform}
                    assessments={<AssignmentsScreen model={shell.assignments} platform={assessmentPlatform} open={chrome.modalRoutes ? null : shell.assignment} onOpen={shell.openAssignment}
                      noteSheet={noteDeps ? noteSheetOver : undefined} />} />
                ) : null, selected && learning.segment === 'lessons'
                  // New lesson. Assignments and exams are authored on the web.
                  ? (diameter) => <sessionsPlatform.GlassButton icon="hugeicons-add-01" diameter={diameter}
                    accessibilityLabel="New lesson" onPress={() => learning.push({ kind: 'create' })} />
                  : undefined)}
                routes={[
                  ...(context && learningModels ? learningRoutes({ context, deps: shell.teachingDeps, navigator: learning, models: learningModels, platform: sessionsPlatform, onAddNote: noteDeps ? openNote : undefined }) : []),
                  ...(chrome.modalRoutes && shell.assignment && context ? [{
                    key: `assignment:${shell.assignment.id}`,
                    modal: true,
                    element: <WorkspaceScreen key={shell.assignment.id} summary={shell.assignment} context={context} parent={shell.assignments} platform={assessmentPlatform} onClose={closeAssignment}
                      noteSheet={noteDeps ? noteSheetOver : undefined} />,
                  }] : []),
                ]}
                onPop={(length) => {
                  if (length < learning.path.length) {
                    learning.pop(length)
                    // Back on the list: reread it only if a lesson changed meanwhile.
                    if (length === 0) void learningModels?.catalog.refreshIfStale()
                  } else closeAssignment()
                }}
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
                  <StudentsScreen key={`${context.academyId}:${context.epoch}`} context={context} deps={shell.teachingDeps} navigator={students} platform={sessionsPlatform}
                    onAddNote={noteDeps ? (student) => openNote({ kind: 'student', student }) : undefined} />
                ), (diameter) => <StudentsActions diameter={diameter} navigator={students} platform={sessionsPlatform} />)}
                routes={selected && context ? students.path.map((route, index) => ({
                  key: route.key,
                  guarded: route.kind === 'form',
                  element: isCouponRoute(route)
                    ? <CouponRouteScreen key={route.key} route={route} context={context} deps={shell.teachingDeps} academyName={selected.name} timeZone={shell.timetable.timeZone}
                        navigator={students} platform={sessionsPlatform} />
                    : route.kind === 'profile'
                    ? <StudentProfile key={route.key} context={context} deps={shell.teachingDeps} student={route.student} timeZone={shell.timetable.timeZone}
                        onEdit={(recordId) => students.openForm(recordId)} platform={sessionsPlatform}
                        onOpenAssessment={(assessment, recordId) => handleOpenStudentAssessment(context, assessment, recordId)}
                        notes={noteDeps ? { deps: noteDeps, platform: sessionsPlatform, onAdd: (student) => openNote({ kind: 'student', student }), onOpenRecord: handleOpenConcernRecord } : undefined} />
                    : <StudentForm key={route.key} context={context} deps={shell.teachingDeps} recordId={route.recordId} platform={sessionsPlatform}
                        onDone={(created) => (created ? students.replaceTop({ kind: 'profile', student: created }) : students.pop(index))} />,
                })) : NO_ROUTES}
                onPop={students.pop}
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
                    onOpen={(row) => concerns.open({ id: row.id, name: row.name, direct: row.direct, pinned: row.pinned, lastReadSeq: row.lastReadSeq })} />
                ), selected && concernDeps
                  ? (diameter) => <ComposeButton diameter={diameter} canCreate={['owner', 'head_admin', 'admin'].includes(selected.role)} navigator={concerns} platform={sessionsPlatform} />
                  : undefined)}
                routes={concernDeps && concernModels && selected ? concernRoutes({
                  navigator: concerns, deps: concernDeps, inbox: concernModels.inbox, academyIcon: academyIcon(selected.icon), academyName: selected.name, platform: sessionsPlatform,
                  onOpenRecord: handleOpenConcernRecord,
                }) : NO_ROUTES}
                onPop={(length) => { concerns.pop(length); void concernModels?.inbox.load() }}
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
    </>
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

const noSubscribe = () => () => {}

/** A conversation route: its model lives as long as the route and belongs to the academy it was opened in. */
function Conversation({ shell, chat, userId, title, platform }: { shell: Shell; chat: Chat; userId: string; title: string; platform: SessionsPlatform }) {
  const [model] = useState(() => shell.makeConversation(chat))
  if (!model) return null
  return <ConversationScreen model={model} title={title} direct={chat.direct} userId={userId} platform={platform} />
}

const NO_ROUTES: readonly never[] = []
const noop = () => {}
