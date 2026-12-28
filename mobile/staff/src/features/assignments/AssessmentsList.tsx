import { useEffect, useState } from 'react'
import { Animated, Pressable, RefreshControl, ScrollView, StyleSheet, View } from 'react-native'
import Svg, { Circle } from 'react-native-svg'
import { PageTop, usePageScroll } from '../../chrome/PageTop.tsx'
import { DIVIDER } from '../../design/divider.ts'
import { Bone, BoneLine, InlineBone, Notice, Text } from '../../design/components.tsx'
import { useThemeColors } from '../../design/colors.ts'
import { useTheme } from '../../design/theme.ts'
import { FeatureIcon } from '../../platform/chrome/FeatureIcon.tsx'
import type { AcademyContext } from '../sessions/port.ts'
import { useDebounced, useModel } from '../sessions/screens/hooks.ts'
import type { MenuItem, SessionsPlatform } from '../sessions/screens/platform.ts'
import { FilterChip, Popup } from '../../platform/chrome/Controls'
import { useRefresh } from '../sessions/screens/SessionsHomeScreen.tsx'
import type { GroupsPage } from '../teaching/contract.ts'
import { AcademyResource, type TeachingDeps } from '../teaching/models.ts'
import { Empty, SearchField } from '../teaching/ui.tsx'
import {
  AssessmentListModel, audienceLine, markedShare, timing, type AssessmentItem, type CommandOutcome, type AssessmentStatus, type AssessmentType, type Tone,
} from './assessmentList.ts'

const TYPES: Record<AssessmentType, string> = { all: 'All types', assignment: 'Assignments', exam: 'Exams' }
const STATUSES: Record<AssessmentStatus, string> = { active: 'Active', closed: 'Closed', all: 'All' }

/**
 * Assessments: assignments and exams in one newest-first list, as the web page. Search, type and status filters;
 * each compact row shows its type, audience, timing and marked progress. Mounted per academy selection.
 */
