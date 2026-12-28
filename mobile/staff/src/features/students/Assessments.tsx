import { useEffect, useRef } from 'react'
import { FlatList, Pressable, StyleSheet, View } from 'react-native'
import Svg, { Circle } from 'react-native-svg'
import { Bone, BoneLine, InlineBone, Notice, Text } from '../../design/components.tsx'
import { useThemeColors } from '../../design/colors.ts'
import { SheetIdentity } from '../../design/SheetIdentity.tsx'
import { useTheme } from '../../design/theme.ts'
import { FeatureIcon } from '../../platform/chrome/FeatureIcon.tsx'
import { ScrollEdge } from '../../platform/chrome/StatusBarBlur'
import { SHEET_TOP_EDGE } from '../../platform/chrome/scrollEdgeLayout.ts'
import { SwipeLockProvider, SwipeRow, useSwipeScrollLock } from '../../platform/chrome/SwipeRow.tsx'
import { useModel } from '../sessions/screens/hooks.ts'
import type { HeaderProps, SessionsPlatform } from '../sessions/screens/platform.ts'
import { Empty } from '../teaching/ui.tsx'
import type { AssessmentHistoryItem, StudentRecord } from './contract.ts'
import type { StudentAssessments } from './models.ts'
import { assessmentAction, assessmentHistoryRow, assessmentStatus, assessmentVisual, scoreColor, type StudentAssessmentLink } from './present.ts'
import { useTone } from './ui.tsx'

type Platform = Pick<SessionsPlatform, 'Header' | 'useBottomInset' | 'present'>

const WARM = 3

/**
 * The record's assessment history. What needs the instructor (to mark, to announce, re-announce) sits in its own
 * section, complete for the year; everything else follows newest first, and an item leaves Needs action for its
 * place there once it's done. A row opens the exam (with this student's marking) or the assignment workspace through
 * `onOpen`; a result to announce swipes to Announce without opening the answer sheet.
 */
