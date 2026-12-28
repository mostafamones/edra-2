import { useEffect, useRef, useState, type ReactNode } from 'react'
import type { AcademyContext } from '../sessions/port.ts'
import type { SessionsPlatform } from '../sessions/screens/platform.ts'
import type { TeachingDeps } from '../teaching/models.ts'
import { AssessmentsList } from './AssessmentsList.tsx'
import type { AssessmentItem, AssessmentType } from './assessmentList.ts'
import { Animated, RefreshControl, ScrollView, StyleSheet, Text, View } from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { PageTop, usePageScroll } from '../../chrome/PageTop.tsx'
import { FilterChip } from '../../platform/chrome/Controls'
import type { AssignmentSummary } from './api.ts'
import type { AssignmentsFilter, AssignmentsModel } from './assignments.ts'
import type { AssessmentPlatform } from './platform.ts'
import { font, useColors } from './theme.ts'
import { LoadMoreRow, Row, Section, Spinner, Unavailable, useModel, useRefresh, type PillOption } from './ui.tsx'
import { isOverdue } from './views.ts'
import type { AssignmentRouteSummary } from './workspace.ts'
import type { NoteSheetRenderer } from './MarkingSheet.tsx'
import { WorkspaceScreen } from './WorkspaceScreen.tsx'

/**
 * Assessments root (AssignmentsView.swift): assignments in the chosen state (Active by default), including overdue ones.
 * The shell owns the "Assessments" page chrome, `model.load(context)` on every context change, the
 * academy-switch guard (`model.switchNeedsConfirmation`) and the open workspace (`open`), which it
 * closes on every academy change and Overview can request.
 */
export function AssignmentsScreen({ model, platform, open, onOpen, noteSheet, list }: {
  model: AssignmentsModel
  platform: AssessmentPlatform
  /** The combined assignments and exams list (the web Assessments list); without it, the assignments-only list. */
  list?: { context: AcademyContext; deps: TeachingDeps; manager: boolean; initialType?: AssessmentType; onOpenExam: (item: AssessmentItem) => void; platform: Pick<SessionsPlatform, 'PillMenu' | 'useBottomInset' | 'present'> }
  /** The open workspace. It has its own tab bar (Students, Scan, search), so it covers the app's. */
  open: AssignmentRouteSummary | null
  onOpen: (assignment: AssignmentRouteSummary | null) => void
  /** Academic notes from the open workspace's marking sheet (as the modal-route workspace). */
  noteSheet?: NoteSheetRenderer
}) {
  useModel(model)
  const context = model.context
  // The combined list refetches when a workspace closes (marking changes its progress).
  const [reload, setReload] = useState(0)
  const [unsupported, setUnsupported] = useState(false)
  const wasOpen = useRef(open !== null)
  useEffect(() => {
    if (wasOpen.current && open === null) setReload((n) => n + 1)
    wasOpen.current = open !== null
  }, [open])

  return (
    <>
      {list && !unsupported ? (
        <AssessmentsList key={`${list.context.academyId}:${list.context.epoch}`} context={list.context} deps={list.deps} manager={list.manager} initialType={list.initialType}
          reload={reload} onOpenAssignment={(item) => onOpen({ id: item.id, title: item.title })} onOpenExam={list.onOpenExam} onUnsupported={() => setUnsupported(true)} platform={list.platform} />
      ) : <Content model={model} platform={platform} onOpen={onOpen} filters={(
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.filters} style={styles.filterScroll}>
          {FILTERS.map((f) => (
            <FilterChip key={f.value} label={f.title} accessibilityLabel={`Status, ${f.title}`} selected={model.filter === f.value} onPress={() => void model.setFilter(f.value)} />
          ))}
        </ScrollView>
      )} />}
      <platform.Sheet visible={open !== null && context !== null} presentation="fullScreen" onDismiss={() => onOpen(null)}>
        {open && context && <WorkspaceScreen key={open.id} summary={open} context={context} parent={model} platform={platform} onClose={() => onOpen(null)}
          noteSheet={noteSheet} />}
      </platform.Sheet>
    </>
  )
}

