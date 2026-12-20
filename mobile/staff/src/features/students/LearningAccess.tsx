import { DIVIDER } from '../../design/divider.ts'
import { useEffect, useState } from 'react'
import { FlatList, Pressable, ScrollView, StyleSheet, TextInput, View } from 'react-native'
import { Notice, PrimaryButton, SecondaryButton, Text } from '../../design/components.tsx'
import { useTheme } from '../../design/theme.ts'
import { type } from '../../design/type.ts'
import type { AcademyContext } from '../sessions/port.ts'
import { useModel } from '../sessions/screens/hooks.ts'
import type { HeaderProps, SessionsPlatform } from '../sessions/screens/platform.ts'
import type { TeachingDeps } from '../teaching/models.ts'
import { Empty, Pending, SearchField, SectionTitle } from '../teaching/ui.tsx'
import type { LessonAccessStatus, StudentRecord } from './contract.ts'
import { dayTime } from './format.ts'
import { LessonAccessModel, StudentLearning, type Outcome } from './models.ts'
import {
  ACCESS_LABEL, accessDetail, durationLabel, extensionHours, extensionPreview, filterLessons, grantPreview, shortenedHours, type AccessUnit, type LessonFilter,
} from './present.ts'
import { Badge, Field, Group, useTone, type Tone } from './ui.tsx'

type Platform = Pick<SessionsPlatform, 'Header' | 'present'>
const FILTERS: { key: LessonFilter; title: string }[] = [
  { key: 'all', title: 'All' }, { key: 'active', title: 'Active' }, { key: 'expired', title: 'Expired' }, { key: 'locked', title: 'Locked' }, { key: 'revoked', title: 'Revoked' },
]
/** The web's history label: the event kind in words, capitalized. */
const eventLabel = (kind: string) => { const words = kind.replaceAll('_', ' '); return words.charAt(0).toUpperCase() + words.slice(1) }
const TONE: Record<LessonAccessStatus, Tone> = { active: 'good', expired: 'warn', locked: 'muted', revoked: 'bad' }