export function AssessmentsPage({ model, record, leading, trailing, platform, onOpen, onWarm, prefetched = false }: {
  /** Owned by the profile, so the list and its scroll position survive the sheet closing and reopening. */
  model: StudentAssessments
  record: StudentRecord; leading: HeaderProps['leading']; trailing: HeaderProps['trailing']
  platform: Platform
  onOpen?: (assessment: StudentAssessmentLink) => void
  /** Reads ahead what the instructor is likely to open next. */
  onWarm?: (assessments: StudentAssessmentLink[]) => void
  /** True when the initial model came from a fresh or in-flight predictive prefetch. */
  prefetched?: boolean
}) {
  const theme = useTheme()
  const bottom = platform.useBottomInset()
  const swipeLock = useSwipeScrollLock()
  const skipInitial = useRef(prefetched && model.state.kind !== 'idle' && model.state.kind !== 'failed')
  useModel(model)
  useEffect(() => {
    if (skipInitial.current) {
      skipInitial.current = false
      return
    }
    void model.load()
  }, [model])
  const loaded = model.state.kind === 'loaded'
  const history = model.items.filter((item) => assessmentAction(item) === null)
  const needs = model.needsAction
  // The first few in Needs action are the likely next tap: they load while the list is read.
  const warm = needs.slice(0, WARM)
  const warmKey = warm.map((item) => `${item.kind}:${item.id}`).join(',')
  useEffect(() => {
    if (warm.length) onWarm?.(warm.map((item) => ({ kind: item.kind, id: item.id, title: item.title })))
  }, [warmKey])
  const counts = model.counts ?? {
    mark: needs.filter((i) => assessmentAction(i) === 'mark').length, announce: needs.filter((i) => assessmentAction(i) === 'announce').length,
  }
  const summary = [counts.mark ? `${counts.mark} to mark` : null, counts.announce ? `${counts.announce} to announce` : null].filter(Boolean).join(' · ')

  const announce = (item: AssessmentHistoryItem) => {
    const visual = assessmentVisual(item)
    const again = item.publication_state === 'pending_correction'
    platform.present({
      style: 'alert',
      title: `${again ? 'Re-announce' : 'Announce'} ${item.title}?`,
      message: visual.marks ? `${record.full_name} · ${visual.marks}` : record.full_name,
      actions: [
        { title: 'Cancel', role: 'cancel' },
        { title: again ? 'Re-announce' : 'Announce', onPress: () => void send(item) },
      ],
    })
  }
  const send = async (item: AssessmentHistoryItem) => {
    const outcome = await model.announce(item)
    if (!outcome || outcome.ok) return
    platform.present({
      style: 'alert', title: "Couldn't announce", message: outcome.message,
      actions: outcome.uncertain ? [{ title: 'Cancel', role: 'cancel' }, { title: 'Retry', onPress: () => void send(item) }] : [{ title: 'OK', role: 'cancel' }],
    })
  }
  const row = (item: AssessmentHistoryItem) => (
    <AssessmentRow item={item} onOpen={onOpen} busy={model.announcing === `${item.kind}:${item.id}`}
      onAnnounce={assessmentAction(item) === 'announce' && item.version != null ? () => announce(item) : undefined} />
  )

  let empty
  if (model.state.kind === 'failed') empty = <Empty text={model.state.message} action="Retry" onAction={() => void model.load()} />
  else if (!loaded) empty = <AssessmentsSkeleton />
  else if (!needs.length) empty = <Empty text="No assessments yet" />
  return (
    <View style={{ flex: 1, backgroundColor: theme.canvas }}>
      <platform.Header title="Assessments" leading={leading} trailing={trailing} />
      <View style={styles.fill}>
      <SwipeLockProvider value={swipeLock.lock}>
      <FlatList
        scrollEnabled={swipeLock.scrollEnabled}
        // Reopened from an assessment: back where the instructor left the list (the offset applies on iOS).
        contentOffset={{ x: 0, y: model.offset }}
        onScroll={(e) => { model.offset = e.nativeEvent.contentOffset.y }}
        scrollEventThrottle={64}
        data={loaded ? history : []}
        keyExtractor={(item) => `${item.kind}:${item.id}`}
        contentContainerStyle={[styles.list, { paddingBottom: bottom + 24 }]}
        ListHeaderComponent={(
          <>
            <View style={styles.identity}><SheetIdentity title="Assessments" name={record.full_name} /></View>
            {loaded && needs.length > 0 && (
              <View style={styles.needs}>
                <View style={styles.sectionLine}>
                  <Text variant="section" color={theme.heading} style={styles.grow}>Needs action</Text>
                  {!!summary && <Text variant="small" color={theme.muted}>{summary}</Text>}
                </View>
                {needs.map((item, i) => <View key={`${item.kind}:${item.id}`} style={i > 0 && styles.gap}>{row(item)}</View>)}
                {history.length > 0 && <Text variant="section" color={theme.heading} style={styles.historyTitle}>History</Text>}
              </View>
            )}
          </>
        )}
        ListEmptyComponent={empty}
        ListFooterComponent={loaded && !model.done ? (
          <View style={styles.footer}>
            {model.more.kind === 'failed' ? <Notice icon="cloud-off" title="Couldn't load more assessments" detail={model.more.message} action="Retry" onAction={() => void model.loadMore()} />
              : <InlineBone width={28} height={14} radius={7} label="Loading more assessments" style={{ alignSelf: 'center' }} />}
          </View>
        ) : undefined}
        // Infinite scroll: the next page loads as the end comes near; a failed page waits for Retry.
        onEndReachedThreshold={0.6}
        onEndReached={() => { if (loaded && !model.done && model.more.kind !== 'loading' && model.more.kind !== 'failed') void model.loadMore() }}
        ItemSeparatorComponent={Gap}
        renderItem={({ item }) => row(item)}
      />
      </SwipeLockProvider>
      <ScrollEdge edge="top" height={SHEET_TOP_EDGE} />
      </View>
    </View>
  )
}

