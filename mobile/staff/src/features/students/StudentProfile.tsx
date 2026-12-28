import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { Linking, Platform as OS, Pressable, RefreshControl, ScrollView, Share, StyleSheet, TextInput, View } from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { Bone, BoneLine, Card, InlineBone, Notice, PrimaryButton, Rise, SecondaryButton, Text } from '../../design/components.tsx'
import { SheetIdentity } from '../../design/SheetIdentity.tsx'
import { useTheme } from '../../design/theme.ts'
import { type } from '../../design/type.ts'
import { clipboardAvailable, copySensitive } from '../../platform/services/clipboard.ts'
import { FeatureIcon } from '../../platform/chrome/FeatureIcon.tsx'
import { BottomBarBlur, ScrollEdge, StatusBarBlur } from '../../platform/chrome/StatusBarBlur'
import { OVERLAY_BAR_EDGE_TRIM, pageBottomEdge, SHEET_TOP_EDGE } from '../../platform/chrome/scrollEdgeLayout.ts'
import type { AcademyContext } from '../sessions/port.ts'
import { useModel } from '../sessions/screens/hooks.ts'
import type { HeaderProps, SessionsPlatform } from '../sessions/screens/platform.ts'
import { useRefresh } from '../sessions/screens/SessionsHomeScreen.tsx'
import type { TeachingDeps } from '../teaching/models.ts'
import { Empty, IconBadge, PlainBadge, SectionTitle } from '../teaching/ui.tsx'
import type { ParentReport, ReportLink, StudentRecord } from './contract.ts'
import { studentEvents } from './events.ts'
import { dayTime, shortDay } from './format.ts'
import { AssessmentsPage } from './Assessments.tsx'
import { AttendanceCard, AttendancePage, DetailsPage, LessonsCard, ResultsCard } from './ProfileInsights.tsx'
import { LearningAccessPage, LessonAccessPageView } from './LearningAccess.tsx'
import type { StudentDestination, StudentIntentPrefetch, StudentNavigationSource } from './intentPrefetch.ts'
import { StudentAssessments, StudentCommands, StudentLearning, StudentProfileModel } from './models.ts'
import type { StudentRef } from './navigation.ts'
import { activityRows, callUrl, domesticPhone, type StudentAssessmentLink, identityLine, onlineAccess, PARTICIPATION, placementLine, shortLevel, whatsappUrl, yearLabel } from './present.ts'
import { ActionLine, Badge, Field, Group, Initials, LevelBadge, useTone, type Tone } from './ui.tsx'
import type { NormalizedRecord } from '../records/contract.ts'
import type { NoteDeps } from '../notes/contract.ts'
import { seedRecord } from '../notes/present.ts'
import type { NoteRecord } from '../records/contract.ts'
import { NoteHistorySection } from '../notes/NoteHistory.tsx'
import { useHalfSheetTop } from '../../platform/chrome/halfSheetEdge.ts'

type Platform = Pick<SessionsPlatform, 'Header' | 'Sheet' | 'present' | 'useBottomInset' | 'Menu'>

export type ProfileSheet =
  | { page: 'manage' }
  | { page: 'report'; back?: ProfileSheet }
  | { page: 'preview'; back: ProfileSheet }
  | { page: 'learning'; back?: ProfileSheet }
  | { page: 'lesson'; lessonId: string; title: string; back: ProfileSheet }
  | { page: 'assessments' }
  | { page: 'attendance' }
  | { page: 'details' }

/**
 * profile.html: the staff profile, presented from the parent-facing report (latest activity, this year's
 * attendance, results and learning) under the record's identity. Details (compact.html), Learning access
 * (access.html), the parent report (wa-back.html) and Manage (manage.html) open in one sheet with nested back.
 * Permission hints come from the record; every command is rechecked by the server. Results and the assessment
 * history open the exam or assignment through `onOpenAssessment`, after the sheet has closed; the parent report
 * preview never navigates.
 */
