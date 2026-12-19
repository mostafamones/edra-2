import { useEffect, useRef, useState, type ReactNode } from 'react'
import { FlatList, Pressable, RefreshControl, StyleSheet, Text, View } from 'react-native'
import type { AddAttendeeModel } from '../attendees.ts'
import type { AttendanceEntry, AttendanceSheet, AttendanceStatus, LiveSession } from '../contract.ts'
import type { RosterFilter, RosterSort, SessionDetailModel, SessionRouteTarget } from '../detail.ts'
import type { ScannerModel } from '../scanner.ts'
import { AddAttendeeScreen } from './AddAttendeeScreen.tsx'
import { FinalizeReviewSheet } from './FinalizeReviewSheet.tsx'
import { officialLabel, shortTime, statusLabel } from './format.ts'
import { useMessageDialog, useModel } from './hooks.ts'
import { LateDeadlineSheet } from './LateDeadlineSheet.tsx'
import { Banner, Button, describeStudent, Loading, StudentCard, Unavailable } from './parts.tsx'
import type { MenuItem, SessionsPlatform } from './platform.ts'
import { ScannerScreen } from './ScannerScreen.tsx'
import { useRefresh } from './SessionsHomeScreen.tsx'
import { type, useColors } from './theme.ts'

const STATUSES: AttendanceStatus[] = ['unknown', 'present', 'late', 'absent', 'excused']

const FILTERS: Record<RosterFilter, string> = {
  checkedIn: 'Checked in',
  all: 'All students',
  present: 'Present',
  late: 'Late',
  absent: 'Absent',
  excused: 'Excused',
  unknown: 'Not recorded',
}
const SORTS: Record<RosterSort, string> = { recent: 'Newest first', name: 'Name A–Z' }

type Presented =
  | { kind: 'finalize' }
  | { kind: 'late' }
  | { kind: 'attendee'; model: AddAttendeeModel }
  | { kind: 'scanner'; model: ScannerModel }
  | null

/**
 * One live session's attendance. The model is created once per presentation and auto-refreshes while the
 * route is focused. Pushed onto the Sessions stack; the stack header shows the title and Finalize button.
 */