/** Matches AssessmentsPage cards: 52pt score ring beside title and type/marks/pill metadata line. */
function AssessmentsSkeleton() {
  const theme = useTheme()
  return (
    <View accessible accessibilityLabel="Loading assessments" style={styles.skeletonList}>
      {(['66%', '52%', '74%', '58%'] as const).map((w, i) => (
        <View key={i} style={[styles.card, { backgroundColor: theme.card, borderColor: theme.border }]}>
          <Bone style={styles.skeletonRing} />
          <View style={styles.flex}>
            <BoneLine height={20} size={14} width={w} />
            <View style={styles.meta}>
              <Bone style={styles.skeletonIcon} />
              <BoneLine height={16} size={12} width={52} />
              <Bone style={styles.skeletonPill} />
            </View>
          </View>
        </View>
      ))}
    </View>
  )
}

/**
 * One assessment: the score ring, the title (up to two lines) and one unwrapped line of type icon, marks and status
 * chips. Rows that need action carry their status color on the border; a result to announce swipes left to Announce.
 */
function AssessmentRow({ item, onOpen, onAnnounce, busy }: {
  item: AssessmentHistoryItem; onOpen?: (assessment: StudentAssessmentLink) => void; onAnnounce?: () => void; busy: boolean
}) {
  const theme = useTheme()
  const tone = useTone()
  const colors = useThemeColors()
  const row = assessmentHistoryRow(item)
  const visual = assessmentVisual(item)
  const status = assessmentStatus(item)
  const statusColor = { mark: colors.orange, announce: colors.blue, done: theme.accentText, muted: theme.muted, bad: tone('bad') }[status.tone]
  const kind = item.kind === 'exam' ? 'Exam' : 'Assignment'
  const scoreTone = visual.announced === null ? theme.muted : scoreColor(visual.announced, theme.dark)
  const open = onOpen ? () => onOpen({ kind: item.kind, id: item.id, title: item.title }) : undefined
  const title = status.label === 'Re-announce' ? 'Re-announce' : 'Announce'
  const card = (
    <Pressable style={({ pressed }) => [styles.card, { backgroundColor: theme.card, borderColor: status.action ? statusColor : theme.border },
      status.action && styles.actionCard, pressed && open && { backgroundColor: theme.fill }]}
      accessibilityRole={open ? 'button' : undefined} onPress={open}
      accessibilityLabel={[item.title, kind, status.label, ...status.chips, `Announced ${row.announced}`, `Private marking ${row.marking}`].filter(Boolean).join(', ')}
      accessibilityActions={onAnnounce && !busy ? [{ name: 'announce', label: title }] : undefined}
      onAccessibilityAction={(e) => { if (e.nativeEvent.actionName === 'announce') onAnnounce?.() }}>
      <ScoreRing announced={visual.announced} marking={visual.marking} color={scoreTone} />
      <View style={styles.flex}>
        <Text variant="title" numberOfLines={2}>{item.title}</Text>
        {/* One line, never wrapped: the type icon, the marks and the status chips. */}
        <View style={styles.meta}>
          <FeatureIcon name={item.kind === 'exam' ? 'clock-01' : 'file-edit'} size={15} color={theme.muted} />
          {visual.value !== null && (
            <Text variant="callout" numberOfLines={1} style={styles.marks} color={visual.announced === null ? theme.muted : scoreTone}>
              {visual.value}
              {visual.max && <Text variant="callout" color={theme.muted}>{` / ${visual.max}`}</Text>}
            </Text>
          )}
          <Pill text={status.label} color={statusColor} />
          {status.chips.map((chip) => <Pill key={chip} text={chip} color={theme.muted} />)}
        </View>
      </View>
      {busy ? <InlineBone width={20} height={20} radius={10} label="Announcing" />
        : open && <FeatureIcon name="chevron-right" size={16} color={theme.muted} />}
    </Pressable>
  )
  if (!onAnnounce) return card
  // Swipe left to announce (a full swipe asks to confirm, as the button does).
  return (
    <View style={styles.swipe}>
      <SwipeRow background={theme.canvas} disabled={busy}
        trailing={[{ key: 'announce', title, icon: 'megaphone-01', color: colors.blue, onPress: onAnnounce }]}>
        {card}
      </SwipeRow>
    </View>
  )
}

