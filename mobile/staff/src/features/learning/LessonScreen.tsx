import { useEffect, useState, type ReactNode } from 'react'
import { Platform as RNPlatform, Pressable, RefreshControl, ScrollView, StyleSheet, TextInput, View } from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { wallClock } from '../../core/clock.ts'
import { BottomBarBlur, ScrollEdge, StatusBarBlur } from '../../platform/chrome/StatusBarBlur'
import { SHEET_TOP_EDGE } from '../../platform/chrome/scrollEdgeLayout.ts'
import { Artwork } from '../../design/artwork/Artwork.tsx'
import { Bone, BoneLine, InlineBone, Notice, Text } from '../../design/components.tsx'
import { SheetIdentity } from '../../design/SheetIdentity.tsx'
import { useThemeColors as useColors } from '../../design/colors.ts'
import { themes, useTheme } from '../../design/theme.ts'
import { FONTS } from '../../design/fonts.ts'
import { type } from '../../design/type.ts'
import { FeatureIcon } from '../../platform/chrome/FeatureIcon.tsx'
import { dayTime } from '../students/format.ts'
import { useModel } from '../sessions/screens/hooks.ts'
import type { MenuItem, SessionsPlatform } from '../sessions/screens/platform.ts'
import { useRefresh } from '../sessions/screens/SessionsHomeScreen.tsx'
import { addDays } from '../teaching/calendar.ts'
import { shortDate } from '../teaching/groups.ts'
import { Empty, SectionTitle, ActionButton } from '../teaching/ui.tsx'
import { WhenField } from '../teaching/WhenField'
import type { DraftItem, LessonAsset, Publication } from './contract.ts'
import { stateTint } from './LearningScreen.tsx'
import type { LessonModel, Outcome } from './models.ts'
import { ASSET_STATUS, draftStatus, formatDuration, lessonStats, liveRevision, programParts, materialBlocks, publishBlockers, rowStatus, scheduleInput, STATE_LABEL } from './present.ts'

export type Platform = Pick<SessionsPlatform, 'Header' | 'Sheet' | 'present' | 'useBottomInset' | 'GlassButton' | 'Menu' | 'PillMenu'>

/** The server schedules publication in Cairo time, as the web does. */
export const ACADEMY_ZONE = 'Africa/Cairo'

/**
 * delivery.html Lesson delivery: the lesson's live version and working draft side by side, review and feedback,
 * the manager's publication schedule, the draft's materials with upload state, and release settings. The main action
 * is role-aware: instructors send for review; managers publish (after a readiness review) or restore an archived
 * lesson. Edit is a bar button beside the options menu (history, student access, saved versions, archive); managers'
 * feedback and schedule flank the main action. The server decides everything.
 */
