import { useEffect, useRef, useState, type ReactNode } from 'react'
import { AppState, Pressable, RefreshControl, ScrollView, StyleSheet, View, type TextStyle } from 'react-native'
import type { AcademyContext } from '../../core/ownership.ts'
import { useThemeColors } from '../../design/colors.ts'
import { Bone, BoneLine, Card, CenterState, InlineBone, Notice, Text } from '../../design/components.tsx'
import { DIVIDER } from '../../design/divider.ts'
import { SheetIdentity } from '../../design/SheetIdentity.tsx'
import { useTheme } from '../../design/theme.ts'
import { FilterChip } from '../../platform/chrome/Controls'
import { FeatureIcon } from '../../platform/chrome/FeatureIcon.tsx'
import { ScrollEdge } from '../../platform/chrome/StatusBarBlur'
import { SHEET_TOP_EDGE } from '../../platform/chrome/scrollEdgeLayout.ts'
import { useModel as useCorrections } from '../sessions/screens/hooks.ts'
import { Initials } from '../students/ui.tsx'
import type { StudentWork } from './api.ts'
import type { AssignmentsModel } from './assignments.ts'
import { CorrectionsSheet } from './CorrectionsSheet.tsx'
import { MarkingSheet, type NoteSheetRenderer } from './MarkingSheet.tsx'
import { systemAlert, type AssessmentPlatform, type BarItem, type Pane } from './platform.ts'
import { ScanPane } from './ScanPane.tsx'
import { displayScore } from './score.ts'
import type { DetailTone, WorkspaceDetails, WorkspaceSurface } from './surface.ts'
import { MenuPill, useModel, useRefresh } from './ui.tsx'
import {
  SEARCH_PROMPT,
  announceDone,
  announceStatus,
  countLabel,
  rejection,
  showsAnnounceSheet,
  statusTone,
  studentRowLabel,
  studentsEmptyTitle,
  tabAction,
  workspaceTabs,
  type Tone,
} from './views.ts'
import { FILTERS, SORTS, WorkspaceModel, workspacePrefetch, type AssignmentRouteSummary } from './workspace.ts'

const digits: TextStyle = { fontVariant: ['tabular-nums'] }

type Props = {
  summary: AssignmentRouteSummary; context: AcademyContext; parent: AssignmentsModel; platform: AssessmentPlatform; onClose: () => void
  /** Academic notes from the marking sheet: the student with this assignment attached. */
  noteSheet?: NoteSheetRenderer
}

/** One assignment (WorkspaceView.swift): the shared assessment workspace over the assignment API. */
export function WorkspaceScreen({ summary, context, parent, platform, onClose, noteSheet }: Props) {
  // A workspace read ahead (from a student profile) opens on its data and its read in flight.
  const [{ model, prefetched }] = useState(() => {
    const ready = workspacePrefetch(parent).take(summary.id, context)
    return { model: ready ?? new WorkspaceModel(summary, context, parent), prefetched: !!ready }
  })
  // A student named by a record or profile opens on their marking sheet once the roster arrives.
  useEffect(() => model.focus(summary.focusRecordId), [model, summary.focusRecordId])
  return <WorkspaceView model={model} prefetched={prefetched} platform={platform} onClose={onClose} noteSheet={noteSheet} />
}

/**
 * One assessment, assignment or exam: compact assessment summary above server-backed students with filters,
 * search, Scan, marking entry points and announcement. Managers open the Answer key for key corrections and
 * exclusions once work has begun; authoring stays on the web.
 */