/** access.html: the record's lessons with access state and progress, searched and filtered here. */
export function LearningAccessPage({ context, deps, record, leading, trailing, timeZone, platform, onOpen }: {
  context: AcademyContext; deps: TeachingDeps; record: StudentRecord; leading: HeaderProps['leading']; trailing: HeaderProps['trailing']
  timeZone: string | null; platform: Platform; onOpen: (lesson: { id: string; title: string }) => void
}) {
  const theme = useTheme()
  const tone = useTone()
  const [model] = useState(() => new StudentLearning(context, record.id, deps))
  useModel(model)
  useEffect(() => void model.load(), [model])
  const [search, setSearch] = useState('')
  const [filter, setFilter] = useState<LessonFilter>('all')
  const lessons = filterLessons(model.lessons, filter, search)
  const header = (
    <View style={styles.head}>
      <Text variant="callout" color={theme.muted}>{record.full_name}</Text>
      {model.lessons.length > 0 && <SearchField value={search} onChange={setSearch} label="Search lessons" />}
      {model.lessons.length > 0 && (
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.filters} style={styles.bleed}>
          {FILTERS.map((f) => {
            const on = filter === f.key
            return (
              <Pressable key={f.key} accessibilityRole="button" accessibilityState={{ selected: on }} onPress={() => setFilter(f.key)}
                style={[styles.filter, { backgroundColor: on ? theme.soft : theme.fill }]}>
                <Text variant="callout" color={on ? theme.accentText : theme.text}>{f.title}</Text>
              </Pressable>
            )
          })}
        </ScrollView>
      )}
      {model.state.kind === 'failed' && model.lessons.length > 0 && <Notice icon="wifi-off-01" title="Couldn't refresh lessons" detail={model.state.message} action="Retry" onAction={() => void model.load()} />}
      {model.lessons.length > 0 && <Text variant="small" color={theme.muted}>{`${model.completed} of ${model.total} lessons completed`}</Text>}
    </View>
  )
  let empty
  if (model.state.kind === 'failed') empty = <Empty text={model.state.message} action="Retry" onAction={() => void model.load()} />
  else if (model.state.kind !== 'loaded') empty = <Pending label="Loading lessons" />
  else if (model.lessons.length) empty = <Empty text="No matching lessons" action="Clear filters" onAction={() => { setSearch(''); setFilter('all') }} />
  else empty = <Empty text="No lessons for this student’s program" />
  return (
    <View style={{ flex: 1, backgroundColor: theme.canvas }}>
      <platform.Header title="Learning access" leading={leading} trailing={trailing} />
      <FlatList
        data={lessons}
        keyExtractor={(l) => l.id}
        ListHeaderComponent={header}
        ListEmptyComponent={empty}
        keyboardShouldPersistTaps="handled"
        contentContainerStyle={styles.list}
        renderItem={({ item, index }) => (
          <View style={[styles.shell, { backgroundColor: theme.card, borderColor: theme.border }, index === 0 && styles.first, index === lessons.length - 1 && styles.last]}>
            {index > 0 && <View style={[styles.hairline, { backgroundColor: theme.border }]} />}
            <Pressable accessibilityRole="button" onPress={() => onOpen({ id: item.id, title: item.title })}
              accessibilityLabel={[item.title, ACCESS_LABEL[item.access.status], accessDetail(item.access, (iso) => dayTime(iso, timeZone))].join(', ')}
              style={({ pressed }) => [styles.row, pressed && { backgroundColor: theme.fill }]}>
              <View style={styles.flex}>
                <Text variant="title" numberOfLines={2}>{item.title}</Text>
                <Text variant="small" color={theme.muted}>
                  {[accessDetail(item.access, (iso) => dayTime(iso, timeZone)), item.progress && item.progress.total ? `${item.progress.completed}/${item.progress.total} done` : null].filter(Boolean).join(' · ')}
                </Text>
              </View>
              <Text variant="callout" color={tone(TONE[item.access.status])}>{ACCESS_LABEL[item.access.status]}</Text>
            </Pressable>
          </View>
        )}
      />
    </View>
  )
}

type Review = 'extend' | 'grant' | 'revoke'

/**
 * access.html Lesson access: the student's access to one lesson (status, expiry, duration, latest source and
 * reason) with Extend access, Start a new grant / Grant access and, for Owners, Head Admins and Admins, Revoke. Each
 * opens a review with Back: an extension takes a custom number of hours or days and previews the resulting expiry
 * (from the current expiry while active, from now after expiry); a new grant previews the lesson's published
 * duration from now and warns when it shortens current access; revocation needs a reason. The server decides
 * eligibility and prerequisites; an unanswered action keeps its key for Retry.
 */