export function AssessmentsList({ context, deps, manager, initialType = 'all', reload, onOpenAssignment, onOpenExam, onUnsupported, platform }: {
  context: AcademyContext
  /** Owners and admins: Close and Archive in a row's menu (the server re-checks). */
  manager: boolean
  deps: TeachingDeps
  initialType?: AssessmentType
  /** Changes when the list should refetch (an assignment workspace closed). */
  reload?: number
  onOpenAssignment: (item: AssessmentItem) => void
  onOpenExam: (item: AssessmentItem) => void
  /** The server has no combined list yet. */
  onUnsupported?: () => void
  platform: Pick<SessionsPlatform, 'PillMenu' | 'useBottomInset' | 'present'>
}) {
  const theme = useTheme()
  const [model] = useState(() => {
    const m = new AssessmentListModel(context, deps)
    m.type = initialType
    return m
  })
  useModel(model)
  const [structure] = useState(() => new AcademyResource<GroupsPage>(context, { ...deps, path: (c) => `api/v1/academies/${c.academyId}/groups` }))
  useModel(structure)
  const [search, setSearch] = useState('')
  useEffect(() => {
    void model.load()
    void structure.load()
  }, [model, structure])
  useEffect(() => { if (reload) void model.load() }, [model, reload])
  useEffect(() => { if (model.unsupported) onUnsupported?.() }, [model.unsupported, onUnsupported])
  useDebounced(search, search ? 300 : 0, () => { if (search !== model.search) void model.load({ search }) })
  const refresh = useRefresh(() => Promise.all([model.load(), structure.load()]))
  const bottom = platform.useBottomInset()
  const scroll = usePageScroll()
  const names = structure.value ?? null
  const now = Date.now()
  const open = (item: AssessmentItem) => (item.type === 'assignment' ? onOpenAssignment(item) : onOpenExam(item))
  const fail = (title: string, message: string) => platform.present({ style: 'alert', title, message, actions: [{ title: 'OK', role: 'cancel' }] })
  const run = async (title: string, command: Promise<CommandOutcome>) => {
    const outcome = await command
    if (outcome && !outcome.ok) fail(title, outcome.message)
  }
  const confirm = (item: AssessmentItem, action: 'close' | 'archive') => {
    const kind = item.type === 'assignment' ? 'assignment' : 'exam'
    platform.present({
      style: 'alert',
      title: action === 'close' ? `Close this ${kind}?` : `Archive this ${kind}?`,
      message: action === 'close'
        ? (item.type === 'assignment' ? 'Students can no longer submit. You can reopen it on the web.' : 'The exam closes in 30 seconds. Students who started keep their completion time.')
        : 'Work and results stay. It leaves the active lists.',
      actions: [
        { title: 'Cancel', role: 'cancel' },
        { title: action === 'close' ? 'Close' : 'Archive', role: 'destructive', onPress: () => void run(action === 'close' ? "Couldn't close" : "Couldn't archive", model.lifecycle(item, action)) },
      ],
    })
  }
  const menuFor = (item: AssessmentItem): MenuItem[] => {
    const archived = item.status === 'archived'
    const items: MenuItem[] = [{ key: 'open', title: item.type === 'exam' || item.status === 'preparing' ? 'Open' : 'Mark', icon: 'checkmark-square-02', onPress: () => open(item) }]
    if (model.labels.length) {
      const applied = new Set((item.labels ?? []).map((l) => l.id))
      items.push({
        key: 'labels', title: 'Labels', icon: 'tag-01', submenu: model.labels.map((label) => ({
          key: `label:${label.id}`, title: label.name, checked: applied.has(label.id),
          onPress: () => void run("Couldn't change labels", model.setLabel(item, label, !applied.has(label.id))),
        })),
      })
    }
    if (manager && !archived) {
      const closable = item.status === (item.type === 'assignment' ? 'active' : 'open')
      items.push({ key: 'd-life', divider: true })
      if (closable) items.push({ key: 'close', title: 'Close', icon: 'square-lock-02', onPress: () => confirm(item, 'close') })
      items.push({ key: 'archive', title: 'Archive', icon: 'archive-02', destructive: true, onPress: () => confirm(item, 'archive') })
    }
    return items
  }

  const filters = (
    <PageTop inset={16} offsetTop={8} style={styles.pinned}>
      <SearchField value={search} onChange={setSearch} label="Search assessments" />
      <View style={[styles.filters, styles.bleed]}>
        <platform.PillMenu title={TYPES[model.type]} accessibilityLabel={`Type, ${TYPES[model.type]}`}
          items={(Object.keys(TYPES) as AssessmentType[]).map((k) => ({ key: k, title: TYPES[k], checked: model.type === k, onPress: () => void model.load({ type: k }) }))} />
        {(Object.keys(STATUSES) as AssessmentStatus[]).map((k) => (
          <FilterChip key={k} label={STATUSES[k]} accessibilityLabel={`Status, ${STATUSES[k]}`} selected={model.status === k} onPress={() => void model.load({ status: k })} />
        ))}
      </View>
    </PageTop>
  )

  let body
  if (model.state.kind === 'failed' && !model.items.length) body = <Empty text={model.state.message} action="Retry" onAction={() => void model.load()} />
  else if (model.state.kind !== 'loaded') body = <AssessmentsListSkeleton />
  else if (!model.items.length) body = <Empty text={search.trim() ? 'No matching assessments' : 'No assessments'} />
  else {
    body = (
      <View style={[styles.card, { backgroundColor: theme.card, borderColor: theme.border }]}>
        {model.items.map((item, index) => (
          <View key={`${item.type}:${item.id}`}>
            {index > 0 && <View style={[styles.hairline, { backgroundColor: theme.border }]} />}
            <Popup longPress items={menuFor(item)} accessibilityLabel={`Actions for ${item.title}`}>
              <AssessmentRow item={item} audience={audienceLine(item, names)} now={now} onPress={() => open(item)} />
            </Popup>
          </View>
        ))}
      </View>
    )
  }

  return (
    <Animated.ScrollView
      style={{ flex: 1, backgroundColor: theme.canvas }}
      contentContainerStyle={[styles.content, { paddingBottom: bottom + 24 }]}
      onScroll={scroll.onScroll} scrollEventThrottle={scroll.scrollEventThrottle} {...scroll.inset}
      keyboardDismissMode="on-drag" keyboardShouldPersistTaps="handled"
      refreshControl={<RefreshControl {...refresh} />}
    >
      {filters}
      {model.state.kind === 'failed' && model.items.length > 0 && (
        <Notice icon="wifi-off-01" title="Couldn't refresh assessments" detail={model.state.message} action="Retry" onAction={() => void model.load()} />
      )}
      {body}
      {model.state.kind === 'loaded' && !model.done && (
        model.more.kind === 'failed'
          ? <Notice icon="cloud-off" title="Couldn't load more" detail={model.more.message} action="Retry" onAction={() => void model.loadMore()} />
          : model.more.kind === 'loading'
            ? <InlineBone width={84} height={14} radius={7} label="Loading more assessments" style={styles.more} />
            : <Pressable accessibilityRole="button" onPress={() => void model.loadMore()} style={({ pressed }) => [styles.moreButton, pressed && styles.pressed]}>
                <Text variant="callout" color={theme.accentText}>{`Show more (${model.items.length} of ${model.total})`}</Text>
              </Pressable>
      )}
    </Animated.ScrollView>
  )
}