export function StudentProfile({ context, deps, student, timeZone, focused = true, onEdit, onOpenAssessment, opensInStack, onWarmAssessments, intentPrefetch, notes, platform }: {
  context: AcademyContext
  deps: TeachingDeps
  student: StudentRef
  timeZone: string | null
  /** The profile is the top of its stack; returning to it reopens the sheet an assessment was opened from. */
  focused?: boolean
  /** Opens the record form (details or placement). */
  onEdit: (recordId: string) => void
  /** Opens one of this student's assessments in its workspace (the app checks the academy and unsaved work). */
  onOpenAssessment?: (assessment: StudentAssessmentLink, recordId: string) => void
  /** True when the assessment opens on this stack: it's pushed while the sheet closes instead of after. */
  opensInStack?: (assessment: StudentAssessmentLink) => boolean
  /** Reads ahead the exams and assignments the Assessments sheet is likely to open. */
  onWarmAssessments?: (assessments: StudentAssessmentLink[], recordId: string) => void
  /** Session-local, account/academy-scoped intent predictor and prefetcher for student sub-destinations. */
  intentPrefetch?: StudentIntentPrefetch
  /** Staff academic notes: the student's note history and Add note (never in the parent report preview). */
  notes?: Readonly<{ deps: NoteDeps; platform: Pick<SessionsPlatform, 'Icon'>; onAdd: (student: StudentRef, records?: readonly NoteRecord[]) => void; onOpenRecord?: (record: NormalizedRecord) => void }>
  platform: Platform
}) {
  const theme = useTheme()
  const tone = useTone()
  const [model] = useState(() => new StudentProfileModel(context, student.id, deps))
  useModel(model)
  useEffect(() => void model.load(), [model])
  useEffect(() => studentEvents.subscribe(() => void model.load()), [model])
  const refresh = useRefresh(() => model.load())
  const bottom = platform.useBottomInset()
  // iOS: the bar is transparent over the page (`overlayHeader`), and the safe area's top includes it.
  const insets = useSafeAreaInsets()
  const overlayTop = OS.OS === 'ios' ? insets.top : 0
  const [sheet, setSheetState] = useState<ProfileSheet | null>(null)
  const navSource = useRef<StudentNavigationSource>('profile')
  const learningPrefetched = useRef<{ recordId: string; taken: { model: StudentLearning; fresh: boolean } } | null>(null)
  const assessmentsPrefetched = useRef(false)
  // Navigation waits for the sheet to finish closing, so another tab never opens under a presented sheet.
  const afterSheet = useRef<(() => void) | null>(null)
  const setSheet = (next: ProfileSheet | null) => {
    if (next) {
      afterSheet.current = null
      if (next.page === 'learning' || next.page === 'assessments' || next.page === 'attendance') {
        intentPrefetch?.recordNavigation(navSource.current, next.page)
        navSource.current = next.page
      }
      const activeRecordId = model.record.value?.id
      if (next.page === 'learning' && activeRecordId && intentPrefetch) {
        const taken = intentPrefetch.takeLearning(activeRecordId, context)
        learningPrefetched.current = taken ? { recordId: activeRecordId, taken } : null
      } else if (next.page !== 'learning') {
        learningPrefetched.current = null
      }
      if (next.page === 'attendance' && activeRecordId && intentPrefetch && !model.attendanceDone && model.olderAttendance.length === 0) {
        const last = model.report.value?.attendance?.history.at(-1)
        if (last) {
          const prefetched = intentPrefetch.takeAttendance(activeRecordId, context, { before: last.started_at, beforeId: last.session_id })
          if (prefetched) model.applyPrefetchedAttendance(prefetched)
        }
      }
    } else {
      navSource.current = 'profile'
      learningPrefetched.current = null
      assessmentsPrefetched.current = false
    }
    setSheetState(next)
  }
  // The sheet an assessment was opened from, presented again when the profile is back on top.
  const resume = useRef<ProfileSheet | null>(null)
  // The Assessments sheet's history outlives the sheet, so reopening it (on return from an assessment) shows the list
  // where it was and refreshes it in place instead of starting over.
  const assessments = useRef<StudentAssessments | null>(null)
  const assessmentsFor = (recordId: string) => {
    if (assessments.current?.recordId !== recordId) {
      const taken = intentPrefetch?.takeAssessments(recordId, context)
      assessments.current = taken?.model ?? new StudentAssessments(context, recordId, deps)
      assessmentsPrefetched.current = !!taken && (taken.fresh || taken.model.state.kind === 'loading')
    }
    return assessments.current
  }
  useEffect(() => {
    if (!focused || !resume.current) return
    const page = resume.current
    resume.current = null
    setSheet(page)
  }, [focused])
  const sheetDismissed = () => {
    navSource.current = 'profile'
    learningPrefetched.current = null
    assessmentsPrefetched.current = false
    setSheetState(null)
    const pending = afterSheet.current
    afterSheet.current = null
    pending?.()
  }
  const record = model.record.value
  const report = model.report.value
  const name = record?.full_name ?? student.name
  const reportLoaded = !!record && !!report && model.record.state.kind === 'loaded' && model.report.state.kind === 'loaded'
  const lastAttendance = report?.attendance?.history.at(-1) ?? null
  const attendanceCursor = report && report.student.participation !== 'online_only' && !model.attendanceDone && model.olderAttendance.length === 0 && lastAttendance
    ? { before: lastAttendance.started_at, beforeId: lastAttendance.session_id }
    : null
  const attendanceCursorKey = attendanceCursor ? `${attendanceCursor.before}:${attendanceCursor.beforeId}` : ''
  useEffect(() => {
    if (!intentPrefetch || !record || !reportLoaded || !focused || sheet !== null) return
    const eligible = new Set<StudentDestination>(['learning', 'assessments'])
    if (attendanceCursor) eligible.add('attendance')
    intentPrefetch.schedule({ recordId: record.id, from: 'profile', eligible, attendanceCursor })
    return () => intentPrefetch.cancelPending(record.id)
  }, [intentPrefetch, record?.id, reportLoaded, focused, sheet, attendanceCursorKey])

  // One unchanging bar item for loading and loaded: any change rebuilds the native button and replays its layout.
  const openManage = useRef(() => {})
  openManage.current = () => { if (record) setSheet({ page: 'manage' }) }
  const manage = useMemo(() => ({ title: 'Manage student', icon: 'hugeicons-more-horizontal', onPress: () => openManage.current() }), [])

  if (!record) {
    return (
      <View style={{ flex: 1, backgroundColor: theme.canvas }}>
        <platform.Header title="" trailing={manage} />
        <View style={{ flex: 1, paddingTop: overlayTop }}>
          {model.record.state.kind === 'failed' ? <Empty text={model.record.state.message} action="Retry" onAction={() => void model.load()} /> : <ProfileSkeleton />}
        </View>
      </View>
    )
  }

  const recordId = record.id
  const openAssessment = onOpenAssessment ? (assessment: StudentAssessmentLink) => {
    if (!sheet) return onOpenAssessment(assessment, recordId)
    const from = sheet
    if (opensInStack?.(assessment)) {
      // Pushed on this stack: the page slides in while the sheet closes.
      afterSheet.current = null
      resume.current = from
      setSheetState(null)
      return onOpenAssessment(assessment, recordId)
    }
    afterSheet.current = () => {
      resume.current = from
      onOpenAssessment(assessment, recordId)
    }
    setSheetState(null)
  } : undefined
  const closed = record.academic_year.closed
  const archived = !!record.archived_at
  const editable = !archived && !closed && record.actions.edit_contact
  /** Opens a call or a WhatsApp chat, or explains when the device has no app for it. */
  const reach = (kind: 'call' | 'whatsapp', phone: string) => void Linking.openURL(kind === 'call' ? callUrl(phone) : whatsappUrl(phone))
    .catch(() => platform.present({ style: 'alert', title: "Couldn't open", message: 'This device has no app for that link.', actions: [{ title: 'OK', role: 'cancel' }] }))
  const access = onlineAccess(record)
  /** Closes the Details sheet, then opens the record form. */
  const edit = () => {
    afterSheet.current = () => onEdit(recordId)
    setSheetState(null)
  }
  const halfSheet = sheet?.page === 'details' || sheet?.page === 'manage'
  /** Manage's links open in the large sheet once the half sheet has closed. */
  const openFromManage = (page: { page: 'report' } | { page: 'learning' }) => {
    afterSheet.current = () => setSheet(page)
    setSheetState(null)
  }
  /** From a lesson's access page: the sheet closes, then the note composer opens with that lesson attached. */
  const addLessonNote = notes ? (lessonId: string, title: string) => {
    afterSheet.current = () => notes.onAdd({ id: recordId, name }, [seedRecord('content_lesson', lessonId, title)])
    setSheetState(null)
  } : undefined
  return (
    <View style={{ flex: 1, backgroundColor: theme.canvas }}>
      <platform.Header title="" trailing={manage} />
      <View style={{ flex: 1 }}>
      <ScrollView contentContainerStyle={[styles.content, { paddingTop: overlayTop + 4, paddingBottom: bottom + 24 }]} scrollIndicatorInsets={{ top: overlayTop }}
        refreshControl={<RefreshControl {...refresh} progressViewOffset={overlayTop} />}>
        <View style={styles.hero} accessible accessibilityRole="header" accessibilityLabel={[name, placementLine(record), identityLine(record)].join(', ')}>
          <Initials name={name} size={88} />
          <OneLineName name={name} />
          <View style={styles.facts}>
            <LevelBadge name={shortLevel(record.level_name)} />
            {record.track_name && <IconBadge icon="git-branch" text={record.track_name} label={`Track ${record.track_name}`} />}
            {record.group_name && <IconBadge icon="user-group" text={record.group_name} label={`Group ${record.group_name}`} />}
            <PlainBadge text={PARTICIPATION[record.participation_type]} />
            {archived && <Badge text="Archived" tone="muted" />}
            {!archived && access.tone === 'bad' && <Badge text={access.label} tone="bad" />}
            {closed && <Badge text="Closed year" tone="muted" />}
          </View>
        </View>
        <View style={styles.actions}>
          <ProfileAction title="Details" icon="user-circle" onPress={() => setSheet({ page: 'details' })} />
          {notes && <ProfileAction title="Note" icon="note-add" onPress={() => notes.onAdd({ id: recordId, name })} />}
          <ProfileAction title="Report" icon="file-edit" onPress={() => setSheet({ page: 'report' })} />
        </View>
        {model.record.state.kind === 'failed' && <Notice icon="wifi-off-01" title="Couldn't refresh this student" detail={model.record.state.message} action="Retry" onAction={() => void model.load()} />}
        {report ? <ReportBody report={report} model={model} timeZone={timeZone} tone={tone} onAttendance={() => setSheet({ page: 'attendance' })} onAssessments={() => setSheet({ page: 'assessments' })} onLearning={() => setSheet({ page: 'learning' })} onOpen={openAssessment} />
          : model.report.state.kind === 'failed'
            ? <Notice icon="cloud-off" title="Couldn't load attendance and results" detail={model.report.state.message} action="Retry" onAction={() => void model.load()} />
            : <ReportSkeleton label="Loading activity" />}
        {notes && (
          <Rise index={2}>
            <NoteHistorySection key={recordId} deps={notes.deps} source={{ kind: 'student', id: recordId }} platform={notes.platform} onOpenRecord={notes.onOpenRecord} />
          </Rise>
        )}
      </ScrollView>
      {/* The soft edge sits under the transparent bar, ending where the bar does. */}
      <StatusBarBlur extra={-OVERLAY_BAR_EDGE_TRIM} />
      {/* Rows soften as they pass under the floating navigation bar, as on the group page. */}
      <BottomBarBlur height={pageBottomEdge(insets.bottom)} />
      </View>
      {/* Two sheets, never shown together: a medium one for Details and Manage, and one large sheet for every other
          page. One sheet switching detents keeps its content laid out at the earlier height on iOS. */}
      <platform.Sheet visible={halfSheet} detent="medium" onDismiss={sheetDismissed}>
        {sheet?.page === 'details' && <DetailsPage record={record} leading={{ title: 'Close', role: 'cancel', onPress: () => setSheet(null) }}
          onEdit={editable ? edit : undefined} onReach={reach} platform={platform} />}
        {sheet?.page === 'manage' && <ManagePage context={context} deps={deps} record={record} leading={{ title: 'Close', role: 'cancel', onPress: () => setSheet(null) }}
          platform={platform} timeZone={timeZone} open={openFromManage} />}
      </platform.Sheet>
      <platform.Sheet visible={!!sheet && !halfSheet} onDismiss={sheetDismissed}>
        {sheet && !halfSheet && <SheetPage sheet={sheet} setSheet={setSheet} context={context} deps={deps} record={record} report={report} model={model} assessments={assessmentsFor}
          assessmentsPrefetched={assessmentsPrefetched.current} learningPrefetched={learningPrefetched.current?.recordId === record.id ? learningPrefetched.current.taken : null}
          onReload={() => void model.load()} timeZone={timeZone} onOpenAssessment={openAssessment} onAddLessonNote={addLessonNote}
          onWarmAssessments={onWarmAssessments ? (items) => onWarmAssessments(items, recordId) : undefined} platform={platform} />}
      </platform.Sheet>
    </View>
  )
}