export function LessonScreen({ model, path, onEdit, onHistory, onAccess, platform }: {
  model: LessonModel
  /** Program and section, from the catalog row when known. */
  path: string | null
  onEdit: () => void
  onHistory: () => void
  onAccess: () => void
  platform: Platform
}) {
  const theme = useTheme()
  const colors = useColors()
  useModel(model)
  const [message, setMessage] = useState<{ text: string; tone: 'good' | 'warning'; retry?: boolean } | null>(null)
  const [sheet, setSheet] = useState<'schedule' | 'feedback' | 'changes' | null>(null)
  // The schedule sheet grows while its inline time wheel is open.
  const [timeWheel, setTimeWheel] = useState(false)
  useEffect(() => {
    if (model.state.kind === 'idle') void model.load()
  }, [model])
  useEffect(() => {
    if (model.detail?.actions.schedule && model.publicationState.kind === 'idle') void model.loadPublication()
  }, [model, model.detail?.actions.schedule, model.publicationState.kind])
  // Uploads still processing are rechecked while this screen is open (no background guarantee).
  const pendingAssets = (model.detail?.assets ?? []).filter((a) => a.status === 'uploading' || a.status === 'processing').map((a) => a.id).join()
  useEffect(() => {
    if (!pendingAssets) return
    const timer = setInterval(() => { for (const id of pendingAssets.split(',')) void model.refreshAsset(id) }, 15_000)
    return () => clearInterval(timer)
  }, [model, pendingAssets])
  const refresh = useRefresh(() => model.dirty ? Promise.resolve() : model.load())
  const bottom = platform.useBottomInset()
  // iOS: the bar is transparent over the page (`overlayHeader`); the safe area's top includes it.
  const safeTop = useSafeAreaInsets().top
  const overlayTop = RNPlatform.OS === 'ios' ? safeTop : 0
  const detail = model.detail
  const title = model.draft?.title || 'Lesson'

  const report = (outcome: Outcome | null, done: string) => {
    if (!outcome) return
    if (outcome.ok) return setMessage({ text: done, tone: 'good' })
    setMessage({ text: outcome.message, tone: 'warning', retry: outcome.uncertain })
  }
  // The bar's pull-down menu (UIMenu on iOS, a dropdown on Android). Edit has its own bar button and feedback sits in
  // the bottom bar, so the menu keeps the record's secondary actions.
  const options = (): MenuItem[] => {
    if (!detail) return []
    const a = detail.actions
    const browse: MenuItem[] = [
      { key: 'history', title: 'Version history', icon: 'clock-01', onPress: onHistory },
      ...(detail.published_revision > 0 ? [{ key: 'access', title: 'Student access', icon: 'user-group', onPress: onAccess }] : []),
    ]
    const work: MenuItem[] = a.save_version ? [{ key: 'save', title: 'Save version', icon: 'checkmark-circle-02', onPress: async () => report(await model.saveVersion(), 'Version saved.') }] : []
    const danger: MenuItem[] = a.archive ? [{ key: 'archive', title: 'Archive lesson', icon: 'archive-02', destructive: true, onPress: () => confirmArchive() }] : []
    return [browse, work, danger].filter((group) => group.length).flatMap((group, i) => (i ? [{ key: `d${i}`, divider: true as const }, ...group] : group))
  }
  const confirmArchive = () => platform.present({
    style: 'alert', title: 'Archive this lesson?', message: 'Students lose it from the curriculum. A manager can restore it as a draft.',
    actions: [{ title: 'Cancel', role: 'cancel' }, { title: 'Archive', role: 'destructive', onPress: async () => report(await model.act('archive'), 'Lesson archived.') }],
  })
  const menu = options()
  const header = (
    <platform.Header title="Lesson"
      secondary={detail && model.editable ? { title: 'Edit lesson', icon: 'hugeicons-pencil-edit-02', onPress: onEdit } : undefined}
      trailing={detail && menu.length ? { title: 'Lesson options', icon: 'hugeicons-more-horizontal', menu } : undefined} />
  )

  if (!detail || !model.draft) {
    return (
      <View style={[styles.fill, { backgroundColor: theme.canvas }]}>
        {header}
        {model.state.kind === 'failed' ? <Empty text={model.state.message} action="Retry" onAction={() => void model.load()} /> : <LessonSkeleton top={overlayTop + 16} />}
      </View>
    )
  }

  const manager = detail.actions.publish
  const archived = detail.state === 'archived'
  const status = draftStatus(detail)
  const live = liveRevision(detail)
  const statusColor = stateTint(status === 'Published' ? 'published' : status === 'In review' || status === 'Changes requested' ? 'review' : 'draft', colors)
  const breadcrumb = path ?? detail.program.label
  const blockers = publishBlockers(model.draft, detail.assets)
  const schedule = model.publication?.schedule
  const pendingSchedule = schedule?.state === 'pending' ? schedule : null
  const latestFeedback = detail.feedback.at(-1)
  const assets = new Map(detail.assets.map((a) => [a.id, a]))
  const transfers = detail.assets.filter((a) => a.status !== 'ready')
  const stats = lessonStats(model.draft.items, assets)
  const description = model.draft.description?.trim()
  const prerequisites = model.draft.prerequisites?.length ?? 0
  const program = programParts(detail.program)
  const at = (iso: string) => dayTime(iso, ACADEMY_ZONE)
  const publish = () => platform.present({
    style: 'alert', title: detail.published_version ? 'Publish changes?' : 'Publish lesson?',
    message: 'Students with access see this version.',
    actions: [{ title: 'Cancel', role: 'cancel' }, { title: 'Publish', onPress: async () => report(await model.act('publish'), 'Published.') }],
  })
  let main: { title: string; onPress?: () => void } = { title: 'Published' }
  if (archived) main = detail.actions.restore ? { title: 'Restore draft', onPress: async () => report(await model.act('restore'), 'Restored as a draft.') } : { title: 'Archived' }
  else if (manager) {
    if (detail.changed || !detail.published_version) main = { title: detail.published_version ? 'Publish changes' : 'Publish lesson', onPress: blockers.length ? undefined : publish }
  } else if (detail.in_review) main = { title: 'In review' }
  else if (detail.changed || !detail.published_version) {
    main = { title: 'Send for review', onPress: detail.actions.submit ? async () => report(await model.act('submit'), 'Sent for review.') : undefined }
  }
  // Managers reviewing a lesson choose between a note and sending it back; otherwise the button writes a note.
  const feedback = detail.actions.request_changes && !archived
  const feedbackMenu: MenuItem[] = [
    { key: 'feedback', title: 'Send feedback', icon: 'bubble-chat', onPress: () => setSheet('feedback') },
    { key: 'changes', title: 'Request changes', icon: 'arrow-turn-backward', onPress: () => setSheet('changes') },
  ]

  return (
    <View style={[styles.fill, { backgroundColor: theme.canvas }]}>
      {header}
      <ScrollView contentContainerStyle={[styles.content, { paddingTop: overlayTop + 16, paddingBottom: bottom + 110 }]}
        scrollIndicatorInsets={{ top: overlayTop }}
        refreshControl={<RefreshControl refreshing={refresh.refreshing} onRefresh={refresh.onRefresh} tintColor={colors.secondary} />}>
        {!!breadcrumb && (
          <Text variant="small" color={colors.secondary} numberOfLines={1} ellipsizeMode="middle" accessibilityLabel={breadcrumb} style={styles.breadcrumb}>
            {breadcrumb}
          </Text>
        )}
        <Artwork banner artwork={detail.artwork} artwork_color={detail.artwork_color}
          fallback={(
            <View style={styles.plainHeader}>
              <Text variant="pageTitle" style={styles.lessonTitle} accessibilityRole="header">{title}</Text>
              <View style={styles.statusLine}>
                <Text variant="small" color={statusColor}>{status}</Text>
                {live && (
                  <View style={styles.liveVersion} accessible accessibilityLabel={live.spoken}>
                    <Text variant="small" color={colors.secondary}>{live.short}</Text>
                    <View style={[styles.liveDot, { backgroundColor: colors.green }]} importantForAccessibility="no" accessibilityElementsHidden />
                  </View>
                )}
              </View>
            </View>
          )}>
          <Text variant="pageTitle" color="#ffffff" style={styles.lessonTitle} accessibilityRole="header">{title}</Text>
          <View style={styles.statusLine}>
            <Text variant="small" color="#ffffff">{status}</Text>
            {live && (
              <View style={styles.liveVersion} accessible accessibilityLabel={live.spoken}>
                <Text variant="small" color="#ffffff">{live.short}</Text>
                <View style={[styles.liveDot, { backgroundColor: themes.dark.accent }]} importantForAccessibility="no" accessibilityElementsHidden />
              </View>
            )}
          </View>
        </Artwork>
        <Stats items={[
          { label: stats.videos === 1 ? 'Video' : 'Videos', value: String(stats.videos) },
          { label: 'Runtime', value: stats.runtime ?? '–' },
          { label: stats.assessments === 1 ? 'Assessment' : 'Assessments', value: String(stats.assessments) },
        ]} />
        {!!description && <Text variant="callout" color={colors.secondary} numberOfLines={4} style={styles.description}>{description}</Text>}
        {message && (
          <Notice icon={message.tone === 'good' ? 'checkmark-circle-02' : 'alert-02'} tone={message.tone === 'good' ? 'info' : 'warning'} title={message.text}
            action={message.retry ? 'Retry' : 'Dismiss'} onAction={message.retry ? async () => report(await model.retry(), 'Done.') : () => setMessage(null)} />
        )}
        {detail.program.closed && <Notice icon="archive-02" title="This academic year is closed. The lesson is read-only." />}
        {manager && blockers.length > 0 && (detail.changed || !detail.published_version) && !archived && (
          <Notice icon="alert-02" tone="warning" title={blockers[0]!} detail={blockers[1]} />
        )}
        {((detail.changed && detail.published_version > 0 && !archived) || pendingSchedule || schedule?.state === 'stopped' || detail.in_review || latestFeedback) && <Box>
          {detail.changed && detail.published_version > 0 && !archived && <Line icon="edit-02" title="Unpublished changes" detail={`Updated ${at(detail.updated_at)}`} />}
          {pendingSchedule && <Line icon="calendar-03" title="Scheduled publication" detail={at(pendingSchedule.scheduled_for)} onPress={detail.actions.schedule ? () => setSheet('schedule') : undefined} />}
          {schedule?.state === 'stopped' && <Line icon="alert-02" title="Scheduled publication stopped" detail={schedule.reason ?? 'Check the lesson and schedule again.'} onPress={() => setSheet('schedule')} />}
          {detail.in_review && <Line icon="bubble-chat" title="Review requested" detail={detail.review_requested_at ? at(detail.review_requested_at) : null} />}
          {latestFeedback && <Line icon="bubble-chat" title="Manager feedback" detail={latestFeedback.body} />}
        </Box>}
        <SectionTitle gap={12} title={detail.changed || !detail.published_version ? 'Working draft' : 'Published material'}
          trailing={<Pressable accessibilityRole="button" onPress={onHistory} hitSlop={8}><Text variant="callout" color={theme.accentText}>History</Text></Pressable>} />
        {transfers.length > 0 && (
          <Box>
            {transfers.map((a) => <Line key={a.id} icon="upload-04" title={a.name} detail={`${ASSET_STATUS[a.status] ?? a.status}${a.attached ? '' : ' · Not in the draft'}`}
              trailing={a.status === 'processing' || a.status === 'uploading' ? <InlineBone width={18} height={18} radius={9} label={ASSET_STATUS[a.status] ?? a.status} /> : undefined} />)}
          </Box>
        )}
        <Materials items={model.draft.items} assets={assets} />
        <SectionTitle gap={12} title="Release settings" />
        <Box>
          <Line icon="graduation-cap" title="Program" detail={[program.level, program.track].filter(Boolean).join(' · ')} />
          <Line icon="clock-01" title="Explanation access" detail={`${model.draft.access_days} ${model.draft.access_days === 1 ? 'day' : 'days'}`} />
          {prerequisites > 0 && <Line icon="square-lock-02" title="Prerequisites" detail={`${prerequisites} ${prerequisites === 1 ? 'requirement' : 'requirements'}`} />}
          {!!model.draft.coupon_type_id && <Line icon="ticket-01" title="Coupon" detail="Required to unlock" />}
        </Box>
        {detail.feedback.length > 1 && (
          <>
            <SectionTitle gap={12} title="Feedback" />
            <Box>{detail.feedback.slice().reverse().map((f) => <Line key={f.id} title={f.body} detail={at(f.created_at)} />)}</Box>
          </>
        )}
      </ScrollView>
      {/* Soft scroll edges under the transparent bar and behind the action bar, as on the main pages. */}
      <StatusBarBlur />
      <BottomBarBlur height={bottom + 76} />
      <View style={[styles.footer, { paddingBottom: bottom + 10 }]}>
        {feedback && (detail.in_review
          ? (
            <platform.Menu items={feedbackMenu} accessibilityLabel="Feedback">
              <platform.GlassButton icon="hugeicons-bubble-chat" accessibilityLabel="Feedback" diameter={48} />
            </platform.Menu>
          )
          : <platform.GlassButton icon="hugeicons-bubble-chat" accessibilityLabel="Send feedback" diameter={48} onPress={() => setSheet('feedback')} />)}
        <View style={styles.fill}>
          {main.onPress
            ? <ActionButton title={main.title} prominent busy={model.busy} onPress={() => main.onPress?.()} />
            : (
              // A state, not a dead button: full-contrast text on the tile, announced as text.
              <View accessible accessibilityRole="text" accessibilityLabel={main.title} style={[styles.state, { backgroundColor: colors.tile, borderColor: colors.separator }]}>
                <Text variant="title" color={colors.label}>{main.title}</Text>
              </View>
            )}
        </View>
        {detail.actions.schedule && !archived
          ? <platform.GlassButton icon="hugeicons-calendar-03" accessibilityLabel={pendingSchedule ? 'Reschedule publication' : 'Schedule publication'} diameter={48} onPress={() => setSheet('schedule')} />
          : detail.published_revision > 0 ? <platform.GlassButton icon="hugeicons-user-group" accessibilityLabel="Student access" diameter={48} onPress={onAccess} /> : null}
      </View>
      <platform.Sheet visible={!!sheet} detent={sheet === 'schedule' ? { height: scheduleHeight(schedule) + (timeWheel ? WHEEL : 0) } : 'medium'} onDismiss={() => { setSheet(null); setTimeWheel(false) }}>
        {sheet === 'schedule' && <SchedulePage model={model} platform={platform} wheel={timeWheel} onWheel={setTimeWheel} onClose={() => setSheet(null)} onDone={(text) => { setSheet(null); setMessage({ text, tone: 'good' }) }} />}
        {(sheet === 'feedback' || sheet === 'changes') && (
          <FeedbackPage title={sheet === 'changes' ? 'Request changes' : 'Send feedback'} lessonTitle={model.draft?.title} platform={platform} busy={model.busy} onClose={() => setSheet(null)}
            onSend={async (text) => {
              const outcome = await model.act(sheet === 'changes' ? 'request_changes' : 'feedback', text)
              if (outcome?.ok) setSheet(null)
              report(outcome, sheet === 'changes' ? 'Changes requested.' : 'Feedback sent.')
            }} />
        )}
      </platform.Sheet>
    </View>
  )
}

