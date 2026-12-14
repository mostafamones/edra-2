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
import { ACCESS_LABEL, accessDetail, filterLessons, type LessonFilter } from './present.ts'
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
      <Text variant="callout" color={theme.muted}>{[record.full_name, record.level_name, record.track_name].filter(Boolean).join(' · ')}</Text>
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

/**
 * One lesson's access for this student, as the web lesson Access tab: grant the default duration, extend, and
 * (Owners, Head Admins, Admins) revoke with a reason. Each action is confirmed first; an unanswered one keeps its
 * key for Retry.
 */
export function LessonAccessPageView({ context, deps, record, lessonId, title, leading, trailing, timeZone, platform }: {
  context: AcademyContext; deps: TeachingDeps; record: StudentRecord; lessonId: string; title: string
  leading: HeaderProps['leading']; trailing: HeaderProps['trailing']; timeZone: string | null; platform: Platform
}) {
  const theme = useTheme()
  const tone = useTone()
  const [model] = useState(() => new LessonAccessModel(context, lessonId, { id: record.id, name: record.full_name }, deps))
  useModel(model)
  useEffect(() => void model.load(), [model])
  const [message, setMessage] = useState<{ text: string; uncertain: boolean } | null>(null)
  const [reason, setReason] = useState('')
  const [revoking, setRevoking] = useState(false)
  const at = (iso: string) => dayTime(iso, timeZone)
  const row = model.row
  const page = model.page
  const report = (outcome: Outcome | null, done?: string) => {
    if (!outcome) return
    if (outcome.ok) {
      setMessage(done ? { text: done, uncertain: false } : null)
      setRevoking(false)
      setReason('')
    } else setMessage({ text: outcome.uncertain ? "Couldn't confirm the change. Retry sends the same request." : outcome.message, uncertain: outcome.uncertain })
  }
  const confirm = (label: string, run: () => Promise<Outcome | null>, done: string, destructive = false) => platform.present({
    style: 'alert',
    title: `${label} for ${record.full_name}?`,
    actions: [{ title: 'Cancel', role: 'cancel' }, { title: label, role: destructive ? 'destructive' : 'default', onPress: async () => report(await run(), done) }],
  })

  let body
  if (model.state.kind === 'failed') body = <Empty text={model.state.message} action="Retry" onAction={() => void model.load()} />
  else if (model.state.kind !== 'loaded' && !row) body = <Pending label="Loading access" />
  else if (!row || !page) body = <Notice icon="alert-02" title="This lesson isn’t available to this student" />
  else {
    const status = row.access.status
    const canIssue = page.can_issue && row.connected && !row.suspended && !model.pending
    body = (
      <>
        <Group>
          <View style={styles.statusLine}>
            <Text variant="title" style={styles.flex}>Access</Text>
            <Badge text={ACCESS_LABEL[status]} tone={TONE[status]} />
          </View>
          <Field label="Details" value={accessDetail(row.access, at)} />
          <Field label="Account" value={row.suspended ? 'Suspended' : row.connected ? 'Linked' : 'Not connected'} />
        </Group>
        {message && (
          <Notice icon={message.uncertain ? 'cloud-off' : 'alert-02'} tone={message.uncertain ? 'warning' : 'info'} title={message.text}
            action={message.uncertain && model.pending ? 'Retry' : undefined} onAction={message.uncertain ? async () => report(await model.retry(), 'Done') : undefined} />
        )}
        {canIssue && (status === 'locked' || status === 'revoked') && (
          <PrimaryButton title={`Grant ${page.default_days} ${page.default_days === 1 ? 'day' : 'days'}`} disabled={model.busy}
            onPress={() => confirm(`Grant ${page.default_days} days`, () => model.grant(null), 'Access granted')} />
        )}
        {canIssue && (status === 'active' || status === 'expired') && (
          <View style={styles.buttons}>
            <View style={styles.flex}><SecondaryButton title="Extend 1 day" disabled={model.busy} onPress={() => confirm('Extend 1 day', () => model.grant(24), 'Access extended')} /></View>
            <View style={styles.flex}><SecondaryButton title="Extend 7 days" disabled={model.busy} onPress={() => confirm('Extend 7 days', () => model.grant(168), 'Access extended')} /></View>
          </View>
        )}
        {page.manager && status === 'active' && row.access.grant_id && !model.pending && (
          revoking ? (
            <View style={styles.revoke}>
              <TextInput value={reason} onChangeText={setReason} placeholder="Reason" accessibilityLabel="Reason for revoking" maxLength={1000} multiline
                placeholderTextColor={theme.muted} style={[type.field, styles.input, { color: theme.text, backgroundColor: theme.card, borderColor: theme.border }]} />
              <View style={styles.buttons}>
                <View style={styles.flex}><SecondaryButton title="Cancel" onPress={() => { setRevoking(false); setReason('') }} /></View>
                <View style={styles.flex}>
                  <PrimaryButton title="Revoke" disabled={!reason.trim() || model.busy} onPress={() => confirm('Revoke access', () => model.revoke(reason), 'Access revoked', true)} />
                </View>
              </View>
            </View>
          ) : <SecondaryButton title="Revoke access" disabled={model.busy} onPress={() => setRevoking(true)} />
        )}
        {model.pending && message?.uncertain && <SecondaryButton title="Discard" onPress={() => { model.discardPending(); setMessage(null); void model.load() }} />}
        {model.events.length > 0 && (
          <>
            <SectionTitle title="History" />
            <Group>
              {model.events.map((e) => (
                <View key={e.id} style={styles.event} accessible>
                  <Text variant="title">{eventLabel(e.kind)}</Text>
                  <Text variant="small" color={theme.muted}>{[`${at(e.starts_at)} – ${at(e.expires_at)}`, e.revoked_at ? `Revoked ${at(e.revoked_at)}` : null].filter(Boolean).join(' · ')}</Text>
                  {e.reason && <Text variant="small" color={tone('bad')}>{e.reason}</Text>}
                </View>
              ))}
            </Group>
          </>
        )}
      </>
    )
  }
  return (
    <View style={{ flex: 1, backgroundColor: theme.canvas }}>
      <platform.Header title={title} leading={leading} trailing={trailing} />
      <ScrollView contentContainerStyle={styles.sheet} keyboardShouldPersistTaps="handled">{body}</ScrollView>
    </View>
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
  hairline: { height: StyleSheet.hairlineWidth, marginLeft: 16 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 16, paddingVertical: 12, minHeight: 64 },
  sheet: { padding: 16, gap: 14 },
  statusLine: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 16, paddingVertical: 13 },
  buttons: { flexDirection: 'row', gap: 10, flexWrap: 'wrap' },
  revoke: { gap: 10 },
  input: { minHeight: 80, borderRadius: 14, borderWidth: StyleSheet.hairlineWidth * 2, paddingHorizontal: 14, paddingVertical: 12, textAlignVertical: 'top' },
  event: { paddingHorizontal: 16, paddingVertical: 12, gap: 2 },
})
