import { useRef, useState } from 'react'
import { Pressable, RefreshControl, ScrollView, StyleSheet, Text, View } from 'react-native'
import { Bone, BoneLine, InlineBone } from '../../../design/components.tsx'
import { ScrollEdge } from '../../../platform/chrome/StatusBarBlur'
import { SHEET_TOP_EDGE } from '../../../platform/chrome/scrollEdgeLayout.ts'
import type { StartableSchedule } from '../contract.ts'
import { sameContext, type AcademyContext } from '../port.ts'
import type { SchedulesModel } from '../schedules.ts'
import type { StartSessionModel } from '../start.ts'
import { deviceTimeZone, groupSchedules } from './format.ts'
import { academyNow } from '../../teaching/calendar.ts'
import { scheduleMeta, scheduleRowLabel, timesOn, timing } from '../../teaching/schedules.ts'
import { LiveBadge, Row, ScheduleMeta, SectionTitle, Tile } from '../../teaching/ui.tsx'
import { useDebounced, useModel } from './hooks.ts'
import { Unavailable } from './parts.tsx'
import type { Dialog, IconName, SessionsPlatform } from './platform.ts'
import { useRefresh } from './SessionsHomeScreen.tsx'
import { type, useColors } from './theme.ts'

export interface StartSessionProps {
  academy: { name: string; icon: IconName }
  context: AcademyContext
  schedules: SchedulesModel
  start: StartSessionModel
  platform: SessionsPlatform
}

/** The explicit start (or join) confirmation, shared by the picker and Teaching's agenda. */
export function startDialog(schedule: StartableSchedule, academyName: string, onConfirm: () => void): Dialog {
  const live = schedule.live_session_id !== null
  return {
    style: 'actionSheet',
    title: live ? `“${schedule.title}” is live` : `Start “${schedule.title}”?`,
    actions: [{ title: live ? 'Open live session' : 'Start session', onPress: onConfirm }],
  }
}

/** The start picker presented over the shell while `start.isPickerPresented`. */
export function StartSessionSheet(props: StartSessionProps) {
  const start = useModel(props.start)
  return (
    <props.platform.Sheet visible={start.isPickerPresented} onDismiss={() => start.isPickerPresented && start.dismissPicker()}>
      <StartSessionScreen {...props} />
    </props.platform.Sheet>
  )
}

/** Picks a schedule of the selected academy and starts (or opens) its session. */
export function StartSessionScreen({ academy, context, platform, ...models }: StartSessionProps) {
  const schedules = useModel(models.schedules)
  const start = useModel(models.start)
  const colors = useColors()
  const [search, setSearch] = useState('')
  const load = () => schedules.load(context, search)
  // Debounce typing; the first page loads at once.
  useDebounced(search, search ? 300 : 0, () => void load())
  const refresh = useRefresh(load)
  const viewport = useRef(0)
  const loadMore = () => {
    if (schedules.hasMore && !schedules.loadMoreError) void schedules.loadMore()
  }

  const begin = (schedule: StartableSchedule) => void start.start(schedule, academy.name, context)
  const confirm = (schedule: StartableSchedule) => platform.present(startDialog(schedule, academy.name, () => begin(schedule)))

  const notice = start.phase.kind === 'uncertain' || start.phase.kind === 'failed' ? start.phase.message : null
  // Retrying reuses the unacknowledged start's key, so it can't start twice.
  const attempt = start.attempt
  const retry =
    start.phase.kind === 'uncertain' && attempt && sameContext(attempt.context, context)
      ? schedules.schedules.find((s) => s.id === attempt.scheduleId)
      : undefined

  const state = schedules.state
  let body
  if (state.kind === 'failed') {
    body = <Unavailable title="Couldn't load schedules" message={state.message} action="Retry" onAction={load} />
  } else if (state.kind === 'loaded' && !schedules.hasOpenYear) {
    body = <Unavailable title="No open academic year" message="Sessions can only start in an open academic year." />
  } else if (state.kind === 'loaded' && !schedules.schedules.length) {
    body = search ? (
      <Unavailable title="No matching schedules" message={`No schedule title matches “${search}”.`} />
    ) : (
      <Unavailable title="No schedules" message="Schedules are created on the Edra website." />
    )
  } else if (state.kind === 'loaded' || (state.kind === 'loading' && schedules.schedules.length)) {
    // Rows prefetched before the picker opened stay visible while they refresh.
    const zone = schedules.timeZone
    const today = zone ? academyNow(zone, new Date()).day : null
    body = (
      <>
        {groupSchedules(schedules.schedules).map((section, index) => (
          <View key={section.title}>
            {/* Like Schedules: the first section sits tight under the search. */}
            <SectionTitle top={index === 0 && !notice ? 0 : undefined} title={section.title} detail={`${section.data.length}`} />
            <Tile>
              {section.data.map((s) => (
                <ScheduleRow key={s.id} schedule={s} today={s.meets_today ? today : null} onPress={() => confirm(s)} />
              ))}
            </Tile>
          </View>
        ))}
        {schedules.isLoadingMore ? (
          <StartSchedulesSkeleton rows={2} compact label="Loading more schedules" />
        ) : schedules.loadMoreError ? (
          <Pressable accessibilityRole="button" accessibilityHint={schedules.loadMoreError} onPress={() => void schedules.loadMore()} style={styles.retry}>
            <Text style={[type.body, { color: colors.accentText }]}>Couldn't load more. Retry</Text>
          </Pressable>
        ) : null}
        {zone && zone !== deviceTimeZone() && (
          <Text style={[type.footnote, styles.footer, { color: colors.secondary }]}>Times are in academy time ({zone}).</Text>
        )}
      </>
    )
  } else {
    body = <StartSchedulesSkeleton rows={4} label="Loading schedules…" />
  }

  // Transparent, so the sheet's own surface runs behind the header and the list alike.
  return (
    <View style={{ flex: 1 }}>
      <platform.Header
        title="Start session"
        leading={{ title: 'Close', role: 'cancel', onPress: () => start.dismissPicker() }}
        search={{ value: search, onChange: setSearch, placeholder: 'Search schedules' }}
      />
      <View style={{ flex: 1 }}>
      <ScrollView
        pointerEvents={start.isStarting ? 'none' : 'auto'}
        contentInsetAdjustmentBehavior="automatic"
        keyboardDismissMode="on-drag"
        keyboardShouldPersistTaps="handled"
        refreshControl={<RefreshControl {...refresh} />}
        // Reaching the end of the list (or a first page shorter than the screen) loads the next page.
        onLayout={(e) => (viewport.current = e.nativeEvent.layout.height)}
        onScroll={({ nativeEvent: { layoutMeasurement, contentOffset, contentSize } }) => {
          if (layoutMeasurement.height + contentOffset.y >= contentSize.height - 200) loadMore()
        }}
        onContentSizeChange={(_, height) => viewport.current > 0 && height <= viewport.current + 200 && loadMore()}
        scrollEventThrottle={100}
        contentContainerStyle={styles.content}
      >
        {notice && (
          <Tile>
            <Text style={[type.subheadline, styles.row, { color: colors.red }]} accessibilityLiveRegion="polite">{notice}</Text>
            {retry && (
              <Pressable accessibilityRole="button" onPress={() => begin(retry)} style={styles.row}>
                <Text style={[type.body, { color: colors.accentText }]}>Retry starting “{retry.title}”</Text>
              </Pressable>
            )}
          </Tile>
        )}
        {body}
      </ScrollView>
      <ScrollEdge edge="top" height={SHEET_TOP_EDGE} />
      </View>
      {start.isStarting && (
        <View style={styles.overlay} pointerEvents="none" accessibilityLiveRegion="polite">
          <View style={[styles.starting, { backgroundColor: colors.material }]}>
            <InlineBone width={20} height={20} radius={10} />
            <Text style={[type.body, { color: colors.secondary }]}>Starting…</Text>
          </View>
        </View>
      )}
    </View>
  )
}