export function WorkspaceView({ model, prefetched = false, platform, onClose, noteSheet }: {
  model: WorkspaceSurface
  /** A read already in flight is kept the first time. */
  prefetched?: boolean
  platform: AssessmentPlatform; onClose: () => void; noteSheet?: NoteSheetRenderer
}) {
  const theme = useTheme()
  const inFlight = useRef(prefetched)
  useModel(model)
  // The answer key's own changes (sending, unconfirmed) drive its sheet's dismissal guard, so subscribe here too.
  const corrections = useCorrections(model.corrections)
  const [searchText, setSearchText] = useState('')
  const [pane, setPane] = useState<Pane>('students')
  const [correcting, setCorrecting] = useState(false)

  // Loaded once; returning from another tab keeps the list, its paging and any selection. Closing cancels.
  useEffect(() => {
    // A prefetched read already in flight is kept the first time; a later run (after cancel) reads again.
    if (model.state.status !== 'loaded' && !inFlight.current) void model.load()
    inFlight.current = false
    return () => model.cancel()
  }, [model])
  // Search runs on the server across every student; debounce typing.
  useEffect(() => {
    const timer = setTimeout(() => void model.setSearch(searchText), 300)
    return () => clearTimeout(timer)
  }, [model, searchText])
  useEffect(() => {
    const sub = AppState.addEventListener('change', (state) => {
      if (state === 'active') void model.resumed()
    })
    return () => sub.remove()
  }, [model])

  const lookupError = pane === 'scan' ? null : model.lookupError
  useEffect(() => {
    if (lookupError !== null) systemAlert('Code not accepted', lookupError, () => model.dismissLookupError())
  }, [model, lookupError])
  const notice = model.notice
  useEffect(() => {
    if (notice !== null) systemAlert(notice, undefined, () => model.dismissNotice())
  }, [model, notice])

  const select = (next: Pane) => {
    if (tabAction(next, model.isSelecting) === 'review') return void model.reviewSelection()
    // Leaving search shows every student again.
    if (next !== 'search') setSearchText('')
    setPane(next)
  }

  const sending = model.announcement?.state.status === 'sending'
  const title = model.title
  // No action bar while selecting; a close button replaces Back so the mode can be left.
  const leading: BarItem = model.isSelecting
    ? { kind: 'icon', icon: 'cancel-01', label: 'Cancel selection', disabled: sending, onPress: () => model.setSelecting(false) }
    : { kind: 'icon', icon: 'chevron-left', label: 'Back', onPress: onClose }
  // Without a search tab there is nothing to turn into the confirm button.
  const trailing: BarItem | null =
    !model.isSelecting
      ? (model.corrections ? { kind: 'text', title: 'Answer key', onPress: () => setCorrecting(true) } : null)
      : platform.hasSearchTab
        ? null
        : sending
          ? { kind: 'progress' }
          : { kind: 'text', title: `Announce ${model.selection.size}`, onPress: () => void model.reviewSelection(), disabled: model.selection.size === 0 }
  const page = (content: ReactNode, search = false) => (
    <platform.NavigationBar title={title} leading={leading} trailing={trailing} search={search ? { text: searchText, onChange: setSearchText, prompt: SEARCH_PROMPT } : null}>
      {content}
    </platform.NavigationBar>
  )

  // The sheet's swipe-to-dismiss guard follows the draft.
  const marking = useModel(model.marking)
  const announcement = model.announcement
  // Swipe and Android Back never close over a sending or unconfirmed correction; the sheet's own Close offers the
  // explicit exit (Retry, Close without confirming, Keep open), which settles the model before calling this.
  const closeCorrections = () => {
    if (corrections?.locked) return
    corrections?.select(null)
    setCorrecting(false)
  }
  const closeMarking = () => {
    if (marking !== null && !marking.canDismiss) return
    model.closeMarking()
  }
  return (
    <>
      {model.state.status === 'loading' ? (
        page(<View style={[styles.page, { backgroundColor: theme.canvas }]}><WorkspaceSkeleton /></View>)
      ) : model.state.status === 'failed' ? (
        page(
          <View style={[styles.page, styles.centerFill, { backgroundColor: theme.canvas }]}>
            <CenterState icon="wifi-off-01" warn title="Couldn't load this assessment" detail={model.state.message} primary={{ title: 'Retry', onPress: () => void model.load() }} />
          </View>,
        )
      ) : (
        <platform.Tabs
          tabs={workspaceTabs(model.scanAvailable, model.isSelecting, platform.hasSearchTab)}
          selected={pane}
          onSelect={select}
          searchText={searchText}
          onSearchText={setSearchText}
          searchPrompt={SEARCH_PROMPT}
          render={(p) =>
            p === 'scan' && model.scanAvailable ? page(<ScanPane model={model} platform={platform} />) : page(<StudentsPage model={model} platform={platform} />, p === 'students' && !platform.hasSearchTab)
          }
        />
      )}
      <platform.Sheet visible={marking !== null} presentation="sheet" dismissDisabled={marking !== null && !marking.canDismiss} onDismiss={closeMarking}>
        {marking && <MarkingSheet key={marking.student.id} model={marking} platform={platform} onClose={() => model.closeMarking()} assessmentTitle={model.title}
          noteSheet={noteSheet} noteRecord={model.noteRecord} />}
      </platform.Sheet>
      <platform.Sheet
        visible={showsAnnounceSheet(announcement)}
        presentation="sheet"
        dismissDisabled={announcement?.state.status === 'sending'}
        onDismiss={() => model.closeAnnouncement()}
      >
        {announcement && <AnnounceSheet model={model} platform={platform} />}
      </platform.Sheet>
      <platform.Sheet visible={correcting && corrections !== null} presentation="sheet" dismissDisabled={!!corrections?.locked} onDismiss={closeCorrections}>
        {correcting && corrections && <CorrectionsSheet model={corrections} platform={platform} assessmentTitle={model.title} onClose={closeCorrections} />}
      </platform.Sheet>
    </>
  )
}

