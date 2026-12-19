import { useEffect, useState, type ReactNode } from 'react'
import { ActivityIndicator, Pressable, RefreshControl, ScrollView, StyleSheet, TextInput, View } from 'react-native'
import { Artwork } from '../../design/artwork/Artwork.tsx'
import { Notice, Text } from '../../design/components.tsx'
import { useThemeColors as useColors } from '../../design/colors.ts'
import { themes, useTheme } from '../../design/theme.ts'
import { FONTS } from '../../design/fonts.ts'
import { type } from '../../design/type.ts'
import { FeatureIcon } from '../../platform/chrome/FeatureIcon.tsx'
import { dayTime } from '../students/format.ts'
import { useModel } from '../sessions/screens/hooks.ts'
import type { HeaderProps, SessionsPlatform } from '../sessions/screens/platform.ts'
import { useRefresh } from '../sessions/screens/SessionsHomeScreen.tsx'
import { ActionButton, Empty, Pending, SectionTitle } from '../teaching/ui.tsx'
import type { DraftItem, LessonAsset } from './contract.ts'
import { stateTint } from './LearningScreen.tsx'
import type { LessonModel, Outcome } from './models.ts'
import { ASSET_STATUS, draftStatus, formatDuration, liveRevision, materialBlocks, publishBlockers, rowStatus, scheduleInput, STATE_LABEL } from './present.ts'

export type Platform = Pick<SessionsPlatform, 'Header' | 'Sheet' | 'present' | 'useBottomInset' | 'GlassButton'>

/** The server schedules publication in Cairo time, as the web does. */
export const ACADEMY_ZONE = 'Africa/Cairo'