/** Key figures under the banner, as equal columns in one card. */
function Stats({ items }: { items: { label: string; value: string }[] }) {
  const colors = useColors()
  return (
    <View style={[styles.box, styles.stats, { backgroundColor: colors.tile, borderColor: colors.separator }]}>
      {items.map((item, i) => (
        <View key={item.label} style={styles.statRow}>
          {i > 0 && <View style={[styles.statDivider, { backgroundColor: colors.separator }]} />}
          <View style={styles.stat} accessible accessibilityLabel={`${item.label}, ${item.value}`}>
            <Text variant="title" numberOfLines={1}>{item.value}</Text>
            <Text variant="small" color={colors.secondary} numberOfLines={1}>{item.label}</Text>
          </View>
        </View>
      ))}
    </View>
  )
}

/** The draft's materials in order: videos with their attached documents, assessments with their answers. */
export function Materials({ items, assets, onItem, reorder, onMove }: {
  items: readonly DraftItem[]; assets: Map<string, LessonAsset>; onItem?: (item: DraftItem, index: number) => void
  reorder?: boolean; onMove?: (index: number, delta: -1 | 1) => void
}) {
  const colors = useColors()
  const blocks = materialBlocks(items)
  if (!blocks.length) return <Empty text="No materials yet" />
  return (
    <Box>
      {blocks.map((block, index) => (
        <View key={block.item.id}>
          <MaterialLine item={block.item} asset={block.item.asset_id ? assets.get(block.item.asset_id) : undefined} onPress={onItem && !reorder ? () => onItem(block.item, index) : undefined}
            trailing={reorder && onMove ? (
              <View style={styles.move}>
                <Pressable accessibilityRole="button" accessibilityLabel={`Move ${block.item.title} up`} disabled={index === 0} hitSlop={6} onPress={() => onMove(index, -1)} style={{ opacity: index === 0 ? 0.3 : 1 }}>
                  <FeatureIcon name="arrow-up-01" size={20} color={colors.label} />
                </Pressable>
                <Pressable accessibilityRole="button" accessibilityLabel={`Move ${block.item.title} down`} disabled={index === blocks.length - 1} hitSlop={6} onPress={() => onMove(index, 1)} style={{ opacity: index === blocks.length - 1 ? 0.3 : 1 }}>
                  <FeatureIcon name="arrow-down-01" size={20} color={colors.label} />
                </Pressable>
              </View>
            ) : undefined} />
          {block.children.map((child) => (
            <View key={child.id} style={styles.child}>
              <MaterialLine item={child} asset={child.asset_id ? assets.get(child.asset_id) : undefined} small
                onPress={onItem && !reorder ? () => onItem(child, index) : undefined} />
            </View>
          ))}
        </View>
      ))}
    </Box>
  )
}