function useDetailTone() {
  const theme = useTheme()
  const colors = useThemeColors()
  return (tone: DetailTone = 'neutral'): string => {
    switch (tone) {
      case 'good': return theme.accentText
      case 'info': return colors.blue
      case 'warn': return colors.orange
      case 'bad': return theme.danger
      default: return theme.muted
    }
  }
}

function useRowStatusTone() {
  const theme = useTheme()
  const colors = useThemeColors()
  return (tone: Tone): string => (tone === 'green' ? theme.accentText : tone === 'orange' ? colors.orange : theme.muted)
}

/** Small scannable summary of the assessment shown at the top before the students. */
function AssessmentDetailsCard({ details }: { details: WorkspaceDetails }) {
  const theme = useTheme()
  const toneColor = useDetailTone()
  const kindLabel = details.kind === 'assignment' ? 'Assignment' : 'Exam'
  const progress = details.progress
  const covered = progress ? progress.segments.reduce((sum, s) => sum + s.share, 0) : 0
  const remaining = Math.max(0, 1 - covered)
  const summaryLabel = [
    kindLabel,
    details.status.label,
    ...details.meta.map((m) => m.text),
    progress?.label,
    ...details.stats.map((s) => `${s.label} ${s.value}`),
  ].filter(Boolean).join(', ')

  return (
    <Card padded style={styles.detailsCard}>
      <View accessible accessibilityLabel={summaryLabel} style={styles.detailsBody}>
        <View style={styles.detailsTop}>
          <View style={[styles.typeTile, { backgroundColor: theme.fill }]} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
            <FeatureIcon name={details.kind === 'assignment' ? 'assignments' : 'file-01'} size={19} color={theme.muted} />
          </View>
          <View style={styles.detailsIdentity}>
            <Text variant="title" numberOfLines={1}>{kindLabel}</Text>
            {details.meta.length > 0 && (
              <View style={styles.metaLine}>
                {details.meta.map((item, i) => (
                  <View key={item.text} style={styles.metaItem}>
                    {i > 0 && <Text variant="small" color={theme.muted}>·</Text>}
                    <Text variant="small" color={toneColor(item.tone)} numberOfLines={1}>{item.text}</Text>
                  </View>
                ))}
              </View>
            )}
          </View>
          <DetailBadge text={details.status.label} tone={details.status.tone} />
        </View>
        {progress && (
          <View style={styles.progressBlock}>
            <Text variant="caption" color={theme.muted} style={digits} numberOfLines={1}>{progress.label}</Text>
            <View style={[styles.progressBar, { backgroundColor: theme.fill }]}>
              {progress.segments.map((segment) => (
                <View key={segment.key} style={{ flex: segment.share, backgroundColor: toneColor(segment.tone) }} />
              ))}
              {remaining > 0 && <View style={{ flex: remaining }} />}
            </View>
          </View>
        )}
        {details.stats.length > 0 && (
          <>
            <View style={[styles.hairline, { backgroundColor: theme.border }]} />
            <View style={styles.stats}>
              {details.stats.map((stat, i) => (
                <View key={stat.label} style={styles.statColumn}>
                  {i > 0 && <View style={[styles.statDivider, { backgroundColor: theme.border }]} />}
                  <View style={styles.stat}>
                    <Text variant="cardTitle" color={stat.tone ? toneColor(stat.tone) : theme.text} style={digits} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.8}>
                      {stat.value}
                    </Text>
                    <Text variant="caption" color={theme.muted} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.75}>
                      {stat.label}
                    </Text>
                  </View>
                </View>
              ))}
            </View>
          </>
        )}
      </View>
    </Card>
  )
}