/** A quick action under the identity: a neutral tile, the icon over a short label. */
function ProfileAction({ title, icon, onPress }: { title: string; icon: string; onPress: () => void }) {
  const theme = useTheme()
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={title} onPress={onPress}
      style={({ pressed }) => [styles.action, { backgroundColor: theme.card, borderColor: theme.border }, pressed && { backgroundColor: theme.fill }]}>
      <FeatureIcon name={icon} size={22} color={theme.text} />
      <Text variant="label" color={theme.text} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.85}>{title}</Text>
    </Pressable>
  )
}

/**
 * The full name on one line; when it doesn't fit at the current width and text size, the first two name parts
 * (still one line, scaling down slightly before truncating). The full name stays in the accessibility label and
 * in Details.
 */
function OneLineName({ name }: { name: string }) {
  const [fits, setFits] = useState(true)
  const short = name.split(/\s+/).filter(Boolean).slice(0, 2).join(' ')
  return (
    <View>
      {/* Measures the full name, unconstrained, at the same width and size; never seen or announced. */}
      <Text variant="pageTitle" pointerEvents="none" style={[styles.name, styles.measure]} accessibilityElementsHidden importantForAccessibility="no-hide-descendants"
        onTextLayout={(e) => setFits(e.nativeEvent.lines.length <= 1)}>{name}</Text>
      <Text variant="pageTitle" numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.8} style={styles.name}>{fits ? name : short}</Text>
    </View>
  )
}