/**
 * delivery.html Lesson delivery: the lesson's live version and working draft side by side, review and feedback,
 * the manager's publication schedule, the draft's materials with upload state, and release settings. The main action
 * is role-aware: instructors send for review; managers publish (after a readiness review) or restore an archived
 * lesson. Edit, history, student access, archive and saved versions are in the menu. The server decides everything.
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
  const [sheet, setSheet] = useState<'schedule' | 'feedback' | 'changes' | 'menu' | null>(null)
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
  const detail = model.detail
  const title = model.draft?.title || 'Lesson'

  const report = (outcome: Outcome | null, done: string) => {
    if (!outcome) return
    if (outcome.ok) return setMessage({ text: done, tone: 'good' })
    setMessage({ text: outcome.message, tone: 'warning', retry: outcome.uncertain })
  }
  // A sheet rather than a system dialog: Android dialogs hold three actions at most.
  const menu = () => setSheet('menu')
  const options = (): { title: string; icon: string; danger?: boolean; onPress: () => void }[] => {
    if (!detail) return []
    const a = detail.actions
    const then = (run: () => void) => () => { setSheet(null); run() }
    return [
      ...(model.editable ? [{ title: 'Edit lesson', icon: 'pencil-edit-02', onPress: then(onEdit) }] : []),
      { title: 'Version history', icon: 'clock-01', onPress: then(onHistory) },
      ...(detail.published_revision > 0 ? [{ title: 'Student access', icon: 'user-group', onPress: then(onAccess) }] : []),
      ...(a.save_version ? [{ title: 'Save version', icon: 'checkmark-circle-02', onPress: then(async () => report(await model.saveVersion(), 'Version saved.')) }] : []),
      ...(a.request_changes && detail.in_review ? [{ title: 'Request changes', icon: 'bubble-chat', onPress: () => setSheet('changes') }] : []),
      ...(a.request_changes ? [{ title: 'Send feedback', icon: 'bubble-chat', onPress: () => setSheet('feedback') }] : []),
      ...(a.archive ? [{ title: 'Archive lesson', icon: 'archive-02', danger: true, onPress: then(() => confirmArchive()) }] : []),
    ]
  }
  const confirmArchive = () => platform.present({
    style: 'alert', title: 'Archive this lesson?', message: 'Students lose it from the curriculum. A manager can restore it as a draft.',
    actions: [{ title: 'Cancel', role: 'cancel' }, { title: 'Archive', role: 'destructive', onPress: async () => report(await model.act('archive'), 'Lesson archived.') }],
  })
  const header = <platform.Header title="Lesson" trailing={detail ? { title: 'Lesson options', icon: 'hugeicons-more-horizontal', onPress: menu } : undefined} />

  if (!detail || !model.draft) {
    return (
      <View style={[styles.fill, { backgroundColor: theme.canvas }]}>
        {header}
        {model.state.kind === 'failed' ? <Empty text={model.state.message} action="Retry" onAction={() => void model.load()} /> : <Pending label="Loading lesson" />}
      </View>
    )
  }

  const manager = detail.actions.publish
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
  const publish = () => platform.present({
    style: 'alert', title: detail.published_version ? 'Publish changes?' : 'Publish lesson?',
    message: 'Students with access see this version.',
    actions: [{ title: 'Cancel', role: 'cancel' }, { title: 'Publish', onPress: async () => report(await model.act('publish'), 'Published.') }],
  })
  let main: { title: string; onPress?: () => void } = { title: 'Published' }
  if (detail.state === 'archived') main = detail.actions.restore ? { title: 'Restore draft', onPress: async () => report(await model.act('restore'), 'Restored as a draft.') } : { title: 'Archived' }
  else if (manager) {
    if (detail.changed || !detail.published_version) main = { title: detail.published_version ? 'Publish changes' : 'Publish lesson', onPress: blockers.length ? undefined : publish }
  } else if (detail.in_review) main = { title: 'In review' }
  else if (detail.changed || !detail.published_version) {
    main = { title: 'Send for review', onPress: detail.actions.submit ? async () => report(await model.act('submit'), 'Sent for review.') : undefined }
  }

  return (
    <View style={[styles.fill, { backgroundColor: theme.canvas }]}>
      {header}
      <ScrollView contentContainerStyle={[styles.content, { paddingBottom: bottom + 110 }]}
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
        {message && (
          <Notice icon={message.tone === 'good' ? 'checkmark-circle-02' : 'alert-02'} tone={message.tone === 'good' ? 'info' : 'warning'} title={message.text}
            action={message.retry ? 'Retry' : 'Dismiss'} onAction={message.retry ? async () => report(await model.retry(), 'Done.') : () => setMessage(null)} />
        )}
        {detail.program.closed && <Notice icon="archive-02" title="This academic year is closed. The lesson is read-only." />}
        {(detail.published_revision > 0 || pendingSchedule || detail.in_review || latestFeedback) && (
          <Box>
            {detail.published_revision > 0 && <Line icon="view" title="Student view" detail={`Revision ${detail.published_revision}${detail.revisions[0]?.published_at ? ` · ${dayTime(detail.revisions[0].published_at, ACADEMY_ZONE)}` : ''}`} />}
            {pendingSchedule && <Line icon="calendar-03" title="Scheduled publication" detail={dayTime(pendingSchedule.scheduled_for, ACADEMY_ZONE)} onPress={() => setSheet('schedule')} />}
            {schedule?.state === 'stopped' && <Line icon="alert-02" title="Scheduled publication stopped" detail={schedule.reason ?? 'Check the lesson and schedule again.'} onPress={() => setSheet('schedule')} />}
            {detail.in_review && <Line icon="bubble-chat" title="Review requested" detail={detail.review_requested_at ? dayTime(detail.review_requested_at, ACADEMY_ZONE) : null} />}
            {latestFeedback && <Line icon="bubble-chat" title="Manager feedback" detail={latestFeedback.body} />}
          </Box>
        )}
        <SectionTitle gap={12} title={detail.changed || !detail.published_version ? 'Working draft' : 'Published material'}
          trailing={<Pressable accessibilityRole="button" onPress={onHistory} hitSlop={8}><Text variant="callout" color={theme.accentText}>History</Text></Pressable>} />
        {transfers.length > 0 && (
          <Box>
            {transfers.map((a) => <Line key={a.id} icon="upload-04" title={a.name} detail={`${ASSET_STATUS[a.status] ?? a.status}${a.attached ? '' : ' · Not in the draft'}`}
              trailing={a.status === 'processing' || a.status === 'uploading' ? <ActivityIndicator size="small" /> : undefined} />)}
          </Box>
        )}
        <Materials items={model.draft.items} assets={assets} />
        <SectionTitle gap={12} title="Release settings" />
        <Box>
          <Line title="Program" detail={detail.program.label} />
          <Line title="Explanation access" detail={`${model.draft.access_days} ${model.draft.access_days === 1 ? 'day' : 'days'}`} />
        </Box>
        {detail.feedback.length > 1 && (
          <>
            <SectionTitle gap={12} title="Feedback" />
            <Box>{detail.feedback.slice().reverse().map((f) => <Line key={f.id} title={f.body} detail={dayTime(f.created_at, ACADEMY_ZONE)} />)}</Box>
          </>
        )}
        {manager && blockers.length > 0 && (detail.changed || !detail.published_version) && detail.state !== 'archived' && (
          <Notice icon="alert-02" tone="warning" title={blockers[0]!} detail={blockers[1]} />
        )}
      </ScrollView>
      <View style={[styles.footer, { paddingBottom: bottom + 10 }]}>
        {model.editable && <platform.GlassButton icon="hugeicons-pencil-edit-02" accessibilityLabel="Edit lesson" diameter={48} onPress={onEdit} />}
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
        {detail.actions.schedule && detail.state !== 'archived'
          ? <platform.GlassButton icon="hugeicons-calendar-03" accessibilityLabel="Schedule publication" diameter={48} onPress={() => setSheet('schedule')} />
          : detail.published_revision > 0 ? <platform.GlassButton icon="hugeicons-user-group" accessibilityLabel="Student access" diameter={48} onPress={onAccess} /> : null}
      </View>
      <platform.Sheet visible={!!sheet} detent={sheet === 'schedule' ? 'large' : 'medium'} onDismiss={() => setSheet(null)}>
        {sheet === 'menu' && (
          <View style={[styles.fill, { backgroundColor: theme.canvas }]}>
            <platform.Header title="Lesson options" leading={{ title: 'Close', role: 'cancel', onPress: () => setSheet(null) }} />
            <ScrollView contentContainerStyle={styles.sheet}>
              <Box>{options().map((o) => <Line key={o.title} icon={o.icon} title={o.title} onPress={o.onPress} danger={o.danger} />)}</Box>
            </ScrollView>
          </View>
        )}
        {sheet === 'schedule' && <SchedulePage model={model} platform={platform} onClose={() => setSheet(null)} onDone={(text) => { setSheet(null); setMessage({ text, tone: 'good' }) }} />}
        {(sheet === 'feedback' || sheet === 'changes') && (
          <FeedbackPage title={sheet === 'changes' ? 'Request changes' : 'Send feedback'} platform={platform} busy={model.busy} onClose={() => setSheet(null)}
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
  const theme = useTheme()
  const kind = item.kind === 'assessment' ? (item.assessment_kind === 'exam' ? 'Exam' : 'Assignment') : item.attached ? 'Attached document' : KIND[item.kind].label
  const state = asset && asset.status !== 'ready' ? ASSET_STATUS[asset.status] ?? asset.status : null
  const duration = asset ? formatDuration(asset.duration_seconds) : null
  const detail = [kind, duration, state].filter(Boolean).join(' · ')
  const body = (
    <>
      <View style={[small ? styles.iconSmall : styles.icon, { backgroundColor: item.kind === 'explanation' ? theme.soft : colors.fill }]}>
        <FeatureIcon name={item.kind === 'assessment' && item.assessment_kind === 'exam' ? 'clock-01' : KIND[item.kind].icon} size={small ? 17 : 21}
          color={item.kind === 'explanation' ? theme.accentText : colors.secondary} />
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
  const theme = useTheme()
  const body = (
    <>
      {icon && <View style={[styles.icon, { backgroundColor: colors.fill }]}><FeatureIcon name={icon} size={20} color={danger ? colors.red : theme.accentText} /></View>}
      <View style={styles.text}>
        <Text variant="title" numberOfLines={3} color={danger ? colors.red : undefined}>{title}</Text>
        {!!detail && <Text variant="small" color={colors.secondary} numberOfLines={4}>{detail}</Text>}
      </View>
      {trailing}
      {onPress && <FeatureIcon name="chevron-right" size={16} color={colors.secondary} />}
    </>
  )
  if (!onPress) return <View style={styles.line} accessible accessibilityLabel={[title, detail].filter(Boolean).join(', ')}>{body}</View>
  return <Pressable accessibilityRole="button" onPress={onPress} style={({ pressed }) => [styles.line, pressed && { backgroundColor: colors.fill }]}>{body}</Pressable>
}

/**
 * Managers: schedule the latest saved version at an academy-local (Cairo) date and time, reschedule or cancel. The
 * server's worker publishes; nothing here claims it happened.
 */