function DetailBadge({ text, tone }: { text: string; tone: DetailTone }) {
  const theme = useTheme()
  const color = useDetailTone()(tone)
  const neutral = tone === 'neutral'
  return (
    <View style={[styles.pill, neutral && { backgroundColor: theme.fill }]}>
      {!neutral && <View style={[StyleSheet.absoluteFill, { backgroundColor: color, opacity: 0.14 }]} />}
      <Text variant="label" color={color} numberOfLines={1} style={styles.strong}>{text}</Text>
    </View>
  )
}

function StatusPill({ text, tone }: { text: string; tone: Tone }) {
  const theme = useTheme()
  const color = useRowStatusTone()(tone)
  const neutral = tone === 'secondary'
  return (
    <View style={[styles.rowPill, neutral && { backgroundColor: theme.fill }]}>
      {!neutral && <View style={[StyleSheet.absoluteFill, { backgroundColor: color, opacity: 0.14 }]} />}
      <Text variant="label" color={color} numberOfLines={1} style={styles.strong}>{text}</Text>
    </View>
  )
}

function ScoreValue({ total, max, variant = 'callout' }: { total: string | null | undefined; max: string | null | undefined; variant?: 'callout' | 'title' }) {
  const theme = useTheme()
  return (
    <Text variant={variant} style={digits}>
      <Text variant={variant} style={[digits, styles.strong]}>{displayScore(total)}</Text>
      <Text variant={variant} color={theme.muted} style={digits}>{` / ${displayScore(max)}`}</Text>
    </Text>
  )
}