/**
 * The year's report: attendance, results and lessons as cards, then (only in the parent preview, which shows what a
 * parent sees) the latest activity. Only on the profile do the cards open the attendance history, the staff assessment
 * history, learning access and each result's exam or assignment.
 */
function ReportBody({ report, model, timeZone, tone, onAttendance, onAssessments, onLearning, onOpen }: {
  report: ParentReport; model?: StudentProfileModel; timeZone: string | null; tone: (t: Tone) => string; onAttendance?: () => void
  onAssessments?: () => void; onLearning?: () => void; onOpen?: (assessment: StudentAssessmentLink) => void
}) {
  const theme = useTheme()
  const history = [...(report.attendance?.history ?? []), ...(model?.olderAttendance ?? [])]
  // Online-only students don't attend sessions: no attendance card, history or attendance activity.
  const online = report.student.participation === 'online_only'
  const rows = model ? [] : activityRows(online ? report.latest.filter((item) => item.kind === 'result') : report.latest, (d) => shortDay(d, timeZone))
  return (
    <>
      <Rise index={0}>
        <SectionTitle title="This year" detail={yearLabel(report.year.start_year)} />
        <View style={styles.cards}>
          {!online && <AttendanceCard report={report} history={history} onOpen={onAttendance} />}
          <ResultsCard report={report} timeZone={timeZone} onOpen={onOpen} onAll={onAssessments} />
          <LessonsCard report={report} onOpen={onLearning} />
        </View>
      </Rise>
      {!model && (
        <Rise index={1}>
          <SectionTitle title="Latest activity" />
          {rows.length ? (
            <Group>
              {rows.map((row) => (
                <View key={row.key} style={styles.activity} accessible accessibilityLabel={[row.title, row.detail, row.figure].join(', ')}>
                  <View style={[styles.well, { backgroundColor: theme.fill }]}><FeatureIcon name={row.icon} size={20} color={theme.text} /></View>
                  <View style={styles.flex}>
                    <Text variant="title" numberOfLines={2}>{row.title}</Text>
                    <Text variant="small" color={theme.muted}>{row.detail}</Text>
                  </View>
                  <Text variant="callout" color={tone(row.tone)}>{row.figure}</Text>
                </View>
              ))}
            </Group>
          ) : <Card padded><Text variant="callout" color={theme.muted}>No activity yet</Text></Card>}
        </Rise>
      )}
    </>
  )
}