const WEEK = 7 * 86_400_000
const FIVE_MINUTES = 300_000

/** Cairo wall date and time of an instant ("YYYY-MM-DD", "HH:MM"). */
function cairo(at: Date) {
  return {
    date: at.toLocaleDateString('en-CA', { timeZone: ACADEMY_ZONE }),
    time: at.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit', hourCycle: 'h23', timeZone: ACADEMY_ZONE }),
  }
}

/**
 * Managers: schedule, reschedule or cancel publication at an academy-local (Cairo) date and time, as the web's dialog:
 * a new schedule starts a week out on the next five minutes, the server refuses past times, unsaved edits save first
 * and the server saves a version when there is none. The server's worker publishes; nothing here claims it happened.
 */
function SchedulePage({ model, platform, onClose, onDone }: { model: LessonModel; platform: Platform; onClose: () => void; onDone: (text: string) => void }) {
  const theme = useTheme()
  const colors = useColors()
  useModel(model)
  const schedule = model.publication?.schedule
  const open = schedule?.state === 'pending' || schedule?.state === 'stopped' ? schedule : null
  const start = cairo(open ? new Date(open.scheduled_for) : new Date(Math.ceil((Date.now() + WEEK) / FIVE_MINUTES) * FIVE_MINUTES))
  const [date, setDate] = useState(start.date)
  const [time, setTime] = useState(start.time)
  const [error, setError] = useState<string | null>(null)
  const valid = scheduleInput(date, time)
  const close: HeaderProps['leading'] = { title: 'Close', role: 'cancel', onPress: onClose }
  const run = async (outcome: Outcome | null, done: string) => {
    if (!outcome) return
    if (outcome.ok) return onDone(done)
    setError(outcome.message)
  }
  const submit = async () => {
    if (!valid) return setError('Enter a date as YYYY-MM-DD and a time as HH:MM.')
    // A past time is refused by the server (it knows Cairo's offset), with the web's message.
    setError(null)
    await run(await model.schedulePublication(valid.date, valid.time), open ? 'Publication rescheduled.' : 'Publication scheduled.')
  }
  return (
    <View style={[styles.fill, { backgroundColor: theme.canvas }]}>
      <platform.Header title={open ? 'Reschedule publication' : 'Schedule publication'} leading={close} />
      <ScrollView contentContainerStyle={styles.sheet} keyboardShouldPersistTaps="handled">
        {model.publicationState.kind === 'loading' && !model.publication ? <Pending label="Loading schedule" /> : model.publicationState.kind === 'failed' ? (
          <Notice icon="cloud-off" title={model.publicationState.message} action="Retry" onAction={() => void model.loadPublication()} />
        ) : (
          <>
            {error && <Notice icon="alert-02" tone="warning" title={error} />}
            {open && (
              <Box>
                <Line title={open.state === 'stopped' ? 'Publication stopped' : 'Scheduled'} detail={open.state === 'stopped' ? open.reason : `${dayTime(open.scheduled_for, ACADEMY_ZONE)} Cairo`} />
              </Box>
            )}
            <Text variant="label" color={colors.secondary}>Date (Cairo)</Text>
            <TextInput value={date} onChangeText={setDate} placeholder="YYYY-MM-DD" accessibilityLabel="Date, YYYY-MM-DD" placeholderTextColor={colors.secondary}
              autoCapitalize="none" keyboardType="numbers-and-punctuation" style={[type.field, styles.input, { color: colors.label, backgroundColor: colors.tile, borderColor: colors.separator }]} />
            <Text variant="label" color={colors.secondary}>Time</Text>
            <TextInput value={time} onChangeText={setTime} placeholder="HH:MM" accessibilityLabel="Time, 24-hour" placeholderTextColor={colors.secondary}
              autoCapitalize="none" keyboardType="numbers-and-punctuation" style={[type.field, styles.input, { color: colors.label, backgroundColor: colors.tile, borderColor: colors.separator }]} />
            <ActionButton title={open ? 'Reschedule' : 'Schedule'} prominent disabled={!valid} busy={model.busy} onPress={() => void submit()} />
            {open && (
              <ActionButton title="Cancel schedule" destructive busy={model.busy} onPress={() => platform.present({
                style: 'alert', title: 'Cancel the scheduled publication?',
                actions: [{ title: 'Keep', role: 'cancel' }, { title: 'Cancel schedule', role: 'destructive', onPress: async () => run(await model.cancelPublication(), 'Schedule cancelled.') }],
              })} />
            )}
          </>
        )}
      </ScrollView>
    </View>
  )
}