function StudentsPage({ model, platform }: { model: WorkspaceSurface; platform: AssessmentPlatform }) {
  const theme = useTheme()
  const [refreshing, onRefresh] = useRefresh(() => model.reloadStudents())
  const status = model.accessStatus
  const { listState, students } = model

  let listContent: ReactNode
  if (listState.status === 'loading' && students.length === 0) {
    listContent = <StudentsCardSkeleton />
  } else if (listState.status === 'failed') {
    listContent = (
      <CenterState icon="wifi-off-01" warn title="Couldn't load students" detail={listState.message} primary={{ title: 'Retry', onPress: () => void model.reloadStudents() }} />
    )
  } else if (students.length === 0) {
    listContent = (
      <CenterState
        icon="users"
        title={studentsEmptyTitle(model.search, model.filter)}
        secondary={model.filter !== 'all' ? { title: 'Show all students', onPress: () => void model.setFilter('all') } : undefined}
      />
    )
  } else {
    const headerTitle = !model.isSelecting
      ? 'Students'
      : model.announcement?.state.status === 'sending'
        ? 'Announcing…'
        : `${model.selection.size} selected`
    listContent = (
      <View style={styles.listSection}>
        <View style={styles.sectionHeader}>
          <Text variant="section" color={theme.heading} accessibilityRole="header" style={styles.flex}>{headerTitle}</Text>
          {!model.isSelecting && <Text variant="small" color={theme.muted} style={digits}>{String(model.total)}</Text>}
        </View>
        <View style={[styles.card, { backgroundColor: theme.card, borderColor: theme.border }]}>
          {students.map((s, index) => (
            <View key={s.id}>
              {index > 0 && <View style={[styles.rowHairline, model.isSelecting && styles.rowHairlineSelecting, { backgroundColor: theme.border }]} />}
              <StudentRow model={model} platform={platform} student={s} />
            </View>
          ))}
        </View>
        {model.hasMore && (
          model.loadMoreError !== null ? (
            <Notice icon="cloud-off" title="Couldn't load more" detail={model.loadMoreError} action="Retry" onAction={() => void model.loadMore()} />
          ) : model.isLoadingMore ? (
            <InlineBone width={84} height={14} radius={7} label="Loading more students" style={styles.more} />
          ) : (
            <Pressable accessibilityRole="button" onPress={() => void model.loadMore()} style={({ pressed }) => [styles.moreButton, pressed && styles.pressed]}>
              <Text variant="callout" color={theme.accentText}>{`Show more (${students.length} of ${model.total})`}</Text>
            </Pressable>
          )
        )}
      </View>
    )
  }

  return (
    <ScrollView
      style={[styles.page, { backgroundColor: theme.canvas }]}
      contentContainerStyle={styles.content}
      // iOS: the list runs under the glass tab bar; UIKit insets content and indicator by the bar so the last row clears it.
      contentInsetAdjustmentBehavior="automatic"
      automaticallyAdjustKeyboardInsets
      keyboardDismissMode="on-drag"
      keyboardShouldPersistTaps="handled"
      refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} />}
    >
      {model.details !== null && <AssessmentDetailsCard details={model.details} />}
      {status !== null && (
        <Notice icon={status.startsWith('Archived') ? 'archive-02' : 'square-lock-02'} tone={status.startsWith('Archived') ? 'warning' : 'info'} title={status} />
      )}
      <ScrollView horizontal showsHorizontalScrollIndicator={false} style={[styles.filterScroll, styles.bleed]} contentContainerStyle={styles.filters}>
        <MenuPill
          platform={platform}
          label="Sort"
          value={model.sort}
          options={SORTS.map((o) => ({ ...o, disabled: o.value !== 'name' && !model.canSortFully }))}
          onSelect={(s) => void model.setSort(s)}
        />
        <View style={[styles.rule, { backgroundColor: theme.border }]} importantForAccessibility="no" accessibilityElementsHidden />
        {FILTERS.map((f) => (
          <FilterChip key={f.value} label={f.title} accessibilityLabel={`Status, ${f.title}`} selected={model.filter === f.value} onPress={() => void model.setFilter(f.value)} />
        ))}
      </ScrollView>
      {listContent}
    </ScrollView>
  )
}

function StudentRow({ model, platform, student }: { model: WorkspaceSurface; platform: AssessmentPlatform; student: StudentWork }) {
  const theme = useTheme()
  const selected = model.selection.has(student.id)
  const blocked = model.announceBlocker(student) !== null
  const status = model.status(student)
  const tone = statusTone(status)
  // A long press on the plain row, not the native context-menu wrapper, so a tap always reaches `onPress`.
  // It only starts selecting (with this row when it can be announced); announcing stays an explicit action.
  const select = model.canAnnounce && !model.isSelecting ? () => model.startSelecting(student) : undefined
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={studentRowLabel(student, model.maxScore, status)}
      accessibilityState={model.isSelecting ? { selected } : undefined}
      onPress={() => (model.isSelecting ? model.toggleSelected(student) : model.open(student, 'row'))}
      onLongPress={select}
      accessibilityActions={select ? [{ name: 'longpress', label: 'Select' }] : undefined}
      onAccessibilityAction={(e) => e.nativeEvent.actionName === 'longpress' && select?.()}
      style={({ pressed }) => [styles.studentRow, { backgroundColor: pressed ? theme.fill : theme.card }]}
    >
      {model.isSelecting && (
        <View style={{ opacity: blocked ? 0.3 : 1 }}>
          <platform.Icon name={selected ? 'checkmark-circle-02' : 'circle'} size={22} color={selected ? theme.accentText : theme.muted} />
        </View>
      )}
      <Initials name={student.fullName} size={40} />
      <View style={styles.grow}>
        <Text variant="title" numberOfLines={1} ellipsizeMode="tail">{student.fullName}</Text>
        {student.studentCode !== null && <Text variant="small" color={theme.muted} style={digits} numberOfLines={1}>{student.studentCode}</Text>}
      </View>
      <View style={styles.trailing}>
        <ScoreValue total={student.total} max={model.maxScore} />
        <StatusPill text={status} tone={tone} />
      </View>
    </Pressable>
  )
}