function SheetPage({ sheet, setSheet, context, deps, record, report, model, assessments, assessmentsPrefetched, learningPrefetched, onReload, timeZone, onOpenAssessment, onWarmAssessments, onAddLessonNote, platform }: {
  sheet: ProfileSheet; setSheet: (sheet: ProfileSheet | null) => void; context: AcademyContext; deps: TeachingDeps; record: StudentRecord
  report: ParentReport | null; model: StudentProfileModel; assessments: (recordId: string) => StudentAssessments
  assessmentsPrefetched: boolean; learningPrefetched: { model: StudentLearning; fresh: boolean } | null
  onReload: () => void; timeZone: string | null
  onOpenAssessment?: (assessment: StudentAssessmentLink) => void; onWarmAssessments?: (assessments: StudentAssessmentLink[]) => void
  onAddLessonNote?: (lessonId: string, title: string) => void; platform: Platform
}) {
  const reportState = model.report.state
  const close = () => setSheet(null)
  const back = 'back' in sheet && sheet.back ? sheet.back : null
  const leading = back ? { title: 'Back', icon: 'chevron-left', onPress: () => setSheet(back) } : { title: 'Close', role: 'cancel' as const, onPress: close }
  const trailing = back ? { title: 'Close', icon: 'hugeicons-cancel-01', onPress: close } : undefined
  switch (sheet.page) {
    case 'report':
      return <ReportPage context={context} deps={deps} record={record} leading={leading} trailing={trailing} timeZone={timeZone} platform={platform}
        onPreview={() => setSheet({ page: 'preview', back: sheet })} />
    case 'preview':
      return <PreviewPage report={report} reportState={reportState} onReload={onReload} record={record} leading={leading} trailing={trailing} timeZone={timeZone} platform={platform} />
    case 'learning':
      return <LearningAccessPage context={context} deps={deps} record={record} leading={leading} trailing={trailing} timeZone={timeZone} platform={platform}
        prefetched={learningPrefetched}
        onOpen={(lesson) => setSheet({ page: 'lesson', lessonId: lesson.id, title: lesson.title, back: sheet })} />
    case 'assessments':
      return <AssessmentsPage model={assessments(record.id)} prefetched={assessmentsPrefetched} record={record} leading={leading} trailing={trailing} platform={platform} onOpen={onOpenAssessment} onWarm={onWarmAssessments} />
    case 'attendance':
      return <AttendancePage report={report} model={model} studentName={record.full_name} timeZone={timeZone} leading={leading} trailing={trailing} platform={platform} />
    case 'details':
    case 'manage':
      return null // the medium sheet
    case 'lesson':
      return <LessonAccessPageView context={context} deps={deps} record={record} lessonId={sheet.lessonId} title={sheet.title} leading={leading} trailing={trailing} timeZone={timeZone} platform={platform}
        onAddNote={onAddLessonNote ? () => onAddLessonNote(sheet.lessonId, sheet.title) : undefined} />
  }
}

type BarItemProps = HeaderProps['leading']