function FeedbackPage({ title, platform, busy, onClose, onSend }: { title: string; platform: Platform; busy: boolean; onClose: () => void; onSend: (text: string) => void }) {
  const theme = useTheme()
  const colors = useColors()
  const [text, setText] = useState('')
  return (
    <View style={[styles.fill, { backgroundColor: theme.canvas }]}>
      <platform.Header title={title} leading={{ title: 'Cancel', role: 'cancel', onPress: onClose }}
        trailing={{ title: 'Send', role: 'confirm', disabled: !text.trim() || busy, busy, onPress: () => onSend(text) }} />
      <View style={styles.sheet}>
        <TextInput value={text} onChangeText={setText} placeholder="Feedback" accessibilityLabel="Feedback" multiline maxLength={5000} autoFocus
          placeholderTextColor={colors.secondary} style={[type.field, styles.input, styles.area, { color: colors.label, backgroundColor: colors.tile, borderColor: colors.separator }]} />
      </View>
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
  sheet: { padding: 16, gap: 10 },
  input: { borderRadius: 14, borderWidth: StyleSheet.hairlineWidth * 2, paddingHorizontal: 14, minHeight: 48 },
  area: { minHeight: 160, paddingTop: 12, textAlignVertical: 'top' },
})

export { draftStatus, rowStatus, STATE_LABEL }