const KIND: Record<DraftItem['kind'], { icon: string; label: string }> = {
  explanation: { icon: 'video-01', label: 'Video' },
  document: { icon: 'file-02', label: 'Document' },
  assessment: { icon: 'file-edit', label: 'Assessment' },
  answer: { icon: 'file-02', label: 'Answer' },
}

function MaterialLine({ item, asset, onPress, small, trailing }: { item: DraftItem; asset?: LessonAsset; onPress?: () => void; small?: boolean; trailing?: ReactNode }) {
  const colors = useColors()
  const kind = item.kind === 'assessment' ? (item.assessment_kind === 'exam' ? 'Exam' : 'Assignment') : item.attached ? 'Attached document' : KIND[item.kind].label
  const state = asset && asset.status !== 'ready' ? ASSET_STATUS[asset.status] ?? asset.status : null
  const duration = asset ? formatDuration(asset.duration_seconds) : null
  const detail = [kind, duration, state].filter(Boolean).join(' · ')
  const body = (
    <>
      <View style={[small ? styles.iconSmall : styles.icon, { backgroundColor: colors.fill }]}>
        <FeatureIcon name={item.kind === 'assessment' && item.assessment_kind === 'exam' ? 'clock-01' : KIND[item.kind].icon} size={small ? 17 : 21} color={colors.label} />
      </View>
      <View style={styles.text}>
        <Text variant={small ? 'callout' : 'title'} numberOfLines={2}>{item.title}</Text>
        <Text variant="small" color={state ? colors.orange : colors.secondary}>{detail}</Text>
      </View>
      {trailing}
      {onPress && <FeatureIcon name="more-horizontal" size={18} color={colors.secondary} />}
    </>
  )
  if (!onPress) return <View style={styles.line} accessible accessibilityLabel={`${item.title}, ${detail}`}>{body}</View>
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={`${item.title}, ${detail}`} accessibilityHint="Material actions" onPress={onPress}
      style={({ pressed }) => [styles.line, pressed && { backgroundColor: colors.fill }]}>
      {body}
    </Pressable>
  )
}