function ManagePage({ context, deps, record, leading, platform, timeZone, open }: {
  context: AcademyContext; deps: TeachingDeps; record: StudentRecord; leading: BarItemProps; platform: Platform; timeZone: string | null
  open: (page: { page: 'report' } | { page: 'learning' }) => void
}) {
  // In the half sheet the content scrolls under its bar and clear of the home indicator.
  const { bottom: sheetBottom } = useSafeAreaInsets()
  const sheetTop = useHalfSheetTop()
  const theme = useTheme()
  const [commands] = useState(() => new StudentCommands(context, deps))
  useModel(commands)
  const [message, setMessage] = useState<string | null>(null)
  const access = onlineAccess(record)
  const latest = record.latest_suspension_change
  const suspended = record.manually_suspended
  // Suspending or restoring is reviewed in place with an optional reason (at most 500 characters).
  const [reviewing, setReviewing] = useState(false)
  const [reason, setReason] = useState('')
  const changeSuspension = async () => {
    setMessage(null)
    const outcome = await commands.setSuspended([{ id: record.id, revision: record.suspension_revision }], !suspended, reason.trim() || null)
    if (!outcome) return
    if (!outcome.ok) return setMessage(outcome.message)
    setReviewing(false)
    setReason('')
    studentEvents.emit()
  }
  const archived = !!record.archived_at
  const changeArchive = () => platform.present({
    style: 'alert',
    title: archived ? `Restore ${record.full_name}?` : `Archive ${record.full_name}?`,
    message: archived ? undefined : 'Their history stays. Archiving removes them from active lists and blocks the parent link.',
    actions: [
      { title: 'Cancel', role: 'cancel' },
      {
        title: archived ? 'Restore record' : 'Archive record', role: archived ? 'default' : 'destructive', onPress: async () => {
          setMessage(null)
          const outcome = await commands.setArchived(record.academic_year.id, [{ id: record.id, version: record.version }], !archived)
          if (!outcome) return
          if (!outcome.ok) setMessage(outcome.message)
          studentEvents.emit()
        },
      },
    ],
  })
  return (
    <View style={{ flex: 1, backgroundColor: theme.canvas }}>
      <platform.Header title="Manage student" leading={leading} />
      <View style={{ flex: 1 }}>
      <ScrollView contentContainerStyle={[styles.sheet, { paddingTop: 16 + sheetTop, paddingBottom: sheetBottom }]} scrollIndicatorInsets={{ top: sheetTop }}>
        <SheetIdentity title="Manage student" name={record.full_name} />
        {message && <Notice icon="alert-02" tone="warning" title={message} />}
        {commands.busy && <InlineBone width={48} height={12} radius={6} label="Saving" style={{ alignSelf: 'center' }} />}
        <SectionTitle gap={14} title="Online access" trailing={<Badge text={access.label} tone={access.tone} />} />
        <Group>
          <Field label="Account" value={record.online_account === 'not_connected' ? 'Not connected' : 'Linked'} />
          {latest && <Field label={latest.action === 'suspended' ? 'Suspended' : 'Restored'} value={[dayTime(latest.at, timeZone), latest.actor_name].filter(Boolean).join(' · ')} />}
          {latest?.reason && <Field label="Reason" value={latest.reason} />}
          {record.actions.suspend && (
            <ActionLine title={suspended ? 'Restore online access' : 'Suspend online access'} icon={suspended ? 'user-check-01' : 'user-block-01'}
              tone={suspended ? 'accent' : 'danger'} disabled={commands.busy || reviewing} onPress={() => setReviewing(true)} />
          )}
        </Group>
        {reviewing && (
          <View style={styles.review}>
            <Text variant="title">{suspended ? `Restore online access for ${record.full_name}?` : `Suspend online access for ${record.full_name}?`}</Text>
            <TextInput value={reason} onChangeText={setReason} placeholder="Reason (optional)" accessibilityLabel="Reason, optional" maxLength={500} multiline
              placeholderTextColor={theme.muted} style={[type.field, styles.reason, { color: theme.text, backgroundColor: theme.card, borderColor: theme.border }]} />
            <View style={styles.buttons}>
              <View style={styles.flex}><SecondaryButton title="Cancel" disabled={commands.busy} onPress={() => { setReviewing(false); setReason('') }} /></View>
              <View style={styles.flex}><PrimaryButton title={suspended ? 'Restore access' : 'Suspend access'} disabled={commands.busy} onPress={() => void changeSuspension()} /></View>
            </View>
          </View>
        )}
        <SectionTitle gap={14} title="Student record" trailing={<Badge text={archived ? 'Archived' : 'Active'} tone={archived ? 'muted' : 'good'} />} />
        <Group>
          <Field label="Academic year" value={`${yearLabel(record.academic_year.start_year)}${record.academic_year.closed ? ' · Closed' : ''}`} />
          <ActionLine title="Parent report" icon="file-edit" onPress={() => open({ page: 'report' })} />
          <ActionLine title="Learning access" icon="book-open-01" onPress={() => open({ page: 'learning' })} />
          {record.actions.archive && !record.academic_year.closed && (
            <ActionLine title={archived ? 'Restore record' : 'Archive record'} icon={archived ? 'archive-arrow-up' : 'archive-02'}
              tone={archived ? 'accent' : 'danger'} disabled={commands.busy} onPress={changeArchive} />
          )}
        </Group>
      </ScrollView>
      <ScrollEdge edge="top" height={SHEET_TOP_EDGE} />
      </View>
    </View>
  )
}