export function LessonAccessPageView({ context, deps, record, lessonId, title, leading, trailing, timeZone, platform }: {
  context: AcademyContext; deps: TeachingDeps; record: Pick<StudentRecord, 'id' | 'full_name'>; lessonId: string; title: string
  leading: HeaderProps['leading']; trailing: HeaderProps['trailing']; timeZone: string | null; platform: Platform
}) {
  const theme = useTheme()
  const tone = useTone()
  const [model] = useState(() => new LessonAccessModel(context, lessonId, { id: record.id, name: record.full_name }, deps))
  useModel(model)
  useEffect(() => void model.load(), [model])
  const [message, setMessage] = useState<{ text: string; uncertain: boolean } | null>(null)
  const [review, setReview] = useState<Review | null>(null)
  const [amount, setAmount] = useState('2')
  const [unit, setUnit] = useState<AccessUnit>('days')
  const [reason, setReason] = useState('')
  const [now, setNow] = useState(() => new Date())
  const at = (iso: string | Date) => dayTime(typeof iso === 'string' ? iso : iso.toISOString(), timeZone)
  const row = model.row
  const page = model.page
  const open = (next: Review) => {
    setNow(new Date())
    setAmount('2')
    setUnit('days')
    setReason('')
    setMessage(null)
    setReview(next)
  }
  const finish = (outcome: Outcome | null, done: string) => {
    if (!outcome) return
    if (outcome.ok) {
      setReview(null)
      return setMessage({ text: done, uncertain: false })
    }
    setMessage({ text: outcome.uncertain ? "Couldn't confirm the change. Retry sends the same request." : outcome.message, uncertain: outcome.uncertain })
    // A definitive refusal (stale grant, prerequisites, eligibility) returns to the refreshed access.
    if (!outcome.uncertain) setReview(null)
  }
  const latest = model.events[0]

  let body
  if (model.state.kind === 'failed' && !row) body = <Empty text={model.state.message} action="Retry" onAction={() => void model.load()} />
  else if (model.state.kind !== 'loaded' && !row) body = <Pending label="Loading access" />
  else if (!row || !page) body = <Notice icon="alert-02" title="This lesson isn’t available to this student" />
  else if (review) {
    const hours = review === 'extend' ? extensionHours(amount, unit) : null
    const extension = review === 'extend' && hours ? extensionPreview(row.access, hours, now) : null
    const grantEnd = review === 'grant' ? grantPreview(page.default_days, now) : null
    const shorter = grantEnd ? shortenedHours(row.access, grantEnd, now) : null
    // An expired grant shows when it ended (extensions then start now); only never-granted or revoked access has none.
    const current = row.access.expires_at && (row.access.status === 'active' || row.access.status === 'expired') ? at(row.access.expires_at) : '—'
    const ready = review === 'revoke' ? !!reason.trim() : review === 'extend' ? !!extension : true
    const action = review === 'revoke' ? 'Revoke access' : review === 'extend' ? 'Extend access' : 'Grant access'
    const run = async () => {
      if (!ready || model.busy) return
      if (review === 'revoke') return finish(await model.revoke(reason), 'Access revoked')
      if (review === 'extend') return finish(await model.grant(hours), 'Access extended')
      return finish(await model.grant(null), 'Access granted')
    }
    body = (
      <>
        <Summary title={title} record={record} status={row.access.status} />
        {review === 'extend' && (
          <View style={styles.amount}>
            <Text variant="label" color={theme.muted}>Additional time</Text>
            <View style={styles.amountLine}>
              <TextInput value={amount} onChangeText={setAmount} keyboardType="number-pad" accessibilityLabel={`Additional ${unit}`} maxLength={10}
                style={[type.field, styles.number, { color: theme.text, backgroundColor: theme.card, borderColor: theme.border }]} />
              <View style={[styles.segments, { backgroundColor: theme.fill }]} accessibilityRole="radiogroup">
                {(['hours', 'days'] as const).map((u) => (
                  <Pressable key={u} accessibilityRole="radio" accessibilityState={{ selected: unit === u }} onPress={() => setUnit(u)}
                    style={[styles.segment, unit === u && { backgroundColor: theme.soft }]}>
                    <Text variant="button" color={unit === u ? theme.accentText : theme.muted}>{u === 'hours' ? 'Hours' : 'Days'}</Text>
                  </Pressable>
                ))}
              </View>
            </View>
          </View>
        )}
        <Group>
          <Field label={row.access.status === 'expired' ? 'Expired' : 'Current expiry'} value={current} />
          {review === 'revoke' && <Field label="After revocation" value="Revoked" />}
          {review === 'extend' && <Field label="Extend from" value={row.access.status === 'active' ? 'Current expiry' : 'Now'} />}
          {review === 'grant' && <Field label="New grant" value={`${page.default_days} ${page.default_days === 1 ? 'day' : 'days'} from now`} />}
          {review !== 'revoke' && <Field label="New expiry" value={extension ? at(extension.end) : grantEnd ? at(grantEnd) : 'Invalid period'} />}
        </Group>
        {shorter !== null && <Notice icon="alert-02" tone="warning" title={`This replaces the current grant and shortens access by ${durationLabel(shorter)}.`} />}
        {review === 'revoke' && (
          <TextInput value={reason} onChangeText={setReason} placeholder="Reason" accessibilityLabel="Reason for revoking" maxLength={1000} multiline
            placeholderTextColor={theme.muted} style={[type.field, styles.input, { color: theme.text, backgroundColor: theme.card, borderColor: theme.border }]} />
        )}
        {message && <Notice icon={message.uncertain ? 'cloud-off' : 'alert-02'} tone="warning" title={message.text}
          action={message.uncertain && model.pending ? 'Retry' : undefined} onAction={message.uncertain ? async () => finish(await model.retry(), 'Done') : undefined} />}
        {model.pending && message?.uncertain
          ? <SecondaryButton title="Discard" onPress={() => { model.discardPending(); setMessage(null); setReview(null); void model.load() }} />
          : review === 'revoke'
            ? <DangerButton title={action} disabled={!ready || model.busy} onPress={() => void run()} />
            : <PrimaryButton title={action} disabled={!ready || model.busy} onPress={() => void run()} />}
      </>
    )
  } else {
    const status = row.access.status
    const canIssue = page.can_issue && row.connected && !row.suspended && !model.pending
    const extendable = (status === 'active' || status === 'expired') && !!row.access.expires_at
    body = (
      <>
        {message && (
          <Notice icon={message.uncertain ? 'cloud-off' : message.text.startsWith('Access ') ? 'tick-02' : 'alert-02'} tone={message.uncertain ? 'warning' : 'info'} title={message.text}
            action={message.uncertain && model.pending ? 'Retry' : undefined} onAction={message.uncertain ? async () => finish(await model.retry(), 'Done') : undefined} />
        )}
        <Summary title={title} record={record} status={status} />
        <Group>
          <Field label="Account" value={row.suspended ? 'Suspended' : row.connected ? 'Linked' : 'Not connected'} />
          {row.access.expires_at && status !== 'locked' && <Field label={status === 'active' ? 'Expires' : status === 'expired' ? 'Expired' : 'Ended'} value={at(row.access.expires_at)} />}
          {latest && <Field label="Source" value={eventLabel(latest.kind)} />}
          <Field label="Lesson duration" value={`${page.default_days} ${page.default_days === 1 ? 'day' : 'days'}`} />
          {status === 'revoked' && latest?.reason && <Field label="Reason" value={latest.reason} />}
        </Group>
        {!page.can_issue && <Notice icon="square-lock-02" title="Access can’t be issued for this lesson now" />}
        {page.can_issue && (!row.connected || row.suspended) && <Notice icon="user-block-01" title={row.suspended ? 'Online access is suspended' : 'No connected account'} />}
        {canIssue && extendable && <PrimaryButton title="Extend access" disabled={model.busy} onPress={() => open('extend')} />}
        {canIssue && <SecondaryButton title={extendable ? 'Start a new grant' : 'Grant access'} disabled={model.busy} onPress={() => open('grant')} />}
        {page.manager && status === 'active' && row.access.grant_id && !model.pending && <DangerButton title="Revoke access" disabled={model.busy} onPress={() => open('revoke')} />}
        {model.pending && message?.uncertain && <SecondaryButton title="Discard" onPress={() => { model.discardPending(); setMessage(null); void model.load() }} />}
        {model.events.length > 0 && (
          <>
            <SectionTitle gap={14} title="Recent changes" />
            <Group>
              {model.events.map((e) => (
                <View key={e.id} style={styles.event} accessible>
                  <Text variant="title">{eventLabel(e.kind)}</Text>
                  <Text variant="small" color={theme.muted}>{[`${at(e.starts_at)} – ${at(e.expires_at)}`, e.previous_expiry ? `Was ${at(e.previous_expiry)}` : null, e.revoked_at ? `Revoked ${at(e.revoked_at)}` : null].filter(Boolean).join(' · ')}</Text>
                  {e.reason && <Text variant="small" color={tone('bad')}>{e.reason}</Text>}
                </View>
              ))}
            </Group>
          </>
        )}
      </>
    )
  }
  const reviewTitle = review === 'extend' ? 'Extend access' : review === 'grant' ? 'Grant access' : review === 'revoke' ? 'Revoke access' : 'Lesson access'
  return (
    <View style={{ flex: 1, backgroundColor: theme.canvas }}>
      <platform.Header title={reviewTitle} trailing={trailing}
        leading={review ? { title: 'Back', icon: 'chevron-left', disabled: model.busy, onPress: () => { setReview(null); setMessage(null) } } : leading} />
      <ScrollView contentContainerStyle={styles.sheet} keyboardShouldPersistTaps="handled" keyboardDismissMode="on-drag">{body}</ScrollView>
    </View>
  )
}