export function Box({ children }: { children: ReactNode }) {
  const colors = useColors()
  const rows = (Array.isArray(children) ? children.flat() : [children]).filter(Boolean)
  return (
    <View style={[styles.box, { backgroundColor: colors.tile, borderColor: colors.separator }]}>
      {rows.map((row, i) => (
        <View key={i}>
          {i > 0 && <View style={[styles.hairline, { backgroundColor: colors.separator }]} />}
          {row}
        </View>
      ))}
    </View>
  )
}

export function Line({ icon, title, detail, onPress, trailing, danger }: { icon?: string; title: string; detail?: string | null; onPress?: () => void; trailing?: ReactNode; danger?: boolean }) {
  const colors = useColors()
  const body = (
    <>
      {icon && <View style={[styles.icon, { backgroundColor: colors.fill }]}><FeatureIcon name={icon} size={20} color={danger ? colors.red : colors.label} /></View>}
      <View style={styles.text}>
        <Text variant="title" numberOfLines={3} color={danger ? colors.red : undefined}>{title}</Text>
        {!!detail && <Text variant="small" color={colors.secondary} numberOfLines={4}>{detail}</Text>}
      </View>
      {trailing}
      {onPress && !danger && <FeatureIcon name="chevron-right" size={16} color={colors.secondary} />}
    </>
  )
  if (!onPress) return <View style={styles.line} accessible accessibilityLabel={[title, detail].filter(Boolean).join(', ')}>{body}</View>
  return <Pressable accessibilityRole="button" onPress={onPress} style={({ pressed }) => [styles.line, pressed && { backgroundColor: colors.fill }]}>{body}</Pressable>
}