/** Matches AssessmentsList grouped card rows: 40pt type tile, title + audience/timing line, and progress ring. */
function AssessmentsListSkeleton() {
  const theme = useTheme()
  return (
    <View accessible accessibilityLabel="Loading assessments" style={[styles.card, { backgroundColor: theme.card, borderColor: theme.border }]}>
      {(['60%', '48%', '70%', '54%', '64%'] as const).map((w, i) => (
        <View key={i}>
          {i > 0 && <View style={[styles.hairline, { backgroundColor: theme.border }]} />}
          <View style={styles.row}>
            <Bone style={styles.typeTile} />
            <View style={styles.text}>
              <BoneLine height={20} size={14} width={w} />
              <BoneLine height={16} size={11} width="52%" />
            </View>
            <View style={styles.progress}>
              <Bone style={styles.skeletonRing} />
              <BoneLine height={12} size={9} width={28} />
            </View>
          </View>
        </View>
      ))}
    </View>
  )
}

function useToneColor() {
  const theme = useTheme()
  const colors = useThemeColors()
  return (tone: Tone) => (tone === 'bad' ? theme.danger : tone === 'good' ? theme.accentText : tone === 'info' ? colors.blue : tone === 'warn' ? colors.orange : theme.muted)
}

function AssessmentRow({ item, audience, now, onPress }: { item: AssessmentItem; audience: string; now: number; onPress: () => void }) {
  const theme = useTheme()
  const tone = useToneColor()
  const when = timing(item, now)
  const share = markedShare(item)
  const kind = item.type === 'assignment' ? 'Assignment' : 'Exam'
  const progress = `${item.marked_count} of ${item.audience_count} marked`
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={[item.title, kind, audience, when.text, progress].join(', ')} onPress={onPress}
      style={({ pressed }) => [styles.row, { backgroundColor: theme.card }, pressed && { backgroundColor: theme.fill }]}>
      <View style={[styles.typeTile, { backgroundColor: theme.fill }]}>
        <FeatureIcon name={item.type === 'assignment' ? 'assignments' : 'file-01'} size={20} color={theme.muted} />
      </View>
      <View style={styles.text}>
        <Text variant="title" numberOfLines={1} ellipsizeMode="tail">{item.title}</Text>
        <View style={styles.meta}>
          <Text variant="small" color={theme.muted} numberOfLines={1} style={styles.audience}>{audience}</Text>
          <Text variant="small" color={theme.muted}>·</Text>
          <Text variant="small" color={tone(when.tone)} numberOfLines={1} style={styles.when}>{when.text}</Text>
        </View>
      </View>
      <View style={styles.progress}>
        <Ring share={share} color={share >= 1 ? theme.accentText : theme.text} track={theme.fill} />
        <Text variant="label" color={theme.muted}>{`${item.marked_count}/${item.audience_count}`}</Text>
      </View>
    </Pressable>
  )
}

/** Marked progress as a thin ring. */
function Ring({ share, color, track, size = 26, stroke = 3 }: { share: number; color: string; track: string; size?: number; stroke?: number }) {
  const r = (size - stroke) / 2
  const c = 2 * Math.PI * r
  return (
    <Svg width={size} height={size} style={styles.ring}>
      <Circle cx={size / 2} cy={size / 2} r={r} stroke={track} strokeWidth={stroke} fill="none" />
      {share > 0 && (
        <Circle cx={size / 2} cy={size / 2} r={r} stroke={color} strokeWidth={stroke} fill="none" strokeLinecap="round"
          strokeDasharray={`${c * share} ${c}`} />
      )}
    </Svg>
  )
}

const styles = StyleSheet.create({
  content: { paddingHorizontal: 16, paddingTop: 8, gap: 12 },
  pinned: { gap: 12, paddingBottom: 4 },
  bleed: { marginHorizontal: -16 },
  filters: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 8, paddingHorizontal: 16, paddingVertical: 2 },
  card: { borderRadius: 20, overflow: 'hidden', borderWidth: StyleSheet.hairlineWidth * 2 },
  hairline: { ...DIVIDER, marginLeft: 66 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 14, paddingVertical: 12, minHeight: 64 },
  typeTile: { width: 40, height: 40, borderRadius: 12, alignItems: 'center', justifyContent: 'center' },
  text: { flex: 1, minWidth: 0, gap: 3 },
  meta: { flexDirection: 'row', alignItems: 'center', gap: 5, minWidth: 0 },
  audience: { flexShrink: 1, minWidth: 0 },
  when: { flexShrink: 0, maxWidth: '60%' },
  progress: { alignItems: 'center', gap: 3, minWidth: 44 },
  ring: { transform: [{ rotate: '-90deg' }] },
  more: { paddingVertical: 16, alignSelf: 'center' },
  moreButton: { alignItems: 'center', paddingVertical: 12 },
  pressed: { opacity: 0.6 },
  skeletonRing: { width: 26, height: 26, borderRadius: 13 },
})
