import { useEffect, useRef, useState, type ReactNode } from 'react'
import { AppState, FlatList, Platform, Pressable, RefreshControl, StyleSheet, View } from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { Card, CenterState, InlineBone, Notice, Text } from '../../../design/components.tsx'
import { useTheme } from '../../../design/theme.ts'
import { ScrollEdge, StatusBarBlur } from '../../../platform/chrome/StatusBarBlur'
import { OVERLAY_BAR_EDGE_TRIM, pageBottomEdge } from '../../../platform/chrome/scrollEdgeLayout.ts'
import type { AddAttendeeModel } from '../attendees.ts'
import type { AttendanceEntry, AttendanceSheet, AttendanceStatus } from '../contract.ts'
import type { RosterFilter, RosterSort, SessionDetailModel, SessionRouteTarget } from '../detail.ts'
import type { ScannerModel } from '../scanner.ts'
import { AddAttendeeScreen } from './AddAttendeeScreen.tsx'
import { attendanceStats, checkedInLine, countsSentence, ROSTER_FILTERS, rosterEmptyMessage, rosterStatus, statusShares, tileEdges } from './attendance.ts'
import { AttendanceSkeleton, Avatar, StatusPill, useToneColor } from './attendanceUi.tsx'
import { FinalizeReviewSheet } from './FinalizeReviewSheet.tsx'
import { officialLabel, shortTime, statusLabel } from './format.ts'
import { useMessageDialog, useModel } from './hooks.ts'
import { LateDeadlineSheet } from './LateDeadlineSheet.tsx'
import { describeStudent } from './parts.tsx'
import type { MenuItem, SessionsPlatform } from './platform.ts'
import { ScannerScreen } from './ScannerScreen.tsx'
import { useRefresh } from './SessionsHomeScreen.tsx'