const WEEK = 7 * 86_400_000
const FIVE_MINUTES = 300_000
const pad = (n: number) => String(n).padStart(2, '0')
/** Every quarter hour of the day, for the Android menus. */
const QUARTERS = Array.from({ length: 96 }, (_, i) => `${pad(Math.floor(i / 4))}:${pad((i % 4) * 15)}`)

/** Cairo wall date and time of an instant ("YYYY-MM-DD", "HH:MM"). */
function cairo(at: Date) {
  return {
    date: at.toLocaleDateString('en-CA', { timeZone: ACADEMY_ZONE }),
    time: at.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit', hourCycle: 'h23', timeZone: ACADEMY_ZONE }),
  }
}

/** The schedule sheet fits its content: two picker rows, plus the current schedule and Cancel when one is open. */
/** The inline time wheel's height. */
const WHEEL = 216

function scheduleHeight(schedule: Publication['schedule'] | undefined) {
  const open = schedule?.state === 'pending' || schedule?.state === 'stopped'
  return open ? 380 : 240
}

/**
 * Managers: schedule, reschedule or cancel publication at an academy-local (Cairo) date and time, as the web's dialog:
 * a new schedule starts a week out on the next five minutes, the server refuses past times, unsaved edits save first
 * and the server saves a version when there is none. The server's worker publishes; nothing here claims it happened.
 * iOS uses the system's compact date and time pickers; Android picks from menus.
 */