function Summary({ title, record, status }: { title: string; record: Pick<StudentRecord, 'full_name'>; status: LessonAccessStatus }) {
  const theme = useTheme()
  return (
    <View style={styles.summary} accessible accessibilityLabel={`${title}, ${record.full_name}, ${ACCESS_LABEL[status]}`}>
      <View style={styles.flex}>
        <Text variant="cardTitle" numberOfLines={3}>{title}</Text>
        <Text variant="small" color={theme.muted}>{record.full_name}</Text>
      </View>
      <Badge text={ACCESS_LABEL[status]} tone={TONE[status]} />
    </View>
  )
}

function DangerButton({ title, onPress, disabled }: { title: string; onPress: () => void; disabled?: boolean }) {
  const theme = useTheme()
  return (
    <Pressable accessibilityRole="button" accessibilityState={{ disabled: !!disabled }} disabled={disabled} onPress={onPress}
      style={({ pressed }) => [styles.danger, { borderColor: theme.danger, opacity: disabled ? 0.4 : pressed ? 0.7 : 1 }]}>
      <Text variant="button" color={theme.danger}>{title}</Text>
    </Pressable>
  )
}

const styles = StyleSheet.create({
  head: { gap: 12, marginBottom: 12 },
  flex: { flex: 1, minWidth: 0, gap: 2 },
  filters: { flexDirection: 'row', gap: 8, paddingHorizontal: 16 },
  bleed: { marginHorizontal: -16 },
  filter: { minHeight: 36, paddingHorizontal: 14, borderRadius: 18, alignItems: 'center', justifyContent: 'center' },
  list: { padding: 16 },
  shell: { overflow: 'hidden', borderLeftWidth: StyleSheet.hairlineWidth * 2, borderRightWidth: StyleSheet.hairlineWidth * 2 },
  first: { borderTopLeftRadius: 20, borderTopRightRadius: 20, borderTopWidth: StyleSheet.hairlineWidth * 2 },
  last: { borderBottomLeftRadius: 20, borderBottomRightRadius: 20, borderBottomWidth: StyleSheet.hairlineWidth * 2 },
  hairline: DIVIDER,
  row: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 16, paddingVertical: 12, minHeight: 64 },
  sheet: { padding: 16, gap: 14 },
  statusLine: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 16, paddingVertical: 13 },
  buttons: { flexDirection: 'row', gap: 10, flexWrap: 'wrap' },
  summary: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  amount: { gap: 6 },
  amountLine: { flexDirection: 'row', gap: 10, alignItems: 'center' },
  number: { width: 96, minHeight: 46, borderRadius: 14, borderWidth: StyleSheet.hairlineWidth * 2, paddingHorizontal: 14, textAlign: 'center' },
  segments: { flex: 1, flexDirection: 'row', borderRadius: 22, padding: 3 },
  segment: { flex: 1, minHeight: 40, borderRadius: 19, alignItems: 'center', justifyContent: 'center' },
  danger: { minHeight: 50, borderRadius: 25, borderWidth: StyleSheet.hairlineWidth * 2, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 16 },
  input: { minHeight: 80, borderRadius: 14, borderWidth: StyleSheet.hairlineWidth * 2, paddingHorizontal: 14, paddingVertical: 12, textAlignVertical: 'top' },
  event: { paddingHorizontal: 16, paddingVertical: 12, gap: 2 },
})