export function SessionScreen({ session, makeModel, platform, lessons, onAnnounce, onAddNote, notes }: {
  session: SessionRouteTarget
  makeModel: (session: SessionRouteTarget) => SessionDetailModel
  platform: SessionsPlatform
  /** The session's taught lessons (ended sessions opened from History); read only. */
  lessons?: ReactNode
  /** Opens the announcements composer prefilled for this session (when permitted). */
  onAnnounce?: () => void
  /** Starts a whole-class (staff-only) note about this session. */
  onAddNote?: () => void
  /** The session's note history, below the roster. */
  notes?: ReactNode
}) {
  const [created] = useState(() => makeModel(session))
  const model = useModel(created)
  const colors = useColors()
  const focused = platform.useIsFocused()
  const bottom = platform.useBottomInset()
  const [presented, present] = useState<Presented>(null)
  const close = () => present(null)

  useEffect(() => (focused ? model.refreshWhileVisible() : undefined), [focused, model])

  // One alert at a time: status problems first, then notices, then finalize results (never over the review).
  useMessageDialog(
    platform,
    model.statusError,
    (message) => {
      const pending = model.uncertainStatus
      return {
        style: 'alert',
        title: "Couldn't change attendance",
        message,
        actions: pending
          ? [
              { title: 'Retry', onPress: () => void model.retryStatus(pending) },
              { title: 'Discard', role: 'destructive', onPress: () => model.discardStatus(pending) },
            ]
          : [{ title: 'OK', role: 'cancel' }],
      }
    },
    () => (model.statusError = null),
  )
  useMessageDialog(
    platform,
    model.notice,
    (message) => ({ style: 'alert', title: 'Attendance', message, actions: [{ title: 'OK', role: 'cancel' }] }),
    () => (model.notice = null),
    model.statusError === null,
  )
  useMessageDialog(
    platform,
    model.publishMessage,
    (message) => ({ style: 'alert', title: 'Attendance', message, actions: [{ title: 'OK' }] }),
    () => (model.publishMessage = null),
    model.statusError === null && model.notice === null && presented?.kind !== 'finalize',
  )

  const confirmMarkAbsent = () => {
    model.beginAbsenceReview()
    const retrying = model.absenceCommand !== null
    platform.present({
      style: 'actionSheet',
      title: retrying ? 'Retry marking the rest absent?' : `Mark ${model.unrecordedCount} absent?`,
      message: 'Nothing is official until you finalize attendance.',
      actions: [
        { title: retrying ? 'Retry' : `Mark ${model.unrecordedCount} absent`, role: 'destructive', onPress: () => void model.markRestAbsent() },
        ...(retrying ? [{ title: 'Discard', onPress: () => model.discardAbsenceCommand() }] : []),
      ],
    })
  }

  const menu: MenuItem[] = [
    ...(model.sheet?.session.mandatory
      ? [{ key: 'absent', title: 'Mark rest absent', icon: 'hugeicons-user-x', destructive: true, disabled: !model.canMarkRestAbsent, onPress: confirmMarkAbsent }]
      : []),
    { key: 'add', title: 'Add attendee', icon: 'hugeicons-user-add-01', disabled: !model.canEdit, onPress: () => present({ kind: 'attendee', model: model.makeAttendees() }) },
    { key: 'divider', divider: true },
    { key: 'late', title: 'Set late deadline', icon: 'hugeicons-clock-01', onPress: () => present({ kind: 'late' }) },
    // Manual attendance stays; the scanner only exists for a live session the caller may check in to, once the
    // sheet confirms this academy uses student codes. Ended sessions (History) never scan.
    ...(model.sheet?.student_codes_enabled === true && model.sheet.session.state === 'live' && model.sheet.permitted_actions.check_in
      ? [{ key: 'scan', title: 'Open scanner', icon: 'hugeicons-scan', onPress: () => present({ kind: 'scanner', model: model.makeScanner() }) }]
      : []),
    ...(onAddNote ? [{ key: 'note', title: 'Add note', icon: 'hugeicons-pencil-edit-02', onPress: onAddNote }] : []),
    ...(onAnnounce
      ? [{ key: 'announce', title: 'Announce', icon: 'hugeicons-megaphone-01', onPress: onAnnounce }]
      : []),
  ]

  let content
  const { state, sheet } = model
  if (state.kind === 'loading') content = <Loading label="Loading attendance…" />
  else if (state.kind === 'failed') content = <Unavailable title="Couldn't load attendance" message={state.message} action="Retry" onAction={() => void model.load()} />
  else if (sheet) content = <Loaded model={model} sheet={sheet} platform={platform} bottom={bottom} lessons={sheet.session.state === 'live' ? null : lessons} notes={notes} />

  return (
    <View style={{ flex: 1, backgroundColor: colors.background }}>
      <platform.Header
        title={model.session.schedule_title}
        trailing={{
          title: 'Finalize attendance',
          icon: 'hugeicons-tick-02',
          role: 'confirm',
          disabled: !model.canPublish,
          onPress: () => present({ kind: 'finalize' }),
        }}
      />
      {content}
      <platform.Menu items={menu} accessibilityLabel="Menu" style={[styles.fab, { bottom: 20 + bottom }]}>
        <platform.GlassButton icon="hugeicons-more-horizontal" accessibilityLabel="Menu" prominent diameter={56} />
      </platform.Menu>

      <platform.Sheet visible={presented?.kind === 'finalize'} onDismiss={close} dismissDisabled={model.isPublishing}>
        {presented?.kind === 'finalize' && <FinalizeReviewSheet model={model} onClose={close} platform={platform} />}
      </platform.Sheet>
      <platform.Sheet visible={presented?.kind === 'late'} onDismiss={close} detent="medium">
        {presented?.kind === 'late' && <LateDeadlineSheet initialMinutes={model.lateAfterMinutes} onSave={(m) => model.setLateAfter(m)} onClose={close} platform={platform} />}
      </platform.Sheet>
      <platform.Sheet visible={presented?.kind === 'attendee'} onDismiss={close}>
        {presented?.kind === 'attendee' && <AddAttendeeScreen model={presented.model} onClose={close} platform={platform} />}
      </platform.Sheet>
      <platform.Sheet visible={presented?.kind === 'scanner'} onDismiss={close} fullScreen>
        {presented?.kind === 'scanner' && (
          <ScannerScreen
            model={presented.model}
            academyName={model.session.academy_name}
            sessionTitle={model.session.schedule_title}
            checkedIn={sheet ? `${sheet.counts.present + sheet.counts.late} of ${sheet.counts.total} checked in` : null}
            makeAttendees={(code) => model.makeAttendees(code)}
            onClose={close}
            platform={platform}
          />
        )}
      </platform.Sheet>
    </View>
  )
}

