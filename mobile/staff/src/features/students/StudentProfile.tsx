import { useEffect, useRef, useState, type ReactNode } from 'react'
import { ActivityIndicator, Pressable, RefreshControl, ScrollView, Share, StyleSheet, TextInput, View } from 'react-native'
import { Card, Notice, PrimaryButton, Rise, SecondaryButton, Text } from '../../design/components.tsx'
import { useTheme } from '../../design/theme.ts'
import { type } from '../../design/type.ts'
import { clipboardAvailable, copySensitive } from '../../platform/services/clipboard.ts'
import { FeatureIcon } from '../../platform/chrome/FeatureIcon.tsx'
import type { AcademyContext } from '../sessions/port.ts'
import { useModel } from '../sessions/screens/hooks.ts'
import type { HeaderProps, SessionsPlatform } from '../sessions/screens/platform.ts'
import { useRefresh } from '../sessions/screens/SessionsHomeScreen.tsx'
import type { TeachingDeps } from '../teaching/models.ts'
import { Empty, Pending, SectionTitle } from '../teaching/ui.tsx'
import type { ParentReport, ReportLink, StudentRecord } from './contract.ts'
import { studentEvents } from './events.ts'
import { dayTime, shortDay } from './format.ts'
import { AssessmentsPage } from './Assessments.tsx'
import { LearningAccessPage, LessonAccessPageView } from './LearningAccess.tsx'
import { StudentCommands, StudentProfileModel } from './models.ts'
import type { StudentRef } from './navigation.ts'
import { activityRows, domesticPhone, type StudentAssessmentLink, formatScore, identityLine, onlineAccess, PARTICIPATION, placementLine, STATUS_LABEL, yearLabel, yearStats } from './present.ts'
import { ActionLine, Badge, Chip, Field, Group, Initials, useTone, type Tone } from './ui.tsx'
import type { NormalizedRecord } from '../records/contract.ts'
import type { NoteDeps } from '../notes/contract.ts'
import { NoteHistorySection } from '../notes/NoteHistory.tsx'

const ABSENT = '—'

type Platform = Pick<SessionsPlatform, 'Header' | 'Sheet' | 'present' | 'useBottomInset'>

export type ProfileSheet =
  | { page: 'details' }
  | { page: 'manage' }
  | { page: 'report'; back?: ProfileSheet }
  | { page: 'preview'; back: ProfileSheet }
  | { page: 'learning'; back?: ProfileSheet }
  | { page: 'lesson'; lessonId: string; title: string; back: ProfileSheet }
  | { page: 'assessments' }

/**
 * profile.html: the staff profile, presented from the parent-facing report (latest activity, this year's
 * attendance, results and learning) under the record's identity. Details (compact.html), Learning access
 * (access.html), the parent report (wa-back.html) and Manage (manage.html) open in one sheet with nested back.
 * Permission hints come from the record; every command is rechecked by the server. Results and the assessment
 * history open the exam or assignment through `onOpenAssessment`, after the sheet has closed; the parent report
 * preview never navigates.
 */