function SchedulePage({ model, platform, wheel, onWheel, onClose, onDone }: {
  model: LessonModel; platform: Platform; wheel: boolean; onWheel: (open: boolean) => void; onClose: () => void; onDone: (text: string) => void
}) {
  const theme = useTheme()
  const colors = useColors()
  useModel(model)
  const schedule = model.publication?.schedule
  const open = schedule?.state === 'pending' || schedule?.state === 'stopped' ? schedule : null
  const start = cairo(open ? new Date(open.scheduled_for) : new Date(Math.ceil((Date.now() + WEEK) / FIVE_MINUTES) * FIVE_MINUTES))
  const today = cairo(new Date()).date
  const [date, setDate] = useState(start.date)
  const [time, setTime] = useState(start.time)
  const [error, setError] = useState<string | null>(null)
  const valid = scheduleInput(date, time)
  const loading = model.publicationState.kind === 'loading' && !model.publication
  const failure = model.publicationState.kind === 'failed' ? model.publicationState.message : null
  const failed = failure !== null
  const run = async (outcome: Outcome | null, done: string) => {
    if (!outcome) return
    if (outcome.ok) return onDone(done)
    setError(outcome.message)
  }
  const submit = async () => {
    if (!valid) return
    // A past time is refused by the server (it knows Cairo's offset), with the web's message.
    setError(null)
    await run(await model.schedulePublication(valid.date, valid.time), open ? 'Publication rescheduled.' : 'Publication scheduled.')
  }
  const dates = [...new Set([date, ...Array.from({ length: 120 }, (_, i) => addDays(today, i))])].sort()
  const times = QUARTERS.includes(time) ? QUARTERS : [...QUARTERS, time].sort()
  const pick = (label: string, title: string, options: { key: string; title: string }[], current: string, onPick: (key: string) => void) => (
    <platform.PillMenu title={title} accessibilityLabel={`${label}, ${title}`}
      items={options.map((o) => ({ key: o.key, title: o.title, checked: o.key === current, onPress: () => onPick(o.key) }))} />
  )
  const longDate = (day: string) => `${shortDate(day)} ${day.slice(0, 4)}`
  return (
    <View style={[styles.fill, { backgroundColor: theme.canvas }]}>
      <platform.Header title={open ? 'Reschedule' : 'Publication'} leading={{ title: 'Close', role: 'cancel', onPress: onClose }}
        trailing={loading || failed ? undefined : { title: open ? 'Save' : 'Schedule', role: 'confirm', disabled: !valid || model.busy, busy: model.busy, onPress: () => void submit() }} />
      <View style={styles.fill}>
      <ScrollView contentContainerStyle={styles.sheet}>
        <SheetIdentity title={open ? 'Reschedule' : 'Publication'} name={model.draft?.title} />
        {loading ? <ScheduleSheetSkeleton /> : failed ? (
          <Notice icon="cloud-off" title={failure!} action="Retry" onAction={() => void model.loadPublication()} />
        ) : (
          <>
            {error && <Notice icon="alert-02" tone="warning" title={error} />}
            {open && (
              <Box>
                <Line icon={open.state === 'stopped' ? 'alert-02' : 'calendar-03'} title={open.state === 'stopped' ? 'Publication stopped' : 'Currently scheduled'}
                  detail={open.state === 'stopped' ? open.reason : dayTime(open.scheduled_for, ACADEMY_ZONE)} />
              </Box>
            )}
            <Box>
              <View style={styles.pickRow}>
                <Text variant="title">Date</Text>
                <WhenField mode="date" value={date} minimum={today} label="Date" onChange={setDate}
                  fallback={pick('Date', longDate(date), dates.map((d) => ({ key: d, title: longDate(d) })), date, setDate)} />
              </View>
              <View style={styles.pickRow}>
                <Text variant="title">Time</Text>
                {RNPlatform.OS === 'ios' ? (
                  // The compact picker's wheel popover opens below its capsule and has no room at the foot of this short
                  // sheet, so the capsule toggles an inline wheel instead (as Calendar's time rows do).
                  <Pressable accessibilityRole="button" accessibilityLabel={`Time, ${wallClock(time)}`} accessibilityState={{ expanded: wheel }}
                    onPress={() => onWheel(!wheel)} style={[styles.capsule, { backgroundColor: colors.fill }]}>
                    <Text variant="title" color={wheel ? theme.accentText : colors.label}>{wallClock(time)}</Text>
                  </Pressable>
                ) : (
                  <WhenField mode="time" value={time} label="Time" onChange={setTime}
                    fallback={pick('Time', wallClock(time), times.map((t) => ({ key: t, title: wallClock(t) })), time, setTime)} />
                )}
              </View>
              {wheel && <View style={styles.wheel}><WhenField wheel mode="time" value={time} label="Time" onChange={setTime} fallback={null} /></View>}
            </Box>
            {open && (
              <Box>
                <Line icon="cancel-01" title="Cancel schedule" danger onPress={() => platform.present({
                  style: 'alert', title: 'Cancel the scheduled publication?',
                  actions: [{ title: 'Keep', role: 'cancel' }, { title: 'Cancel schedule', role: 'destructive', onPress: async () => run(await model.cancelPublication(), 'Schedule cancelled.') }],
                })} />
              </Box>
            )}
          </>
        )}
      </ScrollView>
      <ScrollEdge edge="top" height={SHEET_TOP_EDGE} />
      </View>
    </View>
  )
}

function FeedbackPage({ title, lessonTitle, platform, busy, onClose, onSend }: {
  title: string; lessonTitle?: string; platform: Platform; busy: boolean; onClose: () => void; onSend: (text: string) => void
}) {
  const theme = useTheme()
  const colors = useColors()
  const [text, setText] = useState('')
  return (
    <View style={[styles.fill, { backgroundColor: theme.canvas }]}>
      <platform.Header title={title} leading={{ title: 'Cancel', role: 'cancel', onPress: onClose }}
        trailing={{ title: 'Send', role: 'confirm', disabled: !text.trim() || busy, busy, onPress: () => onSend(text) }} />
      <View style={styles.sheet}>
        <SheetIdentity title={title} name={lessonTitle} />
        <TextInput value={text} onChangeText={setText} placeholder="Feedback" accessibilityLabel="Feedback" multiline maxLength={5000} autoFocus
          placeholderTextColor={colors.secondary} style={[type.field, styles.input, styles.area, { color: colors.label, backgroundColor: colors.tile, borderColor: colors.separator }]} />
      </View>
    </View>
  )
}