function Content({ model, platform, onOpen, filters }: {
  model: AssignmentsModel
  platform: AssessmentPlatform
  onOpen: (a: AssignmentSummary) => void
  /** Pinned with the page's switch once the title scrolls away; fixed above the loading and empty states. */
  filters: ReactNode
}) {
  const colors = useColors()
  const { bottom } = useSafeAreaInsets()
  const scroll = usePageScroll()
  const [refreshing, onRefresh] = useRefresh(() => model.load(model.context))
  const { state, assignments } = model
  const empty = assignments.length === 0
  if (state.status === 'idle' || (state.status === 'loading' && empty)) return <>{filters}<Spinner /></>
  if (state.status === 'failed' && empty) {
    return <>{filters}<Unavailable platform={platform} title="Couldn't load assignments" message={state.message} action="Retry" onAction={() => void model.load(model.context)} /></>
  }
  if (empty) return <>{filters}<Unavailable platform={platform} title={EMPTY[model.filter]} icon="file-edit" /></>
  // shortcut: not virtualized; pages are 50 rows behind "Load more". Use a SectionList if lists grow past a few hundred.
  return (
    <Animated.ScrollView
      style={{ backgroundColor: colors.groupedBackground }}
      contentContainerStyle={[styles.content, { paddingBottom: bottom }]}
      onScroll={scroll.onScroll}
      scrollEventThrottle={scroll.scrollEventThrottle} {...scroll.inset}
      refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} />}
    >
      <PageTop offsetTop={8} style={styles.pinned}>
        {filters}
      </PageTop>
      <Section>
        {assignments.map((a) => (
          <AssignmentRow key={a.id} assignment={a} onPress={() => onOpen(a)} />
        ))}
        {model.hasMore && (
          <LoadMoreRow isLoading={model.isLoadingMore} failed={model.loadMoreError !== null} shown={assignments.length} total={model.total} onPress={() => void model.loadMore()} />
        )}
        {model.hasMore && model.loadMoreError !== null && (
          <Row>
            <Text style={[font.footnote, { color: colors.red }]}>{model.loadMoreError}</Text>
          </Row>
        )}
      </Section>
    </Animated.ScrollView>
  )
}

const FILTERS: readonly PillOption<AssignmentsFilter>[] = [
  { value: 'active', title: 'Active' },
  { value: 'closed', title: 'Closed' },
  { value: 'all', title: 'All' },
]
const EMPTY: Record<AssignmentsFilter, string> = { active: 'No active assignments', closed: 'No closed assignments', all: 'No assignments' }

const dueFormat = (iso: string) => new Date(iso).toLocaleDateString(undefined, { year: 'numeric', month: 'short', day: 'numeric' })

function AssignmentRow({ assignment, onPress }: { assignment: AssignmentSummary; onPress: () => void }) {
  const colors = useColors()
  const closed = assignment.state === 'closed'
  const due = assignment.dueAt
  return (
    <Row onPress={onPress} style={styles.row}>
      <Text style={[font.headline, { color: colors.label }]}>{assignment.title}</Text>
      <View style={styles.meta}>
        {closed && <Text style={[font.subheadline, { color: colors.orange }]}>Closed</Text>}
        {due !== null && (
          <Text style={[font.subheadline, { color: isOverdue(due, assignment.state, Date.now()) ? colors.red : colors.secondaryLabel }]}>{`Due ${dueFormat(due)}`}</Text>
        )}
        <Text style={[font.subheadline, { color: colors.secondaryLabel }]}>{`${assignment.recipientCount} students`}</Text>
      </View>
    </Row>
  )
}

const styles = StyleSheet.create({
  filterScroll: { flexGrow: 0 },
  filters: { flexDirection: 'row', gap: 8, paddingHorizontal: 16, paddingTop: 8, paddingBottom: 4 },
  content: { paddingTop: 8 },
  pinned: { paddingBottom: 6 },
  row: { gap: 4, paddingVertical: 13 },
  meta: { flexDirection: 'row', flexWrap: 'wrap', columnGap: 8 },
})