export function StudentProfile({ context, deps, student, timeZone, onEdit, onOpenAssessment, notes, platform }: {
  context: AcademyContext
  deps: TeachingDeps
  student: StudentRef
  timeZone: string | null
  /** Opens the record form (details or placement). */
  onEdit: (recordId: string) => void
  /** Opens one of this student's assessments in its workspace (the app checks the academy and unsaved work). */
  onOpenAssessment?: (assessment: StudentAssessmentLink, recordId: string) => void
  /** Staff academic notes: the student's note history and Add note (never in the parent report preview). */
  notes?: Readonly<{ deps: NoteDeps; platform: Pick<SessionsPlatform, 'Icon'>; onAdd: (student: StudentRef) => void; onOpenRecord?: (record: NormalizedRecord) => void }>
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
  const [sheet, setSheetState] = useState<ProfileSheet | null>(null)
  // Navigation waits for the sheet to finish closing, so another tab never opens under a presented sheet.
  const afterSheet = useRef<(() => void) | null>(null)
  const setSheet = (next: ProfileSheet | null) => {
    if (next) afterSheet.current = null
    setSheetState(next)
  }
  const sheetDismissed = () => {
    setSheetState(null)
    const pending = afterSheet.current
    afterSheet.current = null
    pending?.()
  }
  const record = model.record.value
  const report = model.report.value
  const name = record?.full_name ?? student.name

  if (!record) {
    return (
      <View style={{ flex: 1, backgroundColor: theme.canvas }}>
        <platform.Header title="Student profile" />
        {model.record.state.kind === 'failed' ? <Empty text={model.record.state.message} action="Retry" onAction={() => void model.load()} /> : <Pending label="Loading student" />}
      </View>
    )
  }

  const recordId = record.id
  const openAssessment = onOpenAssessment ? (assessment: StudentAssessmentLink) => {
    if (!sheet) return onOpenAssessment(assessment, recordId)
    afterSheet.current = () => onOpenAssessment(assessment, recordId)
    setSheetState(null)
  } : undefined
  const readOnly = record.academic_year.closed ? 'Closed academic year · read-only' : null
  return (
    <View style={{ flex: 1, backgroundColor: theme.canvas }}>
      <platform.Header title="Student profile" trailing={{ title: 'Manage student', icon: 'hugeicons-more-horizontal', onPress: () => setSheet({ page: 'manage' }) }} />
      <ScrollView contentContainerStyle={[styles.content, { paddingBottom: bottom + 24 }]} refreshControl={<RefreshControl {...refresh} />}>
        <View style={styles.identity} accessible accessibilityRole="header" accessibilityLabel={[name, placementLine(record), identityLine(record)].join(', ')}>
          <Initials name={name} size={64} />
          <View style={styles.flex}>
            <OneLineName name={name} />
            <Text variant="callout" color={theme.muted} numberOfLines={1}>{`${record.level_name} · ${PARTICIPATION[record.participation_type]}`}</Text>
          </View>
        </View>
        {(record.archived_at || readOnly) && (
          <View style={styles.badges}>
            {record.archived_at && <Badge text="Archived" tone="muted" />}
            {readOnly && <Badge text={readOnly} tone="muted" />}
          </View>
        )}
        <View style={styles.chips}>
          <Chip title="Details" icon="user-group" onPress={() => setSheet({ page: 'details' })} />
          <Chip title="Learning" icon="book-open-01" onPress={() => setSheet({ page: 'learning' })} />
          <Chip title="Report" icon="file-edit" onPress={() => setSheet({ page: 'report' })} />
          {notes && <Chip title="Add note" icon="pencil-edit-02" onPress={() => notes.onAdd({ id: recordId, name })} />}
        </View>
        {model.record.state.kind === 'failed' && <Notice icon="wifi-off-01" title="Couldn't refresh this student" detail={model.record.state.message} action="Retry" onAction={() => void model.load()} />}
        {report ? <ReportBody report={report} model={model} timeZone={timeZone} tone={tone} onAssessments={() => setSheet({ page: 'assessments' })} onOpen={openAssessment} />
          : model.report.state.kind === 'failed'
            ? <Notice icon="cloud-off" title="Couldn't load attendance and results" detail={model.report.state.message} action="Retry" onAction={() => void model.load()} />
            : <Pending label="Loading activity" />}
        {notes && (
          <Rise index={5}>
            <NoteHistorySection key={recordId} deps={notes.deps} source={{ kind: 'student', id: recordId }} platform={notes.platform} onOpenRecord={notes.onOpenRecord} />
          </Rise>
        )}
      </ScrollView>
      <platform.Sheet visible={!!sheet} onDismiss={sheetDismissed}>
        {sheet && <SheetPage sheet={sheet} setSheet={setSheet} context={context} deps={deps} record={record} report={report} reportState={model.report.state} onReload={() => void model.load()} timeZone={timeZone} onEdit={onEdit} onOpenAssessment={openAssessment} platform={platform} />}
      </platform.Sheet>
    </View>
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
 * The year's report. Only on the profile (never the parent preview, which shows what a parent sees) does it open the
 * full staff assessment history and each result's exam or assignment.
 */
function ReportBody({ report, model, timeZone, tone, onAssessments, onOpen }: {
  report: ParentReport; model?: StudentProfileModel; timeZone: string | null; tone: (t: Tone) => string; onAssessments?: () => void
  onOpen?: (assessment: StudentAssessmentLink) => void
}) {
  const theme = useTheme()
  const rows = activityRows(report.latest, (d) => shortDay(d, timeZone))
  const stats = yearStats(report)
  const history = [...(report.attendance?.history ?? []), ...(model?.olderAttendance ?? [])]
  return (
    <>
      <Rise index={0}>
        <SectionTitle title="Latest activity" />
        {rows.length ? (
          <Group>
            {rows.map((row) => (
              <View key={row.key} style={styles.activity} accessible accessibilityLabel={[row.title, row.detail, row.figure].join(', ')}>
                <View style={[styles.well, { backgroundColor: theme.soft }]}><FeatureIcon name={row.icon} size={20} color={theme.accentText} /></View>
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
      <Rise index={1}>
        <SectionTitle title="This year" detail={yearLabel(report.year.start_year)} />
        <View style={styles.stats}>
          <Stat label="Attendance" value={stats.attendance ? `${stats.attendance.rate}%` : ABSENT}
            detail={stats.attendance ? `${stats.attendance.attended} of ${stats.attendance.counted} sessions` : 'No counted sessions'}>
            {report.attendance && stats.attendance ? <AttendanceBar present={report.attendance.present} late={report.attendance.late} absent={report.attendance.absent} /> : null}
          </Stat>
          <Stat label="Results" value={stats.results ? `${stats.results.average}%` : ABSENT}
            detail={stats.results ? `Average of ${stats.results.count}` : 'No announced results'} />
        </View>
        <Stat label="Learning" value={`${stats.learning.completed} / ${stats.learning.total}`} detail="Lessons completed" />
      </Rise>
      {history.length > 0 && (
        <Rise index={2}>
          <SectionTitle title="Attendance" />
          <Group>
            {history.map((row) => (
              <View key={row.session_id} style={styles.activity} accessible accessibilityLabel={[row.title, dayTime(row.started_at, timeZone), STATUS_LABEL[row.status], row.recovered ? 'Replacement' : null].filter(Boolean).join(', ')}>
                <View style={styles.flex}>
                  <Text variant="title" numberOfLines={2}>{row.title}</Text>
                  <Text variant="small" color={theme.muted}>{[dayTime(row.started_at, timeZone), row.recovered ? 'Replacement' : null, row.mandatory ? null : 'Optional'].filter(Boolean).join(' · ')}</Text>
                </View>
                <Text variant="callout" color={tone(row.status === 'present' ? 'good' : row.status === 'late' ? 'warn' : row.status === 'absent' ? 'bad' : 'muted')}>{STATUS_LABEL[row.status]}</Text>
              </View>
            ))}
          </Group>
          {model && (model.attendanceLoading ? <ActivityIndicator style={styles.more} />
            : model.attendanceError ? <Notice icon="cloud-off" title="Couldn't load older sessions" detail={model.attendanceError} action="Retry" onAction={() => void model.loadOlderAttendance()} />
              : !model.attendanceDone && <SecondaryButton title="Show older sessions" onPress={() => void model.loadOlderAttendance()} />)}
        </Rise>
      )}
      {report.results.length > 0 && (
        <Rise index={3}>
          <SectionTitle title="Results" detail={String(report.results.length)} />
          <Group>
            {report.results.map((r) => (
              <Pressable key={`${r.type}:${r.id}`} accessibilityRole={onOpen ? 'button' : undefined}
                onPress={onOpen ? () => onOpen({ kind: r.type, id: r.id, title: r.title }) : undefined}
                style={({ pressed }) => [styles.activity, pressed && onOpen && { backgroundColor: theme.fill }]}
                accessibilityLabel={[r.title, r.type === 'exam' ? 'Exam' : 'Assignment', `${r.score} of ${r.max_score}`, r.corrected ? 'Corrected' : null].filter(Boolean).join(', ')}>
                <View style={[styles.well, { backgroundColor: theme.soft }]}><FeatureIcon name={r.type === 'exam' ? 'graduation-cap' : 'file-edit'} size={20} color={theme.accentText} /></View>
                <View style={styles.flex}>
                  <Text variant="title" numberOfLines={2}>{r.title}</Text>
                  <Text variant="small" color={theme.muted}>{[shortDay(r.announced_at, timeZone), r.type === 'exam' ? 'Exam' : 'Assignment', r.corrected ? 'Corrected' : null].filter(Boolean).join(' · ')}</Text>
                </View>
                <Text variant="callout" color={tone(r.percent >= 50 ? 'good' : 'bad')}>{`${formatScore(r.score)} / ${formatScore(r.max_score)}`}</Text>
                {onOpen && <FeatureIcon name="chevron-right" size={16} color={theme.muted} />}
              </Pressable>
            ))}
          </Group>
        </Rise>
      )}
      {onAssessments && (
        <Rise index={4}>
          <SecondaryButton title="All assessments" onPress={onAssessments} />
        </Rise>
      )}
    </>
  )
}

function Stat({ label, value, detail, children }: { label: string; value: string; detail: string; children?: ReactNode }) {
  const theme = useTheme()
  return (
    <Card padded style={styles.stat}>
      <View accessible accessibilityLabel={`${label}, ${value}, ${detail}`}>
        <Text variant="callout" color={theme.muted}>{label}</Text>
        {/* An absent figure reads muted, as the history's "Not marked" and "Not announced". */}
        <Text variant="number" color={value === ABSENT ? theme.muted : theme.text}>{value}</Text>
        <Text variant="small" color={theme.muted}>{detail}</Text>
      </View>
      {children}
    </Card>
  )
}

function AttendanceBar({ present, late, absent }: { present: number; late: number; absent: number }) {
  const theme = useTheme()
  const tone = useTone()
  const total = present + late + absent
  if (!total) return null
  return (
    <View style={[styles.bar, { backgroundColor: theme.fill }]} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
      <View style={{ flex: present, backgroundColor: theme.accent }} />
      <View style={{ flex: late, backgroundColor: tone('warn') }} />
      <View style={{ flex: absent, backgroundColor: theme.danger }} />
    </View>
  )
}

function SheetPage({ sheet, setSheet, context, deps, record, report, reportState, onReload, timeZone, onEdit, onOpenAssessment, platform }: {
  sheet: ProfileSheet; setSheet: (sheet: ProfileSheet | null) => void; context: AcademyContext; deps: TeachingDeps; record: StudentRecord
  report: ParentReport | null; reportState: StudentProfileModel['report']['state']; onReload: () => void; timeZone: string | null; onEdit: (recordId: string) => void
  onOpenAssessment?: (assessment: StudentAssessmentLink) => void; platform: Platform
}) {
  const close = () => setSheet(null)
  const back = 'back' in sheet && sheet.back ? sheet.back : null
  const leading = back ? { title: 'Back', icon: 'chevron-left', onPress: () => setSheet(back) } : { title: 'Close', role: 'cancel' as const, onPress: close }
  const trailing = back ? { title: 'Close', icon: 'hugeicons-cancel-01', onPress: close } : undefined
  switch (sheet.page) {
    case 'details':
      return <DetailsPage record={record} leading={leading} platform={platform} onEdit={() => { close(); onEdit(record.id) }} />
    case 'manage':
      return <ManagePage context={context} deps={deps} record={record} leading={leading} platform={platform} timeZone={timeZone}
        open={(page) => setSheet({ ...page, back: sheet } as ProfileSheet)} />
    case 'report':
      return <ReportPage context={context} deps={deps} record={record} leading={leading} trailing={trailing} timeZone={timeZone} platform={platform}
        onPreview={() => setSheet({ page: 'preview', back: sheet })} />
    case 'preview':
      return <PreviewPage report={report} reportState={reportState} onReload={onReload} record={record} leading={leading} trailing={trailing} timeZone={timeZone} platform={platform} />
    case 'learning':
      return <LearningAccessPage context={context} deps={deps} record={record} leading={leading} trailing={trailing} timeZone={timeZone} platform={platform}
        onOpen={(lesson) => setSheet({ page: 'lesson', lessonId: lesson.id, title: lesson.title, back: sheet })} />
    case 'assessments':
      return <AssessmentsPage context={context} deps={deps} record={record} leading={leading} trailing={trailing} platform={platform} onOpen={onOpenAssessment} />
    case 'lesson':
      return <LessonAccessPageView context={context} deps={deps} record={record} lessonId={sheet.lessonId} title={sheet.title} leading={leading} trailing={trailing} timeZone={timeZone} platform={platform} />
  }
}

type BarItemProps = HeaderProps['leading']

function DetailsPage({ record, leading, platform, onEdit }: { record: StudentRecord; leading: BarItemProps; platform: Platform; onEdit: () => void }) {
  const theme = useTheme()
  const editable = !record.archived_at && !record.academic_year.closed
  return (
    <View style={{ flex: 1, backgroundColor: theme.canvas }}>
      <platform.Header title="Student details" leading={leading} />
      <ScrollView contentContainerStyle={styles.sheet}>
        <Group>
          <Field label="Name" value={record.full_name} />
          {record.student_codes.enabled && <Field label="Code" value={record.student_codes.code ?? 'None'} />}
          <Field label="Program" value={[record.level_name, record.track_name].filter(Boolean).join(' · ')} />
          {record.group_name && <Field label="Group" value={record.group_name} />}
          <Field label="Participation" value={PARTICIPATION[record.participation_type]} />
        </Group>
        <Group>
          <Field label="Student mobile" value={domesticPhone(record.student_phone)} />
          <Field label="Parent mobile" value={domesticPhone(record.parent_phone)} />
          <Field label="Academic year" value={yearLabel(record.academic_year.start_year)} />
        </Group>
        {editable && record.actions.edit_contact && (
          <View style={styles.buttons}>
            <View style={styles.flex}><PrimaryButton title="Edit details" onPress={onEdit} /></View>
            {record.actions.edit_placement && <View style={styles.flex}><SecondaryButton title="Change placement" onPress={onEdit} /></View>}
          </View>
        )}
      </ScrollView>
    </View>
  )
}

function ManagePage({ context, deps, record, leading, platform, timeZone, open }: {
  context: AcademyContext; deps: TeachingDeps; record: StudentRecord; leading: BarItemProps; platform: Platform; timeZone: string | null
  open: (page: { page: 'report' } | { page: 'learning' }) => void
}) {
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
    const outcome = await commands.setSuspended({ id: record.id, revision: record.suspension_revision }, !suspended, reason.trim() || null)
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
          const outcome = await commands.setArchived(record.academic_year.id, { id: record.id, version: record.version }, !archived)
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
      <ScrollView contentContainerStyle={styles.sheet}>
        {message && <Notice icon="alert-02" tone="warning" title={message} />}
        {commands.busy && <ActivityIndicator accessibilityLabel="Saving" />}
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
      <ScrollView contentContainerStyle={styles.sheet}>
        <Text variant="callout" color={theme.muted}>{`${record.full_name} · ${yearLabel(record.academic_year.start_year)}`}</Text>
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
            : <Pending label="Loading report" />}
      </ScrollView>
    </View>
  )
}

const styles = StyleSheet.create({
  content: { paddingHorizontal: 16, paddingTop: 16, gap: 12 },
  identity: { flexDirection: 'row', alignItems: 'center', gap: 16 },
  name: { fontSize: 24, lineHeight: 30, includeFontPadding: false },
  measure: { position: 'absolute', left: 0, right: 0, opacity: 0 },
  flex: { flex: 1, minWidth: 0, gap: 2 },
  badges: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  chips: { flexDirection: 'row', gap: 8, flexWrap: 'wrap' },
  activity: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 14, paddingVertical: 12, minHeight: 60 },
  well: { width: 36, height: 36, borderRadius: 12, alignItems: 'center', justifyContent: 'center' },
  stats: { flexDirection: 'row', gap: 10, marginBottom: 10, flexWrap: 'wrap' },
  stat: { flexGrow: 1, flexBasis: 150, gap: 2 },
  bar: { flexDirection: 'row', height: 6, borderRadius: 3, overflow: 'hidden', marginTop: 10 },
  more: { paddingVertical: 12 },
  sheet: { padding: 16, gap: 14 },
  buttons: { flexDirection: 'row', gap: 10, flexWrap: 'wrap' },
  review: { gap: 10 },
  reason: { minHeight: 76, borderRadius: 14, borderWidth: StyleSheet.hairlineWidth * 2, paddingHorizontal: 14, paddingVertical: 12, textAlignVertical: 'top' },
})