const STATUSES: AttendanceStatus[] = ['unknown', 'present', 'late', 'absent', 'excused']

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
  const theme = useTheme()
  const focused = platform.useIsFocused()
  const bottom = platform.useBottomInset()
  const insets = useSafeAreaInsets()
  // iOS: the bar is transparent over the page (`overlayHeader`), and the safe area's top includes it.
  const overlayTop = Platform.OS === 'ios' ? insets.top : 0
  const [presented, present] = useState<Presented>(null)
  const close = () => present(null)

  useEffect(() => {
    if (!focused) return
    let stop: (() => void) | undefined
    const sync = (state: typeof AppState.currentState) => {
      if (state === 'active') {
        if (!stop) stop = model.refreshWhileVisible()
      } else if (stop) {
        stop()
        stop = undefined
      }
    }
    sync(AppState.currentState)
    const subscription = AppState.addEventListener('change', sync)
    return () => {
      subscription.remove()
      stop?.()
    }
  }, [focused, model])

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
  if (state.kind === 'loading') content = <View style={{ flex: 1, paddingTop: overlayTop }}><AttendanceSkeleton label="Loading attendance" /></View>
  else if (state.kind === 'failed') content = <View style={{ flex: 1, paddingTop: overlayTop }}><CenterState icon="wifi-off-01" warn title="Couldn't load attendance" detail={state.message} primary={{ title: 'Retry', onPress: () => void model.load() }} /></View>
  else if (sheet) content = <Loaded model={model} sheet={sheet} platform={platform} top={overlayTop} bottom={bottom} lessons={sheet.session.state === 'live' ? null : lessons} notes={notes} />

  return (
    <View style={{ flex: 1, backgroundColor: theme.canvas }}>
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
        {presented?.kind === 'late' && <LateDeadlineSheet sessionTitle={model.session.schedule_title} initialMinutes={model.lateAfterMinutes} onSave={(m) => model.setLateAfter(m)} onClose={close} platform={platform} />}
      </platform.Sheet>
      <platform.Sheet visible={presented?.kind === 'attendee'} onDismiss={close}>
        {presented?.kind === 'attendee' && <AddAttendeeScreen sessionTitle={model.session.schedule_title} model={presented.model} onClose={close} platform={platform} />}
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

function Loaded({ model, sheet, platform, top, bottom, lessons, notes }: { model: SessionDetailModel; sheet: AttendanceSheet; platform: SessionsPlatform; top: number; bottom: number; lessons?: ReactNode; notes?: ReactNode }) {
  const theme = useTheme()
  const refresh = useRefresh(() => model.load())
  const entries = model.visibleEntries
  const header = (
    <View style={styles.header}>
      {model.isArchived ? (
        <Notice icon="archive-02" tone="warning" title="Archived · not counted"
          detail="A manager archived this session. Its attendance is kept for reference, is read-only and doesn't count." />
      ) : sheet.session.state !== 'live' ? (
        // e.g. a retried start whose original session has ended since.
        <Notice icon="clock-01" title="Ended" detail="This session has ended, so check-ins are closed." />
      ) : null}
      {model.refreshProblem && (
        <Notice icon="wifi-off-01" tone="warning" title="Couldn't refresh"
          detail={[model.refreshProblem, model.lastRefreshed ? `Last updated ${shortTime(model.lastRefreshed)}` : null].filter(Boolean).join(' ')}
          action="Retry" onAction={() => void model.load()} />
      )}
      <Summary model={model} sheet={sheet} />
      <View style={styles.pills}>
        <platform.PillMenu
          title={ROSTER_FILTERS[model.filter]}
          accessibilityLabel={`Show, ${ROSTER_FILTERS[model.filter]}`}
          items={(Object.keys(ROSTER_FILTERS) as RosterFilter[]).flatMap((filter) => [
            ...(filter === 'present' ? [{ key: 'divider', divider: true as const }] : []),
            { key: filter, title: ROSTER_FILTERS[filter], checked: model.filter === filter, onPress: () => model.setFilter(filter) },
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
    </View>
  )
  return (
    <View style={{ flex: 1 }}>
    <FlatList
      style={{ flex: 1, backgroundColor: theme.canvas }}
      data={entries}
      keyExtractor={(e) => e.annual_student_record_id}
      ListHeaderComponent={header}
      // The empty state replaces the roster; the filters above it stay.
      ListEmptyComponent={
        <CenterState
          icon={sheet.entries.length === 0 ? 'user-group' : 'user-check-01'}
          title={rosterEmptyMessage(model.filter, sheet.entries.length)}
          secondary={model.filter !== 'all' && sheet.entries.length > 0 ? { title: 'Show all students', onPress: () => model.setFilter('all') } : undefined}
        />
      }
      ListFooterComponent={lessons || notes ? (
        <View style={styles.footer}>
          {lessons}
          {notes}
        </View>
      ) : undefined}
      renderItem={({ item, index }) => <EntryRow model={model} entry={item} platform={platform} edges={tileEdges(index, entries.length)} />}
      // Clear of the floating menu button.
      contentContainerStyle={{ paddingHorizontal: 16, paddingTop: top, paddingBottom: 96 + bottom }}
      scrollIndicatorInsets={{ top }}
      refreshControl={<RefreshControl {...refresh} progressViewOffset={top} />}
    />
    {/* The top soft edge sits under the transparent bar; a short bottom one, since the corner menu floats on its own glass. */}
    <StatusBarBlur extra={-OVERLAY_BAR_EDGE_TRIM} />
    <ScrollEdge edge="bottom" height={pageBottomEdge(bottom)} />
    </View>
  )
}

const DOUBLE_TAP_MS = 280

/**
 * A roster row. A single tap opens the full status picker; it never writes. A double tap on a student who is not
 * recorded yet marks them Present when the sheet allows edits. Assistive technology gets the same two actions.
 * Consecutive rows draw one grouped tile: `edges` says which corners this row rounds.
 */
function EntryRow({ model, entry, platform, edges }: { model: SessionDetailModel; entry: AttendanceEntry; platform: SessionsPlatform; edges: { first: boolean; last: boolean } }) {
  const theme = useTheme()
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
  const details = [entry.student_code, entry.origin === 'unexpected' ? 'Added' : null].filter(Boolean).join(' · ')
  const finalized = entry.correction_pending ? `Finalized: ${rosterStatus(entry.published_status ?? 'unknown')}` : null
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
      style={({ pressed }) => [
        styles.entry,
        { backgroundColor: pressed ? theme.fill : theme.card, borderColor: theme.border },
        edges.first && styles.entryFirst,
        edges.last && styles.entryLast,
      ]}
    >
      {!edges.first && <View style={[styles.entryHairline, { backgroundColor: theme.border }]} />}
      <Avatar name={entry.full_name} />
      <View style={styles.entryText}>
        <Text variant="title" numberOfLines={2}>{entry.full_name}</Text>
        {!!details && <Text variant="small" color={theme.muted} numberOfLines={1}>{details}</Text>}
        {finalized && <Text variant="caption" color={theme.muted} numberOfLines={1}>{finalized}</Text>}
      </View>
      {saving && <InlineBone width={16} height={16} radius={8} />}
      <StatusPill status={entry.status} />
    </Pressable>
  )
}

/**
 * The official state, checked-in headline, a bar of the roster by status and each status's count. Every status keeps
 * its place (zeros included) so the card never reflows as attendance comes in. Read as one element.
 */
function Summary({ model, sheet }: { model: SessionDetailModel; sheet: AttendanceSheet }) {
  const theme = useTheme()
  const tone = useToneColor()
  const official = officialLabel(model.official ?? 'notFinalized')
  const shares = statusShares(sheet.counts)
  return (
    <Card padded style={styles.summary}>
      <View accessible accessibilityLabel={`${official}. ${checkedInLine(sheet.counts)}. ${countsSentence(sheet.counts)}`} style={styles.summaryBody}>
        <View style={styles.summaryTop}>
          <Text variant="cardTitle" style={styles.flex} numberOfLines={2}>{official}</Text>
          <Text variant="small" color={theme.muted} style={styles.digits}>{checkedInLine(sheet.counts)}</Text>
        </View>
        <View style={[styles.bar, { backgroundColor: theme.fill }]}>
          {shares.map((s) => <View key={s.status} style={{ flex: s.share, backgroundColor: tone(s.tone) }} />)}
        </View>
        <View style={styles.stats}>
          {attendanceStats(sheet.counts).map((s) => (
            <View key={s.status} style={styles.stat}>
              <Text variant="cardTitle" color={s.count > 0 ? tone(s.tone) : theme.muted} style={styles.digits}>{String(s.count)}</Text>
              <Text variant="caption" color={theme.muted} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.75}>{s.label}</Text>
            </View>
          ))}
        </View>
      </View>
    </Card>
  )
}

const styles = StyleSheet.create({
  flex: { flex: 1, minWidth: 0 },
  digits: { fontVariant: ['tabular-nums'] },
  header: { paddingTop: 12, gap: 12, paddingBottom: 12 },
  pills: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  summary: { gap: 14 },
  summaryBody: { gap: 14 },
  summaryTop: { flexDirection: 'row', alignItems: 'baseline', gap: 12 },
  bar: { flexDirection: 'row', height: 8, borderRadius: 4, overflow: 'hidden' },
  stats: { flexDirection: 'row', gap: 4 },
  stat: { flex: 1, minWidth: 0, alignItems: 'center', gap: 1 },
  entry: { flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 64, paddingHorizontal: 16, paddingVertical: 12, borderLeftWidth: StyleSheet.hairlineWidth * 2, borderRightWidth: StyleSheet.hairlineWidth * 2 },
  entryFirst: { borderTopWidth: StyleSheet.hairlineWidth * 2, borderTopLeftRadius: 20, borderTopRightRadius: 20 },
  entryLast: { borderBottomWidth: StyleSheet.hairlineWidth * 2, borderBottomLeftRadius: 20, borderBottomRightRadius: 20 },
  entryHairline: { position: 'absolute', top: 0, left: 0, right: 0, height: StyleSheet.hairlineWidth },
  entryText: { flex: 1, minWidth: 0, gap: 2 },
  footer: { marginTop: 8, gap: 20 },
  fab: { position: 'absolute', right: 20 },
})