function Loaded({ model, sheet, platform, bottom, lessons, notes }: { model: SessionDetailModel; sheet: AttendanceSheet; platform: SessionsPlatform; bottom: number; lessons?: ReactNode; notes?: ReactNode }) {
  const colors = useColors()
  const refresh = useRefresh(() => model.load())
  const entries = model.visibleEntries
  return (
    <View style={{ flex: 1 }}>
      {model.isArchived ? (
        <Banner
          title="Archived · not counted"
          message="A manager archived this session. Its attendance is kept for reference, is read-only and doesn't count."
        />
      ) : sheet.session.state !== 'live' ? (
        // e.g. a retried start whose original session has ended since.
        <Banner title="Ended" message="This session has ended, so check-ins are closed." />
      ) : null}
      {model.refreshProblem && (
        <Banner
          title="Couldn't refresh"
          message={model.refreshProblem}
          footnote={model.lastRefreshed ? `Last updated ${shortTime(model.lastRefreshed)}` : undefined}
          action={<Button title="Retry" onPress={() => void model.load()} />}
        />
      )}
      <Summary model={model} sheet={sheet} />
      <View style={styles.pills}>
        <platform.PillMenu
          title={FILTERS[model.filter]}
          accessibilityLabel={`Show, ${FILTERS[model.filter]}`}
          items={(Object.keys(FILTERS) as RosterFilter[]).flatMap((filter) => [
            ...(filter === 'present' ? [{ key: 'divider', divider: true as const }] : []),
            { key: filter, title: FILTERS[filter], checked: model.filter === filter, onPress: () => model.setFilter(filter) },
          ])}
        />
        <platform.PillMenu
          title={SORTS[model.sort]}
          accessibilityLabel={`Sort, ${SORTS[model.sort]}`}
          items={(Object.keys(SORTS) as RosterSort[]).map((sort) => ({
            key: sort,
            title: SORTS[sort],
            checked: model.sort === sort,
            onPress: () => model.setSort(sort),
          }))}
        />
      </View>
      {entries.length === 0 ? (
        <View style={[styles.empty, { paddingBottom: 96 + bottom }]}>
          <Text style={[type.body, { color: colors.secondary, textAlign: 'center' }]}>{emptyMessage(model.filter, sheet.entries.length)}</Text>
          {model.filter !== 'all' && sheet.entries.length > 0 && (
            <Button title="Show all students" onPress={() => model.setFilter('all')} style={{ marginTop: 12 }} />
          )}
          {notes ? <View style={styles.emptyNotes}>{notes}</View> : null}
        </View>
      ) : (
        <FlatList
          data={entries}
          keyExtractor={(e) => e.annual_student_record_id}
          ListFooterComponent={lessons || notes ? (
            <View style={{ marginTop: 20, gap: 20 }}>
              {lessons}
              {notes}
            </View>
          ) : undefined}
          renderItem={({ item }) => <EntryRow model={model} entry={item} platform={platform} />}
          ItemSeparatorComponent={() => <View style={{ height: 12 }} />}
          // Clear of the floating menu button.
          contentContainerStyle={{ paddingHorizontal: 16, paddingBottom: 96 + bottom }}
          refreshControl={<RefreshControl {...refresh} />}
        />
      )}
    </View>
  )
}