/** Like a Schedules row: title, then level and group badges with when it meets (today's times when planned today). */
function ScheduleRow({ schedule, today, onPress }: { schedule: StartableSchedule; today: string | null; onPress: () => void }) {
  const live = schedule.live_session_id !== null
  const { when, times } = timing(schedule)
  const todayTimes = today ? timesOn(schedule, today) : ''
  const meta = todayTimes ? scheduleMeta(schedule, todayTimes) : scheduleMeta(schedule, times, when)
  return (
    <View style={{ opacity: schedule.can_start ? 1 : 0.4 }}>
      <Row title={schedule.title} meta={<ScheduleMeta {...meta} />} trailing={live ? <LiveBadge /> : null}
        label={scheduleRowLabel(schedule, { when: todayTimes ? 'Today' : when, times: todayTimes || times, live })}
        onPress={schedule.can_start ? onPress : undefined} />
    </View>
  )
}

/** Matches StartSessionScreen section header + grouped ScheduleRow tile. */
function StartSchedulesSkeleton({ rows, label, compact }: { rows: number; label: string; compact?: boolean }) {
  const widths = ['64%', '50%', '72%', '56%'] as const
  return (
    <View accessible accessibilityLabel={label} style={compact ? styles.skeletonPager : styles.skeletonSection}>
      {!compact && (
        <View style={styles.skeletonHeading}>
          <BoneLine height={22} size={14} width={96} />
          <BoneLine height={16} size={11} width={18} />
        </View>
      )}
      <Tile>
        {Array.from({ length: rows }).map((_, i) => (
          <View key={i} style={styles.skeletonRow}>
            <BoneLine height={20} size={14} width={widths[i % widths.length]} />
            <View style={styles.skeletonMeta}>
              <Bone style={styles.skeletonBadge} />
              <Bone style={styles.skeletonBadgeWide} />
            </View>
          </View>
        ))}
      </Tile>
    </View>
  )
}

const styles = StyleSheet.create({
  content: { paddingHorizontal: 16, paddingTop: 4, paddingBottom: 32 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 44, paddingHorizontal: 16, paddingVertical: 11 },
  retry: { alignItems: 'center', paddingVertical: 14 },
  footer: { textAlign: 'center', marginTop: 12 },
  pager: { padding: 24 },
  overlay: { ...StyleSheet.absoluteFill, alignItems: 'center', justifyContent: 'center' },
  starting: { padding: 20, borderRadius: 16, alignItems: 'center', gap: 8 },
  skeletonSection: { gap: 8 },
  skeletonPager: { paddingTop: 12 },
  skeletonHeading: { flexDirection: 'row', alignItems: 'baseline', justifyContent: 'space-between', paddingHorizontal: 4 },
  skeletonRow: { paddingHorizontal: 16, paddingVertical: 12, minHeight: 56, gap: 6 },
  skeletonMeta: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  skeletonBadge: { width: 48, height: 22, borderRadius: 11 },
  skeletonBadgeWide: { width: 88, height: 22, borderRadius: 11 },
})