/** Matches the loaded workspace: assessment summary card, filter pills and grouped student rows. */
function WorkspaceSkeleton() {
  const theme = useTheme()
  return (
    <View accessible accessibilityLabel="Loading assessment" style={styles.content}>
      <Card padded style={styles.detailsCard}>
        <View style={styles.detailsBody}>
          <View style={styles.detailsTop}>
            <Bone style={styles.typeTile} />
            <View style={styles.detailsIdentity}>
              <BoneLine height={20} size={14} width="42%" />
              <BoneLine height={16} size={11} width="58%" />
            </View>
            <Bone style={{ width: 58, height: 22, borderRadius: 11 }} />
          </View>
          <View style={[styles.hairline, { backgroundColor: theme.border }]} />
          <View style={styles.skeletonStats}>
            {[0, 1, 2].map((i) => <Bone key={i} style={{ flex: 1, height: 38, borderRadius: 12 }} />)}
          </View>
        </View>
      </Card>
      <View style={styles.skeletonPills}>
        <Bone style={{ width: 84, height: 34, borderRadius: 17 }} />
        <Bone style={{ width: 52, height: 34, borderRadius: 17 }} />
        <Bone style={{ width: 96, height: 34, borderRadius: 17 }} />
        <Bone style={{ width: 78, height: 34, borderRadius: 17 }} />
      </View>
      <StudentsCardSkeleton />
    </View>
  )
}

function StudentsCardSkeleton() {
  const theme = useTheme()
  return (
    <View accessible accessibilityLabel="Loading students" style={[styles.card, { backgroundColor: theme.card, borderColor: theme.border }]}>
      {(['62%', '48%', '70%', '54%', '64%'] as const).map((width, i) => (
        <View key={i}>
          {i > 0 && <View style={[styles.rowHairline, { backgroundColor: theme.border }]} />}
          <View style={styles.studentRow}>
            <Bone style={{ width: 40, height: 40, borderRadius: 20 }} />
            <View style={styles.grow}>
              <BoneLine height={20} size={14} width={width} />
              <BoneLine height={16} size={11} width="32%" />
            </View>
            <View style={styles.trailing}>
              <BoneLine height={18} size={13} width={44} />
              <Bone style={{ width: 62, height: 20, borderRadius: 10 }} />
            </View>
          </View>
        </View>
      ))}
    </View>
  )
}

/** Confirms an announcement: names, count, saved totals and corrections. All or nothing. */
function AnnounceSheet({ model, platform }: { model: WorkspaceSurface; platform: AssessmentPlatform }) {
  const theme = useTheme()
  const colors = useThemeColors()
  const announcement = model.announcement!
  const { state } = announcement
  const done = announceDone(state)
  const message = announceStatus(state)
  const blocked = announcement.students.some((s) => model.announceBlocker(s) !== null)
  const trailing: BarItem | null =
    state.status === 'sending'
      ? { kind: 'progress' }
      : done
        ? null
        : state.status === 'uncertain'
          ? { kind: 'text', title: 'Retry', prominent: true, disabled: blocked, onPress: () => void model.announce() }
          : { kind: 'icon', icon: 'tick-02', label: 'Announce results', disabled: blocked, onPress: () => void model.announce() }
  return (
    <platform.NavigationBar
      title="Announce"
      leading={{ kind: 'icon', icon: 'cancel-01', label: done ? 'Close' : 'Cancel', disabled: state.status === 'sending', onPress: () => model.closeAnnouncement() }}
      trailing={trailing}
    >
      <View style={[styles.page, { backgroundColor: theme.canvas }]}>
        <ScrollView style={{ backgroundColor: theme.canvas }} contentContainerStyle={styles.sheetContent}>
          <SheetIdentity title="Announce" name={model.title} />
          <View style={styles.listSection}>
            <View style={styles.sectionHeader}>
              <Text variant="section" color={theme.heading} accessibilityRole="header">{countLabel(announcement.students.length)}</Text>
            </View>
            <View style={[styles.card, { backgroundColor: theme.card, borderColor: theme.border }]}>
              {announcement.students.map((s, index) => {
                const reason = rejection(announcement, s) ?? model.announceBlocker(s)
                return (
                  <View key={s.id}>
                    {index > 0 && <View style={[styles.hairline, { backgroundColor: theme.border }]} />}
                    <View style={styles.announceRow}>
                      <View style={styles.grow}>
                        <Text variant="title" numberOfLines={1}>{s.fullName}</Text>
                        {reason !== null ? (
                          <Text variant="small" color={theme.danger}>{reason}</Text>
                        ) : s.publicationState === 'pending_correction' ? (
                          <Text variant="small" color={colors.orange}>{`Correction · official ${displayScore(s.publication?.total)}`}</Text>
                        ) : null}
                      </View>
                      <ScoreValue total={s.total} max={model.maxScore} />
                    </View>
                  </View>
                )
              })}
            </View>
          </View>
          {message !== null && <Notice icon="alert-02" tone="warning" title={message} />}
        </ScrollView>
        <ScrollEdge edge="top" height={SHEET_TOP_EDGE} />
      </View>
    </platform.NavigationBar>
  )
}