/** Matches LessonScreen's breadcrumb, header banner, 3-column stats card, materials list, and release settings. */
function LessonSkeleton({ top }: { top: number }) {
  const colors = useColors()
  return (
    <View accessible accessibilityLabel="Loading lesson" style={[styles.content, { paddingTop: top }]}>
      <BoneLine height={18} size={11} width="46%" />
      <Bone style={styles.skeletonBanner} />
      <View style={[styles.box, styles.stats, { backgroundColor: colors.tile, borderColor: colors.separator }]}>
        {[0, 1, 2].map((i) => (
          <View key={i} style={styles.statRow}>
            {i > 0 && <View style={[styles.statDivider, { backgroundColor: colors.separator }]} />}
            <View style={styles.stat}>
              <BoneLine height={22} size={15} width={36} />
              <BoneLine height={16} size={11} width={56} />
            </View>
          </View>
        ))}
      </View>
      <BoneLine height={24} size={14} width={120} />
      <Box>
        {(['64%', '52%', '70%'] as const).map((w, i) => (
          <View key={i} style={styles.line}>
            <Bone style={styles.icon} />
            <View style={styles.text}>
              <BoneLine height={20} size={14} width={w} />
              <BoneLine height={16} size={11} width="38%" />
            </View>
          </View>
        ))}
      </Box>
    </View>
  )
}

/** Matches SchedulePage's grouped Date and Time rows. */
function ScheduleSheetSkeleton() {
  return (
    <View accessible accessibilityLabel="Loading schedule">
      <Box>
        {[88, 72].map((w, i) => (
          <View key={i} style={styles.pickRow}>
            <BoneLine height={20} size={14} width={48} />
            <Bone style={{ width: w, height: 32, borderRadius: 16 }} />
          </View>
        ))}
      </Box>
    </View>
  )
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  content: { paddingHorizontal: 16, paddingTop: 16, gap: 10 },
  breadcrumb: { marginBottom: 4 },
  plainHeader: { gap: 5 },
  lessonTitle: { fontFamily: FONTS.pageTitle, fontSize: 20, lineHeight: 26 },
  statusLine: { flexDirection: 'row', alignItems: 'center', columnGap: 10, rowGap: 4, flexWrap: 'wrap' },
  liveVersion: { flexDirection: 'row', alignItems: 'center', gap: 5 },
  liveDot: { width: 6, height: 6, borderRadius: 3 },
  box: { borderRadius: 20, overflow: 'hidden', borderWidth: StyleSheet.hairlineWidth * 2 },
  hairline: { height: StyleSheet.hairlineWidth },
  state: { minHeight: 50, borderRadius: 25, borderWidth: StyleSheet.hairlineWidth * 2, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 16 },
  line: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 14, paddingVertical: 11, minHeight: 56 },
  child: { paddingLeft: 30 },
  icon: { width: 38, height: 38, borderRadius: 12, alignItems: 'center', justifyContent: 'center' },
  iconSmall: { width: 30, height: 30, borderRadius: 10, alignItems: 'center', justifyContent: 'center' },
  text: { flex: 1, minWidth: 0, gap: 2 },
  move: { flexDirection: 'row', gap: 14 },
  footer: { position: 'absolute', left: 0, right: 0, bottom: 0, flexDirection: 'row', alignItems: 'center', gap: 10, paddingHorizontal: 16, paddingTop: 10 },
  sheet: { padding: 16, gap: 12 },
  capsule: { minHeight: 36, paddingHorizontal: 12, borderRadius: 18, alignItems: 'center', justifyContent: 'center' },
  wheel: { alignItems: 'center', paddingVertical: 4 },
  pickRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12, paddingHorizontal: 14, minHeight: 56 },
  description: { marginHorizontal: 4 },
  stats: { flexDirection: 'row', paddingVertical: 12 },
  statRow: { flex: 1, flexDirection: 'row', alignItems: 'center' },
  statDivider: { width: StyleSheet.hairlineWidth * 2, alignSelf: 'stretch', marginVertical: 2 },
  stat: { flex: 1, alignItems: 'center', gap: 2, paddingHorizontal: 6 },
  input: { borderRadius: 14, borderWidth: StyleSheet.hairlineWidth * 2, paddingHorizontal: 14, minHeight: 48 },
  area: { minHeight: 160, paddingTop: 12, textAlignVertical: 'top' },
  skeletonBanner: { height: 108, borderRadius: 20 },
})

export { draftStatus, rowStatus, STATE_LABEL }