function ReportPage({ context, deps, record, leading, trailing, timeZone, platform, onPreview }: {
  context: AcademyContext; deps: TeachingDeps; record: StudentRecord; leading: BarItemProps; trailing: BarItemProps; timeZone: string | null; platform: Platform; onPreview: () => void
}) {
  const theme = useTheme()
  const [commands] = useState(() => new StudentCommands(context, deps))
  useModel(commands)
  const [link, setLink] = useState<ReportLink | null>(null)
  const [copied, setCopied] = useState(false)
  const [loading, setLoading] = useState(false)
  const [message, setMessage] = useState<string | null>(null)
  const manager = record.actions.manage_parent_report_link
  // The private link is created on its first read, so it is read only when someone asks for it.
  const show = async (keepMessage = false) => {
    setLoading(true)
    if (!keepMessage) setMessage(null)
    const outcome = await commands.readLink(record.id)
    setLoading(false)
    if (!outcome) return
    if (outcome.ok) setLink(outcome.value)
    else setMessage(outcome.message)
  }
  const replace = () => platform.present({
    style: 'alert',
    title: 'Replace the private link?',
    message: 'The current link stops working for good.',
    actions: [
      { title: 'Cancel', role: 'cancel' },
      {
        title: 'Replace link', role: 'destructive', onPress: async () => {
          setMessage(null)
          const outcome = await commands.replaceLink(record.id)
          if (!outcome) return
          if (outcome.ok) {
            setCopied(false)
            return setLink(outcome.value)
          }
          setMessage(outcome.message)
          // Not idempotent: after a lost answer, read the link that is current now without clearing the warning.
          if (outcome.uncertain) void show(true)
        },
      },
    ],
  })
  return (
    <View style={{ flex: 1, backgroundColor: theme.canvas }}>
      <platform.Header title="Parent report" leading={leading} trailing={trailing} />
      <View style={{ flex: 1 }}>
      <ScrollView contentContainerStyle={styles.sheet}>
        <SheetIdentity title="Parent report" name={record.full_name} detail={yearLabel(record.academic_year.start_year)} />
        {message && <Notice icon="alert-02" tone="warning" title={message} />}
        {copied && <Notice icon="tick-02" title="Link copied" />}
        <Group>
          <ActionLine title="Preview report" onPress={onPreview} />
          {manager && !link && <ActionLine title="Show private link" icon="link-01" disabled={loading} onPress={() => void show()} trailingIcon={loading ? 'clock-01' : undefined} />}
          {manager && link && !link.available && <Field label="Private link" value="Unavailable" />}
          {manager && link?.available && link.link && clipboardAvailable() && (
            <ActionLine title="Copy private link" icon="link-01" onPress={() => void copySensitive(link.link!.url).then((ok) => setCopied(ok === true))} />
          )}
          {manager && link?.available && link.link && (
            <ActionLine title="Share private link" icon="share-08" detail={`Created ${shortDay(link.link.created_at, timeZone)}`}
              onPress={() => void Share.share({ message: link.link!.url })} />
          )}
          {manager && link?.available && <ActionLine title="Replace link" icon="repeat" tone="danger" disabled={commands.busy} onPress={replace} />}
        </Group>
        {manager && link && !link.available && <Notice icon="square-lock-02" title="Links work only for unarchived records in the open year" />}
        <Group>
          <Field label="Parent mobile" value={domesticPhone(record.parent_phone)} />
        </Group>
      </ScrollView>
      <ScrollEdge edge="top" height={SHEET_TOP_EDGE} />
      </View>
    </View>
  )
}

function PreviewPage({ report, reportState, onReload, record, leading, trailing, timeZone, platform }: {
  report: ParentReport | null; reportState: StudentProfileModel['report']['state']; onReload: () => void; record: StudentRecord; leading: BarItemProps; trailing: BarItemProps; timeZone: string | null; platform: Platform
}) {
  const theme = useTheme()
  const tone = useTone()
  return (
    <View style={{ flex: 1, backgroundColor: theme.canvas }}>
      <platform.Header title="Report preview" leading={leading} trailing={trailing} />
      <View style={{ flex: 1 }}>
      <ScrollView contentContainerStyle={styles.sheet}>
        <View style={styles.identity}>
          <Initials name={record.full_name} size={56} />
          <View style={styles.flex}>
            <Text variant="section">{report?.student.name ?? record.full_name}</Text>
            <Text variant="callout" color={theme.muted}>{[report?.academy.name, report ? yearLabel(report.year.start_year) : null].filter(Boolean).join(' · ')}</Text>
          </View>
        </View>
        {report ? <ReportBody report={report} timeZone={timeZone} tone={tone} />
          : reportState.kind === 'failed'
            ? <Notice icon="cloud-off" title="Couldn't load the report" detail={reportState.message} action="Retry" onAction={onReload} />
            : <ReportSkeleton label="Loading report" />}
      </ScrollView>
      <ScrollEdge edge="top" height={SHEET_TOP_EDGE} />
      </View>
    </View>
  )
}

/** Matches StudentProfile's hero avatar, name, pills, quick actions, and report cards. */
function ProfileSkeleton() {
  return (
    <View accessible accessibilityLabel="Loading student" style={styles.content}>
      <View style={styles.hero}>
        <Bone style={styles.skeletonAvatar} />
        <BoneLine height={32} size={20} width="56%" />
        <View style={styles.facts}>
          <Bone style={styles.skeletonBadge} />
          <Bone style={styles.skeletonBadgeWide} />
          <Bone style={styles.skeletonBadge} />
        </View>
      </View>
      <View style={styles.actions}>
        {[0, 1, 2].map((i) => <Bone key={i} style={styles.skeletonAction} />)}
      </View>
      <ReportSkeleton label="Loading activity" nested />
    </View>
  )
}

