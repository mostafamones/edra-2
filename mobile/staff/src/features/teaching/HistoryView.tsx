import { useEffect, useState, type ReactNode } from 'react'
import { ActivityIndicator, Pressable, RefreshControl, ScrollView, StyleSheet, View } from 'react-native'
import { useThemeColors as useColors } from '../../design/colors.ts'
import { Notice, Text } from '../../design/components.tsx'
import { FeatureIcon } from '../../platform/chrome/FeatureIcon.tsx'
import type { AcademyContext } from '../sessions/port.ts'
import { useDebounced, useModel } from '../sessions/screens/hooks.ts'
import type { SessionsPlatform } from '../sessions/screens/platform.ts'
import { useRefresh } from '../sessions/screens/SessionsHomeScreen.tsx'
import type { Day } from './calendar.ts'
import type { HistoryArchive, HistoryPublication, PastSession } from './contract.ts'
import { attendance, DATE_PRESETS, historyDays, presetRange, sessionTimes, type DatePreset } from './history.ts'
import { DEFAULT_HISTORY, HistoryModel, type TeachingDeps } from './models.ts'
import { Empty, Pending, Row, SearchField, Tag, Tile } from './ui.tsx'

export type HistoryViewProps = Readonly<{
  context: AcademyContext
  deps: TeachingDeps
  timeZone: string
  today: Day
  onOpen: (session: PastSession) => void
  platform: Pick<SessionsPlatform, 'PillMenu' | 'useBottomInset'>
  header: ReactNode
}>

const ARCHIVE: Record<HistoryArchive, string> = { active: 'Unarchived', archived: 'Archived', all: 'All sessions' }
// The web attendance sheet's names for each finalization state.
const PUBLICATION: Record<HistoryPublication, string> = { unpublished: 'Not finalized', published: 'Finalized', pending_corrections: 'Corrections pending' }
const ANY_STATUS = 'Any status'

/**
 * Ended sessions by academy day, newest first: search (class, group, grade, track, starter), date and archive
 * filters, collapsible days. Archived sessions are excluded by default. Opening one shows its attendance, which
 * staff may still edit and finalize while it is unarchived in an open year; it never reopens or scans.
 */
