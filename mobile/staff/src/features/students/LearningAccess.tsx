import { DIVIDER } from '../../design/divider.ts'
import { useEffect, useRef, useState } from 'react'
import { FlatList, Pressable, ScrollView, StyleSheet, TextInput, View } from 'react-native'
import { Bone, BoneLine, Notice, Text } from '../../design/components.tsx'
import { SheetIdentity } from '../../design/SheetIdentity.tsx'
import { useTheme } from '../../design/theme.ts'
import { type } from '../../design/type.ts'
import type { AcademyContext } from '../sessions/port.ts'
import { useModel } from '../sessions/screens/hooks.ts'
import type { HeaderProps, SessionsPlatform } from '../sessions/screens/platform.ts'
import type { TeachingDeps } from '../teaching/models.ts'
import { Empty, SearchField, SectionTitle } from '../teaching/ui.tsx'
import type { LessonAccessStatus, StudentRecord } from './contract.ts'
import { dayTime } from './format.ts'
import { LessonAccessModel, StudentLearning, type Outcome } from './models.ts'
import {
  ACCESS_LABEL, accessCountdown, accessDetail, accessEventLine, grantElapsed, durationLabel, extensionHours, extensionPreview, filterLessons, grantPreview, shortenedHours, type AccessUnit, type LessonFilter,
} from './present.ts'
import { Badge, Field, Group, useTone, type Tone } from './ui.tsx'
import { FeatureIcon } from '../../platform/chrome/FeatureIcon.tsx'
import { Artwork } from '../../design/artwork/Artwork.tsx'
import { FilterChip, GlassCapsule } from '../../platform/chrome/Controls'
import { ScrollEdge } from '../../platform/chrome/StatusBarBlur'
import { SHEET_TOP_EDGE, sheetBottomEdge } from '../../platform/chrome/scrollEdgeLayout.ts'
import type { ArtworkFields } from '../../design/artwork/resolve.ts'
import type { AccessEvent } from './contract.ts'

type Platform = Pick<SessionsPlatform, 'Header' | 'present' | 'useBottomInset'>
const FILTERS: { key: LessonFilter; title: string }[] = [
  { key: 'all', title: 'All' }, { key: 'active', title: 'Active' }, { key: 'expired', title: 'Expired' }, { key: 'locked', title: 'Locked' }, { key: 'revoked', title: 'Revoked' },
]
/** The web's history label: the event kind in words, capitalized. */
const eventLabel = (kind: string) => { const words = kind.replaceAll('_', ' '); return words.charAt(0).toUpperCase() + words.slice(1) }
const TONE: Record<LessonAccessStatus, Tone> = { active: 'good', expired: 'warn', locked: 'muted', revoked: 'bad' }
const STATUS_ICON: Record<LessonAccessStatus, string> = { active: 'checkmark-circle-02', expired: 'clock-01', locked: 'square-lock-02', revoked: 'cancel-01' }