/** Matches ReportBody's section header and attendance/results/lessons cards. */
function ReportSkeleton({ label, nested }: { label: string; nested?: boolean }) {
  const theme = useTheme()
  return (
    <View accessible={!nested} accessibilityLabel={nested ? undefined : label} style={styles.skeletonReport}>
      <BoneLine height={24} size={15} width={96} />
      <View style={styles.cards}>
        <Card style={styles.skeletonCard}>
          <Bone style={styles.skeletonRing} />
          <View style={styles.flex}>
            <BoneLine height={16} size={11} width={72} />
            <BoneLine height={22} size={15} width="64%" />
            <BoneLine height={14} size={10} width="48%" />
          </View>
        </Card>
        <Card style={[styles.skeletonResultsCard, { borderColor: theme.border }]}>
          <View style={styles.skeletonResultsHead}>
            <BoneLine height={16} size={11} width={60} />
            <BoneLine height={30} size={20} width={104} />
          </View>
          {[0, 1].map((i) => (
            <View key={i} style={[styles.skeletonResultRow, { borderTopColor: theme.border }]}>
              <Bone style={styles.well} />
              <View style={styles.flex}>
                <BoneLine height={18} size={13} width={i === 0 ? '62%' : '48%'} />
                <BoneLine height={14} size={10} width="38%" />
              </View>
              <BoneLine height={18} size={13} width={44} />
            </View>
          ))}
        </Card>
        <Card style={styles.skeletonLessonsCard}>
          <Bone style={styles.well} />
          <View style={[styles.flex, { gap: 8 }]}>
            <BoneLine height={18} size={13} width="46%" />
            <Bone style={styles.skeletonBar} />
          </View>
        </Card>
      </View>
    </View>
  )
}

const styles = StyleSheet.create({
  content: { paddingHorizontal: 16, paddingTop: 4, gap: 12 },
  identity: { flexDirection: 'row', alignItems: 'center', gap: 16 },
  hero: { alignItems: 'center', gap: 10, paddingBottom: 6 },
  name: { fontSize: 26, lineHeight: 32, includeFontPadding: false, textAlign: 'center', marginTop: 4 },
  facts: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'center', gap: 6 },
  actions: { flexDirection: 'row', gap: 8, marginBottom: 4 },
  action: { flex: 1, minHeight: 64, borderRadius: 18, borderWidth: StyleSheet.hairlineWidth * 2, alignItems: 'center', justifyContent: 'center', gap: 5, paddingHorizontal: 6, paddingVertical: 10 },
  cards: { gap: 10 },
  cells: { flexDirection: 'row', alignItems: 'stretch' },
  metric: { flex: 1, minWidth: 0, paddingHorizontal: 14, paddingVertical: 14, gap: 2 },
  figure: { fontSize: 26, lineHeight: 32 },
  rule: { width: StyleSheet.hairlineWidth * 2, marginVertical: 14 },
  split: { borderTopWidth: StyleSheet.hairlineWidth * 2, paddingHorizontal: 14, paddingTop: 2, paddingBottom: 12, gap: 8 },
  legend: { flexDirection: 'row', flexWrap: 'wrap', gap: 14 },
  legendItem: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  dot: { width: 7, height: 7, borderRadius: 3.5 },
  measure: { position: 'absolute', left: 0, right: 0, opacity: 0 },
  flex: { flex: 1, minWidth: 0, gap: 2 },
  badges: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  chips: { flexDirection: 'row', gap: 8, flexWrap: 'wrap' },
  activity: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 14, paddingVertical: 12, minHeight: 60 },
  well: { width: 36, height: 36, borderRadius: 12, alignItems: 'center', justifyContent: 'center' },
  bar: { flexDirection: 'row', height: 6, borderRadius: 3, overflow: 'hidden', marginTop: 10 },
  more: { paddingVertical: 12 },
  sheet: { padding: 16, gap: 14 },
  buttons: { flexDirection: 'row', gap: 10, flexWrap: 'wrap' },
  review: { gap: 10 },
  reason: { minHeight: 76, borderRadius: 14, borderWidth: StyleSheet.hairlineWidth * 2, paddingHorizontal: 14, paddingVertical: 12, textAlignVertical: 'top' },
  skeletonAvatar: { width: 88, height: 88, borderRadius: 44 },
  skeletonBadge: { width: 58, height: 22, borderRadius: 11 },
  skeletonBadgeWide: { width: 82, height: 22, borderRadius: 11 },
  skeletonAction: { flex: 1, height: 64, borderRadius: 18 },
  skeletonReport: { gap: 10 },
  skeletonCard: { flexDirection: 'row', alignItems: 'center', gap: 14, padding: 14 },
  skeletonRing: { width: 72, height: 72, borderRadius: 36 },
  skeletonResultsCard: { overflow: 'hidden' },
  skeletonResultsHead: { padding: 14, gap: 6 },
  skeletonResultRow: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 14, paddingVertical: 10, borderTopWidth: StyleSheet.hairlineWidth * 2 },
  skeletonLessonsCard: { flexDirection: 'row', alignItems: 'center', gap: 12, padding: 14 },
  skeletonBar: { height: 6, borderRadius: 3, width: '100%' },
})