export function HistoryView({ context, deps, timeZone, today, onOpen, platform, header }: HistoryViewProps) {
  const colors = useColors()
  const [model] = useState(() => new HistoryModel(context, deps))
  useModel(model)
  const [search, setSearch] = useState('')
  const [preset, setPreset] = useState<DatePreset>('any')
  const [archive, setArchive] = useState<HistoryArchive>('active')
  const [publication, setPublication] = useState<HistoryPublication | null>(null)
  const [folded, setFolded] = useState<ReadonlySet<Day>>(new Set())
  useEffect(() => void model.load(DEFAULT_HISTORY), [model])
  useDebounced(`${search}|${preset}|${archive}|${publication}`, search ? 300 : 0, () => {
    const next = { search, archive, publication, ...presetRange(preset, today) }
    const f = model.filter
    if (f.search !== next.search || f.archive !== next.archive || f.publication !== next.publication || f.from !== next.from || f.to !== next.to) void model.load(next)
  })
  const refresh = useRefresh(() => model.load())
  const bottom = platform.useBottomInset()
  const days = historyDays(model.sessions, timeZone, today)
  const filtered = preset !== 'any' || archive !== 'active' || publication !== null || !!search.trim()

  let body
  if (!model.sessions.length) {
    body = model.state.kind === 'failed' ? <Empty text={model.state.message} action="Retry" onAction={() => void model.load()} />
      : model.state.kind === 'loaded' ? <Empty text={filtered ? 'No matching sessions' : 'No ended sessions yet'} action={filtered ? 'Clear filters' : undefined}
        onAction={() => { setSearch(''); setPreset('any'); setArchive('active'); setPublication(null) }} />
      : <Pending label="Loading history" />
  } else {
    body = days.map(({ day, title, sessions }) => {
      const open = !folded.has(day)
      return (
        <View key={day}>
          <Pressable accessibilityRole="button" accessibilityState={{ expanded: open }} accessibilityLabel={`${title}, ${sessions.length} ${sessions.length === 1 ? 'session' : 'sessions'}`}
            onPress={() => setFolded((f) => { const next = new Set(f); if (open) next.add(day); else next.delete(day); return next })} style={styles.day}>
            <Text style={[styles.dayTitle, { color: colors.label }]}>{title}</Text>
            <Text style={[styles.small, { color: colors.secondary }]}>{sessions.length}</Text>
            <View style={{ transform: [{ rotate: open ? '90deg' : '0deg' }] }}><FeatureIcon name="chevron-right" size={14} color={colors.secondary} /></View>
          </Pressable>
          {open && (
            <Tile>
              {sessions.map((s) => (
                <Row key={s.id} title={s.schedule_title}
                  detail={s.group_name ?? ([s.level_name, s.track_name].filter(Boolean).join(' · ') || null)}
                  extra={`${sessionTimes(s, timeZone)} · ${attendance(s)}`}
                  trailing={<HistoryTags session={s} />}
                  onPress={() => onOpen(s)} />
              ))}
            </Tile>
          )}
        </View>
      )
    })
  }

  return (
    <ScrollView style={{ flex: 1 }} keyboardDismissMode="on-drag" keyboardShouldPersistTaps="handled"
      contentContainerStyle={[styles.content, { paddingBottom: bottom + 24 }]} refreshControl={<RefreshControl {...refresh} />}
      onScroll={({ nativeEvent: { layoutMeasurement, contentOffset, contentSize } }) => {
        if (layoutMeasurement.height + contentOffset.y >= contentSize.height - 300 && model.hasMore && !model.loadMoreError) void model.loadMore()
      }} scrollEventThrottle={200}>
      {header}
      <SearchField value={search} onChange={setSearch} label="Class, group or staff" />
      <View style={styles.filters}>
        <platform.PillMenu title={DATE_PRESETS[preset]} accessibilityLabel={`Date, ${DATE_PRESETS[preset]}`}
          items={(Object.keys(DATE_PRESETS) as DatePreset[]).map((k) => ({ key: k, title: DATE_PRESETS[k], checked: preset === k, onPress: () => setPreset(k) }))} />
        <platform.PillMenu title={ARCHIVE[archive]} accessibilityLabel={`Sessions, ${ARCHIVE[archive]}`}
          items={(Object.keys(ARCHIVE) as HistoryArchive[]).map((k) => ({ key: k, title: ARCHIVE[k], checked: archive === k, onPress: () => setArchive(k) }))} />
        <platform.PillMenu title={publication ? PUBLICATION[publication] : ANY_STATUS} accessibilityLabel={`Attendance, ${publication ? PUBLICATION[publication] : ANY_STATUS}`}
          items={[{ key: 'any', title: ANY_STATUS, checked: publication === null, onPress: () => setPublication(null) },
            ...(Object.keys(PUBLICATION) as HistoryPublication[]).map((k) => ({ key: k, title: PUBLICATION[k], checked: publication === k, onPress: () => setPublication(k) }))]} />
      </View>
      {model.state.kind === 'failed' && model.sessions.length > 0 && (
        <Notice icon="wifi-off-01" title="Couldn't refresh history" action="Retry" onAction={() => void model.load()} />
      )}
      {body}
      {model.isLoadingMore && <ActivityIndicator style={styles.more} />}
      {model.loadMoreError && (
        <Pressable accessibilityRole="button" onPress={() => void model.loadMore()} style={styles.more}>
          <Text style={[styles.small, { color: colors.secondary }]}>Couldn't load more. Retry</Text>
        </Pressable>
      )}
    </ScrollView>
  )
}

/** Archived, and the attendance finalization state when the server reports one (never inferred from its absence). */
function HistoryTags({ session }: { session: PastSession }) {
  const colors = useColors()
  const state = session.publication
  const tint = state === 'published' ? colors.accentText : state === 'pending_corrections' ? colors.orange : colors.secondary
  const tags = [
    state ? <Tag key="publication" text={PUBLICATION[state]} tint={tint} /> : null,
    session.session_archived_at ? <Tag key="archived" text="Archived" tint={colors.orange} /> : null,
  ].filter(Boolean)
  return tags.length ? <View style={styles.tags}>{tags}</View> : null
}

const styles = StyleSheet.create({
  tags: { alignItems: 'flex-end', gap: 4 },
  content: { paddingHorizontal: 16, paddingTop: 12, gap: 10 },
  filters: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  day: { flexDirection: 'row', alignItems: 'center', gap: 8, minHeight: 44, marginTop: 8, paddingHorizontal: 4 },
  dayTitle: { fontSize: 17, fontWeight: '600', flex: 1 },
  small: { fontSize: 14 },
  more: { alignSelf: 'center', paddingVertical: 12 },
})