/** access.html: the record's lessons with access state and progress, searched and filtered here. */
export function LearningAccessPage({ context, deps, record, leading, trailing, timeZone, platform, onOpen, prefetched }: {
  context: AcademyContext; deps: TeachingDeps; record: StudentRecord; leading: HeaderProps['leading']; trailing: HeaderProps['trailing']
  timeZone: string | null; platform: Platform; onOpen: (lesson: { id: string; title: string }) => void
  prefetched?: { model: StudentLearning; fresh: boolean } | null
}) {
  const theme = useTheme()
  const tone = useTone()
  const [model] = useState(() => prefetched?.model ?? new StudentLearning(context, record.id, deps))
  const skipInitial = useRef(!!prefetched && (prefetched.fresh || model.state.kind === 'loading') && model.state.kind !== 'idle' && model.state.kind !== 'failed')
  useModel(model)
  useEffect(() => {
    if (skipInitial.current) {
      skipInitial.current = false
      return
    }
    void model.load()
  }, [model])
  const [search, setSearch] = useState('')
  const [filter, setFilter] = useState<LessonFilter>('all')
  const lessons = filterLessons(model.lessons, filter, search)
  const header = (
    <View style={styles.head}>
      <SheetIdentity title="Learning access" name={record.full_name} />
      {model.lessons.length > 0 && <SearchField value={search} onChange={setSearch} label="Search lessons" />}
      {model.lessons.length > 0 && (
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.filters} style={styles.bleed}>
          {FILTERS.map((f) => (
            <FilterChip key={f.key} label={f.title} accessibilityLabel={`Access, ${f.title}`} selected={filter === f.key} onPress={() => setFilter(f.key)} />
          ))}
        </ScrollView>
      )}
      {model.state.kind === 'failed' && model.lessons.length > 0 && <Notice icon="wifi-off-01" title="Couldn't refresh lessons" detail={model.state.message} action="Retry" onAction={() => void model.load()} />}
      {model.lessons.length > 0 && <Text variant="small" color={theme.muted}>{`${model.completed} of ${model.total} lessons completed`}</Text>}
    </View>
  )
  let empty
  if (model.state.kind === 'failed') empty = <Empty text={model.state.message} action="Retry" onAction={() => void model.load()} />
  else if (model.state.kind !== 'loaded') empty = <LessonsListSkeleton />
  else if (model.lessons.length) empty = <Empty text="No matching lessons" action="Clear filters" onAction={() => { setSearch(''); setFilter('all') }} />
  else empty = <Empty text="No lessons for this student’s program" />
  return (
    <View style={{ flex: 1, backgroundColor: theme.canvas }}>
      <platform.Header title="Learning access" leading={leading} trailing={trailing} />
      <View style={styles.scrollWrap}>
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
      <ScrollEdge edge="top" height={SHEET_TOP_EDGE} />
      </View>
    </View>
  )
}

type Review = 'extend' | 'grant' | 'revoke'
const REVIEW_TITLE: Record<Review, string> = { extend: 'Extend access', grant: 'Grant access', revoke: 'Revoke access' }
const CHOICE_TITLE: Record<Review, string> = { extend: 'Extend', grant: 'New grant', revoke: 'Revoke' }
const BUTTON = 52

/**
 * access.html Lesson access: the lesson's banner, the student's access at a glance (status, time left or since it
 * ended, the grant's window) and its history. One floating button opens the change review: Extend access, a new grant
 * (Grant access) and, for Owners, Head Admins and Admins while access is active, Revoke, chosen at the top when more
 * than one applies. An extension takes a custom number of hours or days and previews the resulting expiry (from the
 * current expiry while active, from now after expiry); a new grant previews the lesson's published duration from now
 * and warns when it shortens current access; revocation needs a reason. The server decides eligibility and
 * prerequisites; an unanswered action keeps its key for Retry.
 */