const styles = StyleSheet.create({
  page: { flex: 1 },
  flex: { flex: 1, minWidth: 0 },
  centerFill: { justifyContent: 'center' },
  content: { paddingHorizontal: 16, paddingTop: 12, paddingBottom: 24, gap: 12 },
  detailsCard: { gap: 12 },
  detailsBody: { gap: 12 },
  detailsTop: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  typeTile: { width: 38, height: 38, borderRadius: 12, alignItems: 'center', justifyContent: 'center', flexShrink: 0 },
  detailsIdentity: { flex: 1, minWidth: 0, gap: 2 },
  metaLine: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 5 },
  metaItem: { flexDirection: 'row', alignItems: 'center', gap: 5 },
  pill: { paddingHorizontal: 10, paddingVertical: 4, minHeight: 24, borderRadius: 12, overflow: 'hidden', justifyContent: 'center', flexShrink: 0 },
  rowPill: { paddingHorizontal: 8, paddingVertical: 2, minHeight: 21, borderRadius: 10, overflow: 'hidden', justifyContent: 'center', flexShrink: 0 },
  strong: { fontWeight: '600' },
  progressBlock: { gap: 6 },
  progressBar: { flexDirection: 'row', height: 6, borderRadius: 3, overflow: 'hidden' },
  stats: { flexDirection: 'row', alignItems: 'stretch' },
  statColumn: { flex: 1, flexDirection: 'row', alignItems: 'center', minWidth: 0 },
  statDivider: { width: StyleSheet.hairlineWidth, alignSelf: 'stretch', marginVertical: 3 },
  stat: { flex: 1, minWidth: 0, alignItems: 'center', gap: 1, paddingHorizontal: 4 },
  filterScroll: { flexGrow: 0 },
  bleed: { marginHorizontal: -16 },
  filters: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: 16, paddingVertical: 2 },
  rule: { width: StyleSheet.hairlineWidth * 2, height: 20, alignSelf: 'center', marginHorizontal: 2 },
  listSection: { gap: 8 },
  sectionHeader: { flexDirection: 'row', alignItems: 'baseline', gap: 8, paddingHorizontal: 4 },
  card: { borderRadius: 20, borderWidth: StyleSheet.hairlineWidth * 2, overflow: 'hidden' },
  hairline: DIVIDER,
  rowHairline: { ...DIVIDER, marginLeft: 68 },
  rowHairlineSelecting: { marginLeft: 102 },
  studentRow: { flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 64, paddingHorizontal: 16, paddingVertical: 12 },
  grow: { flex: 1, minWidth: 0, gap: 2 },
  trailing: { alignItems: 'flex-end', gap: 4, flexShrink: 0 },
  more: { paddingVertical: 14, alignSelf: 'center' },
  moreButton: { alignItems: 'center', paddingVertical: 12 },
  pressed: { opacity: 0.6 },
  skeletonStats: { flexDirection: 'row', gap: 8 },
  skeletonPills: { flexDirection: 'row', gap: 8 },
  sheetContent: { paddingHorizontal: 16, paddingTop: 16, paddingBottom: 32, gap: 14 },
  announceRow: { flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 56, paddingHorizontal: 16, paddingVertical: 12 },
})