function emptyMessage(filter: RosterFilter, rosterSize: number) {
  if (rosterSize === 0) return 'No students on this roster'
  if (filter === 'checkedIn') return 'No students checked in yet'
  if (filter === 'unknown') return 'Every student is recorded'
  return `No students marked ${FILTERS[filter]}`
}

const DOUBLE_TAP_MS = 280

/**
 * A roster row. A single tap opens the full status picker; it never writes. A double tap on a student who is not
 * recorded yet marks them Present when the sheet allows edits. Assistive technology gets the same two actions.
 */
function EntryRow({ model, entry, platform }: { model: SessionDetailModel; entry: AttendanceEntry; platform: SessionsPlatform }) {
  const saving = model.savingEntries.has(entry.annual_student_record_id)
  const editable = model.canEdit && !saving
  const quick = editable && entry.status === 'unknown'
  const pending = useRef<ReturnType<typeof setTimeout> | null>(null)
  useEffect(() => () => { if (pending.current) clearTimeout(pending.current) }, [])

  const pick = () => platform.present({
    style: 'actionSheet',
    title: entry.full_name,
    message: `Now ${statusLabel(entry.status)}`,
    actions: STATUSES.filter((status) => status !== entry.status).map((status) => ({ title: statusLabel(status), onPress: () => void model.changeStatus(status, entry) })),
  })
  const markPresent = () => void model.changeStatus('present', entry)
  const press = () => {
    if (!editable) return
    if (quick && pending.current) {
      clearTimeout(pending.current)
      pending.current = null
      return markPresent()
    }
    if (!quick) return pick()
    pending.current = setTimeout(() => {
      pending.current = null
      pick()
    }, DOUBLE_TAP_MS)
  }
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={describeStudent(entry, saving)}
      accessibilityHint={editable ? 'Opens the status choices' : undefined}
      accessibilityState={{ disabled: !editable }}
      accessibilityActions={quick ? [{ name: 'activate' }, { name: 'markPresent', label: 'Mark present' }] : [{ name: 'activate' }]}
      onAccessibilityAction={(event) => (event.nativeEvent.actionName === 'markPresent' ? markPresent() : editable && pick())}
      disabled={!editable}
      onPress={press}
      style={({ pressed }) => pressed && { opacity: 0.7 }}
    >
      <StudentCard entry={entry} saving={saving} />
    </Pressable>
  )
}

/** Draft counts by status, and whether the official (finalized) attendance matches them. */
function Summary({ model, sheet }: { model: SessionDetailModel; sheet: AttendanceSheet }) {
  const colors = useColors()
  const counts = (['present', 'late', 'absent', 'excused', 'unknown'] as const).filter((s) => sheet.counts[s] > 0)
    .map((s) => `${sheet.counts[s]} ${s === 'unknown' ? 'not recorded' : statusLabel(s).toLowerCase()}`)
  const official = officialLabel(model.official ?? 'notFinalized')
  return (
    <View style={styles.summary} accessible accessibilityLabel={`${official}. ${counts.join(', ') || 'No students'}`}>
      <Text style={[type.subheadline, { color: colors.label, fontWeight: '600' }]}>{official}</Text>
      <Text style={[type.footnote, { color: colors.secondary }]}>{counts.join(' · ') || 'No students'}</Text>
    </View>
  )
}

const styles = StyleSheet.create({
  pills: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, paddingHorizontal: 16, marginTop: 12, marginBottom: 12 },
  summary: { paddingHorizontal: 20, marginTop: 16, gap: 2 },
  empty: { flex: 1, alignItems: 'center', justifyContent: 'center' },
  emptyNotes: { alignSelf: 'stretch', paddingHorizontal: 16, marginTop: 24 },
  fab: { position: 'absolute', right: 20 },
})