export function LessonAccessPageView({ context, deps, record, lessonId, title, leading, trailing, timeZone, platform, onAddNote }: {
  context: AcademyContext; deps: TeachingDeps; record: Pick<StudentRecord, 'id' | 'full_name'>; lessonId: string; title: string
  leading: HeaderProps['leading']; trailing: HeaderProps['trailing']; timeZone: string | null; platform: Platform
  /** Starts a note about this student with the lesson attached (in a sheet, where the bar's trailing slot is Close). */
  onAddNote?: () => void
}) {
  const theme = useTheme()
  const tone = useTone()
  const bottom = platform.useBottomInset()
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
  const latest = model.events[0]
  const status = row?.access.status
  const canIssue = !!page?.can_issue && !!row?.connected && !row.suspended && !model.pending
  const extendable = (status === 'active' || status === 'expired') && !!row?.access.expires_at
  const choices: Review[] = [
    ...(canIssue && extendable ? ['extend' as const] : []),
    ...(canIssue ? ['grant' as const] : []),
    ...(page?.manager && status === 'active' && row?.access.grant_id && !model.pending ? ['revoke' as const] : []),
  ]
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
  const retryNotice = () => message && (
    <Notice icon={message.uncertain ? 'cloud-off' : message.text.startsWith('Access ') ? 'tick-02' : 'alert-02'} tone={message.uncertain || review ? 'warning' : 'info'} title={message.text}
      action={message.uncertain && model.pending ? 'Retry' : undefined} onAction={message.uncertain ? async () => finish(await model.retry(), 'Done') : undefined} />
  )
  // An unanswered change is retried from its notice; the floating button then discards it instead.
  const stuck = !!model.pending && !!message?.uncertain
  const discard = { title: 'Discard', neutral: true, onPress: () => { model.discardPending(); setMessage(null); setReview(null); void model.load() } }

  let body
  let action: { title: string; danger?: boolean; neutral?: boolean; disabled?: boolean; onPress: () => void } | null = null
  if (model.state.kind === 'failed' && !row) body = <Empty text={model.state.message} action="Retry" onAction={() => void model.load()} />
  else if (model.state.kind !== 'loaded' && !row) body = <LessonAccessSkeleton />
  else if (!row || !page) body = <Notice icon="alert-02" title="This lesson isn’t available to this student" />
  else if (review) {
    const hours = review === 'extend' ? extensionHours(amount, unit) : null
    const extension = review === 'extend' && hours ? extensionPreview(row.access, hours, now) : null
    const grantEnd = review === 'grant' ? grantPreview(page.default_days, now) : null
    const shorter = grantEnd ? shortenedHours(row.access, grantEnd, now) : null
    // An expired grant shows when it ended (extensions then start now); only never-granted or revoked access has none.
    const current = row.access.expires_at && (row.access.status === 'active' || row.access.status === 'expired') ? at(row.access.expires_at) : '—'
    const ready = review === 'revoke' ? !!reason.trim() : review === 'extend' ? !!extension : true
    const run = async () => {
      if (!ready || model.busy) return
      if (review === 'revoke') return finish(await model.revoke(reason), 'Access revoked')
      if (review === 'extend') return finish(await model.grant(hours), 'Access extended')
      return finish(await model.grant(null), 'Access granted')
    }
    action = stuck ? discard : { title: REVIEW_TITLE[review], danger: review === 'revoke', disabled: !ready || model.busy, onPress: () => void run() }
    body = (
      <>
        <Summary title={title} artwork={model.artwork} status={row.access.status} />
        {choices.length > 1 && (
          <View style={[styles.segments, { backgroundColor: theme.fill }]} accessibilityRole="radiogroup">
            {choices.map((c) => (
              <Pressable key={c} accessibilityRole="radio" accessibilityState={{ selected: review === c, disabled: model.busy || stuck }} disabled={model.busy || stuck}
                onPress={() => { if (c !== review) open(c) }} style={[styles.segment, review === c && { backgroundColor: theme.soft }]}>
                <Text variant="button" color={review === c ? (c === 'revoke' ? theme.danger : theme.accentText) : theme.muted}>{CHOICE_TITLE[c]}</Text>
              </Pressable>
            ))}
          </View>
        )}
        {review === 'extend' && (
          <View style={styles.amount}>
            <Text variant="label" color={theme.muted}>Additional time</Text>
            <View style={styles.amountLine}>
              <TextInput value={amount} onChangeText={setAmount} keyboardType="number-pad" accessibilityLabel={`Additional ${unit}`} maxLength={10}
                style={[type.field, styles.number, { color: theme.text, backgroundColor: theme.card, borderColor: theme.border }]} />
              <View style={[styles.segments, styles.flex1, { backgroundColor: theme.fill }]} accessibilityRole="radiogroup">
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
        {retryNotice()}
      </>
    )
  } else {
    const st = row.access.status
    if (stuck) action = discard
    else if (choices.length) action = { title: choices.length === 1 ? REVIEW_TITLE[choices[0]!] : 'Change access', disabled: model.busy, onPress: () => open(choices[0]!) }
    body = (
      <>
        {retryNotice()}
        <Summary title={title} artwork={model.artwork} />
        <AccessHero status={st} expiresAt={row.access.expires_at} latest={latest} now={now} at={at} />
        {onAddNote && (
          <Pressable accessibilityRole="button" onPress={onAddNote} hitSlop={8} style={({ pressed }) => [styles.noteLink, pressed && { opacity: 0.6 }]}>
            <Text variant="button" color={theme.accentText}>Add note</Text>
          </Pressable>
        )}
        {!page.can_issue && <Notice icon="square-lock-02" title="Access can’t be issued for this lesson now" />}
        {page.can_issue && (!row.connected || row.suspended) && <Notice icon="user-block-01" title={row.suspended ? 'Online access is suspended' : 'No connected account'} />}
        {model.events.length > 0 && (
          <>
            <SectionTitle gap={14} title="History" />
            <Group>
              {model.events.map((e) => {
                const line = accessEventLine(e, at)
                return (
                  <View key={e.id} style={styles.event} accessible accessibilityLabel={[line.title, line.detail, e.revoked_at ? `Revoked ${at(e.revoked_at)}` : null, e.reason].filter(Boolean).join(', ')}>
                    <View style={styles.eventLine}>
                      <Text variant="title" style={styles.flex1} numberOfLines={1}>{line.title}</Text>
                      <Text variant="small" color={theme.muted}>{line.detail}</Text>
                    </View>
                    {e.revoked_at && <Text variant="small" color={tone('bad')}>{[`Revoked ${at(e.revoked_at)}`, e.reason].filter(Boolean).join(' · ')}</Text>}
                  </View>
                )
              })}
            </Group>
          </>
        )}
      </>
    )
  }
  const reviewTitle = review ? REVIEW_TITLE[review] : 'Lesson access'
  const footer = action ? BUTTON + 24 : 0
  return (
    <View style={{ flex: 1, backgroundColor: theme.canvas }}>
      <platform.Header title={reviewTitle} trailing={trailing}
        leading={review ? { title: 'Back', icon: 'chevron-left', disabled: model.busy, onPress: () => { setReview(null); setMessage(null) } } : leading} />
      <ScrollView contentContainerStyle={[styles.sheet, { paddingBottom: bottom + footer + 16 }]} keyboardShouldPersistTaps="handled" keyboardDismissMode="on-drag">
        {/* The student under the sheet title. Not the bar's subtitle: a principal toolbar item beside a trailing one stops the sheet body taking touches. */}
        <SheetIdentity title={reviewTitle} name={record.full_name} />
        {body}
      </ScrollView>
      <ScrollEdge edge="top" height={SHEET_TOP_EDGE} />
      {action && <ScrollEdge edge="bottom" height={sheetBottomEdge(bottom, footer)} />}
      {action && (
        <View style={[styles.footer, { bottom: bottom + 12 }]} pointerEvents="box-none">
          <GlassCapsule interactive tintColor={action.danger ? theme.danger : action.neutral ? undefined : theme.accent} style={[styles.cta, action.disabled && styles.off]}>
            <Pressable accessibilityRole="button" accessibilityLabel={action.title} accessibilityState={{ disabled: !!action.disabled }} disabled={action.disabled} onPress={action.onPress}
              style={styles.ctaFace}>
              <Text variant="button" color={action.danger ? '#ffffff' : action.neutral ? theme.text : theme.dark ? '#000000' : theme.onAccent}>{action.title}</Text>
            </Pressable>
          </GlassCapsule>
        </View>
      )}
    </View>
  )
}

/**
 * The access state at a glance: the status in its tone, the time left or since it ended as the headline, and the
 * grant's window as a bar between its start and expiry. The start shows only when the latest change is the grant
 * that set the current expiry.
 */
function AccessHero({ status, expiresAt, latest, now, at }: {
  status: LessonAccessStatus; expiresAt: string | null; latest: AccessEvent | undefined; now: Date; at: (iso: string) => string
}) {
  const theme = useTheme()
  const color = useTone()(TONE[status])
  const dated = (status === 'active' || status === 'expired') && !!expiresAt
  const startsAt = dated && latest && latest.expires_at === expiresAt ? latest.starts_at : null
  const elapsed = startsAt && expiresAt ? grantElapsed(startsAt, expiresAt, now) : null
  const revokedAt = status === 'revoked' ? latest?.revoked_at ?? null : null
  const headline = dated && expiresAt ? accessCountdown(expiresAt, now).figure
    : revokedAt ? accessCountdown(revokedAt, now).figure
      : status === 'locked' ? 'Not granted yet' : ACCESS_LABEL[status]
  const endLabel = status === 'active' ? 'Expires' : 'Ended'
  const spoken = [ACCESS_LABEL[status], headline, startsAt ? `Started ${at(startsAt)}` : null, dated && expiresAt ? `${endLabel} ${at(expiresAt)}` : null, revokedAt ? `Revoked ${at(revokedAt)}` : null]
  return (
    <View style={[styles.hero, { backgroundColor: theme.card, borderColor: theme.border }]} accessible accessibilityLabel={spoken.filter(Boolean).join(', ')}>
      <View style={styles.heroStatus}>
        <View style={styles.heroWell}>
          <View style={[StyleSheet.absoluteFill, { backgroundColor: color, opacity: 0.16, borderRadius: 14 }]} />
          <FeatureIcon name={STATUS_ICON[status]} size={18} color={color} />
        </View>
        <Text variant="title" color={color}>{ACCESS_LABEL[status]}</Text>
      </View>
      <Text variant="number" numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.7} color={status === 'locked' ? theme.muted : theme.text}>{headline}</Text>
      {dated && expiresAt && (
        <View style={styles.window}>
          {elapsed !== null && (
            <View style={[styles.track, { backgroundColor: theme.fill }]}>
              <View style={[styles.elapsed, { width: `${elapsed * 100}%`, backgroundColor: color }]} />
            </View>
          )}
          <View style={styles.dates}>
            {startsAt && (
              <View style={styles.flex}>
                <Text variant="caption" color={theme.muted}>Started</Text>
                <Text variant="callout">{at(startsAt)}</Text>
              </View>
            )}
            <View style={[styles.flex, startsAt && styles.end]}>
              <Text variant="caption" color={theme.muted}>{endLabel}</Text>
              <Text variant="callout">{at(expiresAt)}</Text>
            </View>
          </View>
        </View>
      )}
      {revokedAt && (
        <View>
          <Text variant="caption" color={theme.muted}>Revoked</Text>
          <Text variant="callout">{at(revokedAt)}</Text>
        </View>
      )}
    </View>
  )
}

/** The lesson as its banner (art and title), or the plain title when the lesson has no art; reviews add the status. */
function Summary({ title, artwork, status }: { title: string; artwork: ArtworkFields | null; status?: LessonAccessStatus }) {
  const label = [title, status ? ACCESS_LABEL[status] : null].filter(Boolean).join(', ')
  const badge = status && <Badge text={ACCESS_LABEL[status]} tone={TONE[status]} />
  return (
    <View accessible accessibilityLabel={label}>
      <Artwork banner artwork={artwork?.artwork} artwork_color={artwork?.artwork_color}
        fallback={(
          <View style={styles.summary}>
            <View style={styles.flex}><Text variant="cardTitle" numberOfLines={3}>{title}</Text></View>
            {badge}
          </View>
        )}>
        <Text variant="cardTitle" color="#ffffff" numberOfLines={3} style={styles.bannerTitle}>{title}</Text>
        {status && <View style={styles.bannerBadge}><Text variant="label" color="#ffffff">{ACCESS_LABEL[status]}</Text></View>}
      </Artwork>
    </View>
  )
}

const LESSON_WIDTHS = ['68%', '54%', '74%', '60%', '66%'] as const

/** Matches LearningAccessPage grouped rows: title + detail lines on left and status label on right. */
function LessonsListSkeleton() {
  const theme = useTheme()
  return (
    <View accessible accessibilityLabel="Loading lessons">
      {LESSON_WIDTHS.map((titleWidth, i) => (
        <View key={i} style={[styles.shell, { backgroundColor: theme.card, borderColor: theme.border }, i === 0 && styles.first, i === LESSON_WIDTHS.length - 1 && styles.last]}>
          {i > 0 && <View style={[styles.hairline, { backgroundColor: theme.border }]} />}
          <View style={styles.row}>
            <View style={styles.flex}>
              <BoneLine height={20} size={13} width={titleWidth} />
              <BoneLine height={18} size={11} width={i % 2 === 0 ? '48%' : '38%'} />
            </View>
            <Bone style={{ width: 52, height: 14, borderRadius: 7 }} />
          </View>
        </View>
      ))}
    </View>
  )
}

/** Matches LessonAccessPageView: summary title, access hero card with window bar, and history rows. */
function LessonAccessSkeleton() {
  const theme = useTheme()
  return (
    <View accessible accessibilityLabel="Loading access" style={styles.skeletonSheet}>
      <Bone style={styles.skeletonBanner} />
      <View style={[styles.hero, { backgroundColor: theme.card, borderColor: theme.border }]}>
        <View style={styles.heroStatus}>
          <Bone style={styles.heroWell} />
          <BoneLine height={20} size={13} width={76} />
        </View>
        <BoneLine height={36} size={24} width="46%" />
        <View style={styles.window}>
          <Bone style={styles.track} />
          <View style={styles.dates}>
            <View style={styles.flex}>
              <BoneLine height={16} size={10} width={52} />
              <BoneLine height={20} size={13} width={96} />
            </View>
            <View style={[styles.flex, styles.end]}>
              <BoneLine height={16} size={10} width={48} />
              <BoneLine height={20} size={13} width={96} />
            </View>
          </View>
        </View>
      </View>
      <View style={styles.skeletonHistoryHead}>
        <BoneLine height={22} size={14} width={68} />
      </View>
      <Group>
        {[0, 1].map((i) => (
          <View key={i} style={styles.event}>
            <View style={styles.eventLine}>
              <BoneLine height={20} size={13} width={i === 0 ? '44%' : '52%'} />
              <BoneLine height={18} size={11} width={76} />
            </View>
          </View>
        ))}
      </Group>
    </View>
  )
}

const styles = StyleSheet.create({
  scrollWrap: { flex: 1 },
  skeletonSheet: { gap: 14 },
  skeletonBanner: { height: 96, borderRadius: 20 },
  skeletonHistoryHead: { marginTop: 8 },
  head: { gap: 12, marginBottom: 12 },
  flex: { flex: 1, minWidth: 0, gap: 2 },
  filters: { flexDirection: 'row', gap: 8, paddingHorizontal: 16, paddingVertical: 2 },
  bleed: { marginHorizontal: -16 },
  list: { padding: 16 },
  shell: { overflow: 'hidden', borderLeftWidth: StyleSheet.hairlineWidth * 2, borderRightWidth: StyleSheet.hairlineWidth * 2 },
  first: { borderTopLeftRadius: 20, borderTopRightRadius: 20, borderTopWidth: StyleSheet.hairlineWidth * 2 },
  last: { borderBottomLeftRadius: 20, borderBottomRightRadius: 20, borderBottomWidth: StyleSheet.hairlineWidth * 2 },
  hairline: DIVIDER,
  row: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 16, paddingVertical: 12, minHeight: 64 },
  sheet: { padding: 16, gap: 14 },
  statusLine: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 16, paddingVertical: 13 },
  buttons: { flexDirection: 'row', gap: 10, flexWrap: 'wrap' },
  noteLink: { alignSelf: 'flex-start', paddingHorizontal: 4, paddingVertical: 4 },
  hero: { borderRadius: 20, borderWidth: StyleSheet.hairlineWidth * 2, padding: 18, gap: 10 },
  heroStatus: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  heroWell: { width: 28, height: 28, alignItems: 'center', justifyContent: 'center' },
  window: { gap: 12, marginTop: 6 },
  track: { height: 6, borderRadius: 3, overflow: 'hidden' },
  elapsed: { height: 6, borderRadius: 3 },
  dates: { flexDirection: 'row', gap: 12 },
  end: { alignItems: 'flex-end' },
  bannerTitle: { fontSize: 20, lineHeight: 26 },
  bannerBadge: { alignSelf: 'flex-start', paddingHorizontal: 9, paddingVertical: 3, borderRadius: 10, backgroundColor: 'rgba(255,255,255,0.22)' },
  summary: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  amount: { gap: 6 },
  amountLine: { flexDirection: 'row', gap: 10, alignItems: 'center' },
  number: { width: 96, minHeight: 46, borderRadius: 14, borderWidth: StyleSheet.hairlineWidth * 2, paddingHorizontal: 14, textAlign: 'center' },
  segments: { flexDirection: 'row', borderRadius: 22, padding: 3 },
  segment: { flex: 1, minHeight: 40, borderRadius: 19, alignItems: 'center', justifyContent: 'center' },
  footer: { position: 'absolute', left: 16, right: 16 },
  cta: { height: BUTTON, borderRadius: BUTTON / 2, overflow: 'hidden' },
  ctaFace: { flex: 1, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 20 },
  off: { opacity: 0.45 },
  flex1: { flex: 1, minWidth: 0 },
  eventLine: { flexDirection: 'row', alignItems: 'baseline', gap: 12 },
  input: { minHeight: 80, borderRadius: 14, borderWidth: StyleSheet.hairlineWidth * 2, paddingHorizontal: 14, paddingVertical: 12, textAlignVertical: 'top' },
  event: { paddingHorizontal: 16, paddingVertical: 12, gap: 2 },
})