const Gap = () => <View style={{ height: 10 }} />

const RING = 52
const STROKE = 5

/**
 * The announced percentage as a ring in the pass/fail color. Before announcement, private marking shows as a faded
 * muted arc; with neither, an empty track and a dash.
 */
function ScoreRing({ announced, marking, color }: { announced: number | null; marking: number | null; color: string }) {
  const theme = useTheme()
  const r = (RING - STROKE) / 2
  const c = 2 * Math.PI * r
  const value = announced ?? marking
  const length = value === null ? 0 : (Math.min(100, Math.max(0, value)) / 100) * c
  const center = RING / 2
  return (
    <View style={styles.ring} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
      <Svg width={RING} height={RING} style={StyleSheet.absoluteFill}>
        <Circle cx={center} cy={center} r={r} stroke={theme.fill} strokeWidth={STROKE} fill="none" />
        {length > 0 && (
          <Circle cx={center} cy={center} r={r} stroke={announced === null ? theme.muted : color} strokeWidth={STROKE} fill="none" strokeLinecap="round"
            strokeOpacity={announced === null ? 0.5 : 1} strokeDasharray={`${length} ${c}`} transform={`rotate(-90 ${center} ${center})`} />
        )}
      </Svg>
      <Text variant="label" allowFontScaling={false} color={announced === null ? theme.muted : theme.text} style={styles.ringText}>{value === null ? '—' : `${value}%`}</Text>
    </View>
  )
}

/** A tinted status capsule. */
function Pill({ text, color, icon }: { text: string; color: string; icon?: string }) {
  return (
    <View style={styles.pill}>
      <View style={[StyleSheet.absoluteFill, { backgroundColor: color, opacity: 0.14, borderRadius: 10 }]} />
      {icon && <FeatureIcon name={icon} size={12} color={color} />}
      <Text variant="label" color={color} numberOfLines={1}>{text}</Text>
    </View>
  )
}

const styles = StyleSheet.create({
  list: { padding: 16 },
  needs: { marginBottom: 10 },
  identity: { marginBottom: 12 },
  sectionLine: { flexDirection: 'row', alignItems: 'baseline', gap: 8, marginBottom: 10, paddingHorizontal: 4 },
  grow: { flex: 1 },
  gap: { marginTop: 10 },
  historyTitle: { marginTop: 24, paddingHorizontal: 4 },
  actionCard: { borderWidth: 1.5 },
  swipe: { borderRadius: 20, overflow: 'hidden' },
  footer: { paddingTop: 14 },
  card: { flexDirection: 'row', alignItems: 'center', gap: 14, padding: 14, borderRadius: 20, borderWidth: StyleSheet.hairlineWidth * 2 },
  ring: { width: RING, height: RING, alignItems: 'center', justifyContent: 'center' },
  ringText: { fontSize: 13, lineHeight: 16, fontVariant: ['tabular-nums'] },
  flex: { flex: 1, minWidth: 0, gap: 4 },
  meta: { flexDirection: 'row', alignItems: 'center', gap: 8, overflow: 'hidden' },
  marks: { flexShrink: 0, fontVariant: ['tabular-nums'] },
  pill: { flexDirection: 'row', alignItems: 'center', gap: 4, paddingHorizontal: 8, paddingVertical: 2, borderRadius: 10, flexShrink: 1, minWidth: 0 },
  fill: { flex: 1 },
  skeletonList: { gap: 10 },
  skeletonRing: { width: RING, height: RING, borderRadius: RING / 2 },
  skeletonIcon: { width: 15, height: 15, borderRadius: 4 },
  skeletonPill: { width: 68, height: 20, borderRadius: 10 },
})
