import { useEffect, useState } from 'react'
import { FlatList, Image, KeyboardAvoidingView, Platform as RNPlatform, Pressable, ScrollView, StyleSheet, TextInput, View } from 'react-native'
import { Bone, BoneLine, InlineBone, Notice, Text } from '../../design/components.tsx'
import { useThemeColors as useColors } from '../../design/colors.ts'
import { useTheme } from '../../design/theme.ts'
import { type } from '../../design/type.ts'
import { useEditorGuard } from '../../design/useEditorGuard.ts'
import { FeatureIcon } from '../../platform/chrome/FeatureIcon.tsx'
import { FilterChip } from '../../platform/chrome/Controls'
import { ScrollEdge } from '../../platform/chrome/StatusBarBlur'
import { SHEET_TOP_EDGE } from '../../platform/chrome/scrollEdgeLayout.ts'
import type { LessonAccessPage, LessonAccessStatus } from '../students/contract.ts'
import { dayTime } from '../students/format.ts'
import { ACCESS_LABEL, accessDetail } from '../students/present.ts'
import { Badge, Initials, type Tone } from '../students/ui.tsx'
import { DIVIDER } from '../../design/divider.ts'
import { Model, type AcademyContext } from '../sessions/port.ts'
import type { LoadState } from '../sessions/live.ts'
import { useDebounced, useModel } from '../sessions/screens/hooks.ts'
import { failure, type TeachingDeps } from '../teaching/models.ts'
import { ActionButton, Empty, PlainBadge, SearchField, SectionTitle } from '../teaching/ui.tsx'
import { ACADEMY_ZONE, Box, Line, type Platform } from './LessonScreen.tsx'
import type { CatalogModel, CreateLessonModel, LessonModel } from './models.ts'
import { authorNames, historyWhen, programLabel, timeAgo } from './present.ts'
import type { HistoryEntry } from './contract.ts'

/**
 * The web's Version history: one timeline, newest first. A publication owns the saves before it; each entry shows what
 * changed, who made it (small avatars) and when, with the specific changes behind a disclosure. Servers without the
 * timeline get the plain list of publications and saves.
 */
export function LessonHistoryPage({ model, title, platform }: { model: LessonModel; title: string; platform: Platform }) {
  const theme = useTheme()
  const colors = useColors()
  useModel(model)
  useEffect(() => void model.loadHistory(), [model])
  const history = model.history
  const at = (iso: string) => dayTime(iso, ACADEMY_ZONE)
  const KIND = { created: 'Created', saved: 'Draft saved', version: 'Version saved' } as const
  const now = new Date()
  const detail = model.detail
  const live = !!detail && detail.published_revision > 0 && detail.state !== 'archived'
  const liveKey = live ? history?.entries?.find((e) => e.kind === 'published')?.key : undefined
  return (
    <View style={[styles.fill, { backgroundColor: theme.canvas }]}>
      <platform.Header title="Version history" subtitle={title} />
      <View style={styles.fill}>
      <ScrollView contentContainerStyle={[styles.content, styles.history, { paddingBottom: platform.useBottomInset() + 24 }]}>
        {model.historyState.kind === 'failed' && <Notice icon="cloud-off" title={model.historyState.message} action="Retry" onAction={() => void model.loadHistory()} />}
        {!history ? (model.historyState.kind !== 'failed' && <HistoryTimelineSkeleton />) : history.entries ? (
          history.entries.length ? (
            <View>
              {history.entries.map((entry, index) => (
                <HistoryRow key={entry.key} entry={entry} live={entry.key === liveKey} last={index === history.entries!.length - 1} now={now} />
              ))}
            </View>
          ) : <Empty text="No history yet" />
        ) : (
          <>
            <SectionTitle gap={10} title="Publications" />
            {history.revisions.length ? (
              <Box>
                {history.revisions.map((r) => (
                  <Line key={r.revision} icon="view" title={`Revision ${r.revision}${r.title ? ` · ${r.title}` : ''}`}
                    detail={[at(r.at), r.by?.name].filter(Boolean).join(' · ')} />
                ))}
              </Box>
            ) : <Text variant="small" color={colors.secondary}>Not published yet</Text>}
            <SectionTitle gap={10} title="Drafts" />
            {history.drafts.length ? (
              <Box>
                {history.drafts.map((d, i) => (
                  <Line key={`${d.at}:${i}`} icon={d.kind === 'version' ? 'checkmark-circle-02' : 'edit-02'} title={KIND[d.kind] ?? d.kind}
                    detail={[at(d.at), d.by?.name, d.title].filter(Boolean).join(' · ')} />
                ))}
              </Box>
            ) : <Text variant="small" color={colors.secondary}>No saved drafts</Text>}
          </>
        )}
      </ScrollView>
      <ScrollEdge edge="top" height={SHEET_TOP_EDGE} />
      </View>
    </View>
  )
}

/** One timeline entry: a marker on the rail, the headline and when, then who made it and what changed. */
function HistoryRow({ entry, live, last, now }: { entry: HistoryEntry; live: boolean; last: boolean; now: Date }) {
  const colors = useColors()
  const [open, setOpen] = useState(false)
  const published = entry.kind === 'published'
  const summary = entry.summary
  const specifics = summary ? [...summary.lines, ...summary.details] : []
  const people = entry.creators.filter((c): c is NonNullable<typeof c> => !!c?.name)
  const when = historyWhen(entry.at, now, ACADEMY_ZONE, (iso) => dayTime(iso, ACADEMY_ZONE))
  const state = [live ? 'Live' : null, entry.scheduled ? 'Scheduled' : null, published ? null : entry.version ? 'Saved version' : 'Draft'].filter(Boolean)
  return (
    <View style={styles.entry}>
      <View style={styles.rail} importantForAccessibility="no-hide-descendants" accessibilityElementsHidden>
        <View style={styles.marker}>
          {live ? <View style={[styles.liveDot, { backgroundColor: colors.label }]} />
            : <FeatureIcon name={published ? 'checkmark-circle-02' : 'edit-02'} size={15} color={colors.secondary} />}
        </View>
        {!last && <View style={[styles.railLine, { backgroundColor: colors.separator }]} />}
      </View>
      <View style={[styles.entryBody, !last && styles.entryGap]}>
        <View accessible accessibilityLabel={[summary?.headline || (published ? 'Published' : 'Draft'), ...state, when, timeAgo(entry.at, now)].join(', ')}>
          <Text variant="title">{summary?.headline || (published ? 'Published' : 'Draft')}</Text>
          <Text variant="small" color={colors.secondary} numberOfLines={2}>
            {state.map((s) => <Text key={s} variant="small" color={s === 'Live' ? colors.label : colors.secondary}>{`${s} · `}</Text>)}
            {when}
            <Text variant="small" color={colors.separator}>{'  |  '}</Text>
            {timeAgo(entry.at, now)}
          </Text>
        </View>
        <View style={[styles.facts, { backgroundColor: colors.tile }]}>
          <View style={styles.fact}>
            <Text variant="caption" color={colors.secondary} style={styles.factLabel}>Created by</Text>
            {people.length ? (
              <View style={styles.people} accessible accessibilityLabel={people.map((p) => p.name).join(', ')}>
                <View style={styles.faces}>
                  {people.slice(0, 3).map((p, i) => (
                    <View key={p.id} style={[styles.face, i > 0 && styles.overlap, { borderColor: colors.tile }]}><EditorAvatar uri={p.avatar_url} name={p.name!} /></View>
                  ))}
                </View>
                <Text variant="callout" numberOfLines={1} style={styles.flex}>{authorNames(people.map((p) => p.name!))}</Text>
              </View>
            ) : <Text variant="callout" color={colors.secondary}>Untracked</Text>}
          </View>
          {!summary ? (
            <View style={styles.fact}>
              <Text variant="caption" color={colors.secondary} style={styles.factLabel}>Changes</Text>
              <Text variant="callout" color={colors.secondary}>Unavailable</Text>
            </View>
          ) : summary.fields.length > 0 && (
            <View style={styles.fact}>
              <Text variant="caption" color={colors.secondary} style={styles.factLabel}>Changes</Text>
              <View style={styles.fields}>{summary.fields.map((f) => <PlainBadge key={f} text={f} />)}</View>
              {specifics.length > 0 && (
                <Pressable accessibilityRole="button" accessibilityLabel={open ? 'Hide details' : 'Show details'} accessibilityState={{ expanded: open }} hitSlop={10}
                  onPress={() => setOpen((o) => !o)} style={{ transform: [{ rotate: open ? '180deg' : '0deg' }] }}>
                  <FeatureIcon name="arrow-down-01" size={16} color={colors.secondary} />
                </Pressable>
              )}
            </View>
          )}
          {open && specifics.length > 0 && (
            <View style={[styles.specifics, { borderTopColor: colors.separator }]}>
              {specifics.map((line, i) => (
                <View key={i} style={styles.bulletLine}>
                  <View style={[styles.bullet, { backgroundColor: colors.secondary }]} />
                  <Text variant="small" style={styles.flex}>{line}</Text>
                </View>
              ))}
            </View>
          )}
        </View>
      </View>
    </View>
  )
}

/** A small editor picture; without one, neutral initials (this page stays monochrome). */
function EditorAvatar({ uri, name }: { uri: string | null; name: string }) {
  const [failed, setFailed] = useState(false)
  if (!uri || failed) return <Initials name={name} size={20} />
  return <Image source={{ uri }} style={styles.avatar} accessibilityIgnoresInvertColors onError={() => setFailed(true)} />
}

type AccessRow = LessonAccessPage['records'][number]

/** One lesson's eligible students, 10 per page by name, searched and filtered by the server. */
export class LessonAccessList extends Model {
  state: LoadState = { kind: 'idle' }
  rows: readonly AccessRow[] = []
  hasMore = false
  meta: Omit<LessonAccessPage, 'records' | 'records_has_more'> | null = null
  loadingMore = false
  private page = 0
  private query = { q: '', status: null as LessonAccessStatus | null }
  private generation = 0
  readonly context: AcademyContext
  readonly lessonId: string
  private readonly deps: TeachingDeps

  constructor(context: AcademyContext, lessonId: string, deps: TeachingDeps) {
    super()
    this.context = context
    this.lessonId = lessonId
    this.deps = deps
  }

  private path(page: number) {
    const params = [`page=${page}`, this.query.q ? `q=${encodeURIComponent(this.query.q)}` : null, this.query.status ? `status=${this.query.status}` : null].filter(Boolean).join('&')
    return `api/v1/academies/${this.context.academyId}/lessons/${this.lessonId}/access?${params}`
  }

  async load(query = this.query): Promise<void> {
    const generation = ++this.generation
    this.query = { q: query.q.trim().slice(0, 100), status: query.status }
    this.state = { kind: 'loading' }
    this.changed()
    const result = await this.deps.api.get<LessonAccessPage>(this.path(0))
    if (generation !== this.generation || !this.deps.isCurrent(this.context)) return
    if (result.ok) {
      const { records, records_has_more, ...meta } = result.value
      this.rows = records
      this.hasMore = records_has_more
      this.meta = meta
      this.page = 0
      this.state = { kind: 'loaded' }
    } else {
      const message = await failure(this.deps.owner, result.error)
      if (generation !== this.generation) return
      this.state = message === null ? { kind: this.rows.length ? 'loaded' : 'idle' } : { kind: 'failed', message }
    }
    this.changed()
  }

  async more(): Promise<void> {
    if (!this.hasMore || this.loadingMore) return
    const generation = this.generation
    this.loadingMore = true
    this.changed()
    const result = await this.deps.api.get<LessonAccessPage>(this.path(this.page + 1))
    if (generation !== this.generation || !this.deps.isCurrent(this.context)) return
    this.loadingMore = false
    if (result.ok) {
      const seen = new Set(this.rows.map((r) => r.id))
      this.rows = [...this.rows, ...result.value.records.filter((r) => !seen.has(r.id))]
      this.hasMore = result.value.records_has_more
      this.page += 1
    }
    this.changed()
  }
}

const STATUS_FILTERS: { key: LessonAccessStatus | null; title: string }[] = [
  { key: null, title: 'All' }, { key: 'active', title: 'Active' }, { key: 'expired', title: 'Expired' }, { key: 'locked', title: 'Locked' }, { key: 'revoked', title: 'Revoked' },
]
const ACCESS_TONE: Record<LessonAccessStatus, Tone> = { active: 'good', expired: 'warn', locked: 'muted', revoked: 'bad' }

/**
 * The lesson's Access list, laid out as Students: search and status chips on top, then one card of rows with
 * initials, the name and the access as a badge and its date. A row opens the same access review as Students.
 */
export function LessonAccessListPage({ list, title, onOpen, platform }: {
  list: LessonAccessList; title: string; onOpen: (record: { id: string; full_name: string }) => void; platform: Platform
}) {
  const theme = useTheme()
  useModel(list)
  const [search, setSearch] = useState('')
  const [status, setStatus] = useState<LessonAccessStatus | null>(null)
  // One read on open (the debounced effect also runs first, immediately, for empty search), then one per change.
  useDebounced(`${search}|${status}`, search ? 300 : 0, () => void list.load({ q: search, status }))
  const at = (iso: string) => dayTime(iso, ACADEMY_ZONE)
  const header = (
    <View style={styles.header}>
      <SearchField value={search} onChange={setSearch} label="Search students" />
      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.filters} style={styles.bleed}>
        {STATUS_FILTERS.map((f) => (
          <FilterChip key={f.key ?? 'all'} label={f.title} accessibilityLabel={`Access, ${f.title}`} selected={status === f.key} onPress={() => setStatus(f.key)} />
        ))}
      </ScrollView>
      {list.meta && !list.meta.can_issue && <Notice icon="alert-02" title="Access can't be granted for this lesson right now." />}
      {list.state.kind === 'failed' && list.rows.length > 0 && <Notice icon="wifi-off-01" title={list.state.message} action="Retry" onAction={() => void list.load()} />}
      {list.rows.length > 0 && <SectionTitle gap={12} top={0} title={search || status ? 'Results' : 'Eligible students'} />}
    </View>
  )
  let empty
  if (list.state.kind === 'failed') empty = <Empty text={list.state.message} action="Retry" onAction={() => void list.load()} />
  else if (list.state.kind !== 'loaded') empty = <AccessListSkeleton />
  else if (search || status) empty = <Empty text="No matching students" action="Clear filters" onAction={() => { setSearch(''); setStatus(null) }} />
  else empty = <Empty text="No eligible students" />
  return (
    <View style={[styles.fill, { backgroundColor: theme.canvas }]}>
      <platform.Header title="Student access" subtitle={title} />
      <View style={styles.fill}>
      <FlatList
        data={list.state.kind === 'loading' && !list.rows.length ? [] : list.rows}
        keyExtractor={(r) => r.id}
        ListHeaderComponent={header}
        ListEmptyComponent={empty}
        keyboardDismissMode="on-drag"
        keyboardShouldPersistTaps="handled"
        contentContainerStyle={[styles.list, { paddingBottom: platform.useBottomInset() + 24 }]}
        onEndReached={() => void list.more()}
        ListFooterComponent={list.loadingMore ? <InlineBone width={84} height={14} radius={7} label="Loading more" style={styles.moreBusy} /> : undefined}
        renderItem={({ item, index }) => (
          <AccessRowView row={item} first={index === 0} last={index === list.rows.length - 1} at={at} onPress={() => onOpen({ id: item.id, full_name: item.name })} />
        )}
      />
      <ScrollEdge edge="top" height={SHEET_TOP_EDGE} />
      </View>
    </View>
  )
}

function AccessRowView({ row, first, last, at, onPress }: { row: AccessRow; first: boolean; last: boolean; at: (iso: string) => string; onPress: () => void }) {
  const theme = useTheme()
  const status = row.access.status
  // The account state outranks the grant: without an account or while suspended the student can't watch either way.
  const blocked = !row.connected ? 'No account' : row.suspended ? 'Suspended' : null
  const detail = status === 'locked' ? null : accessDetail(row.access, at)
  return (
    <View style={[styles.shell, { backgroundColor: theme.card }, first && styles.first, last && styles.last]}>
      {!first && <View style={[styles.hairline, { backgroundColor: theme.border }]} />}
      <Pressable accessibilityRole="button" accessibilityLabel={[row.name, ACCESS_LABEL[status], detail, blocked].filter(Boolean).join(', ')}
        onPress={onPress} style={({ pressed }) => [styles.row, pressed && { backgroundColor: theme.fill }]}>
        <Initials name={row.name} size={42} />
        <View style={styles.text}>
          <Text variant="title" numberOfLines={1}>{row.name}</Text>
          <View style={styles.meta}>
            <Badge text={ACCESS_LABEL[status]} tone={ACCESS_TONE[status]} />
            {blocked && <Badge text={blocked} tone="bad" />}
            {!!detail && <Text variant="small" color={theme.muted} numberOfLines={1} style={styles.shrink}>{detail}</Text>}
          </View>
        </View>
      </Pressable>
      <View pointerEvents="none" style={[StyleSheet.absoluteFill, styles.edges, { borderColor: theme.border }, first && styles.first, last && styles.last]} />
    </View>
  )
}

/** A new draft lesson: title and program in the catalog's year. Every staff role may create; the server decides. */
export function CreateLessonPage({ model, catalog, onCancel, onCreated, platform }: {
  model: CreateLessonModel; catalog: CatalogModel; onCancel: () => void; onCreated: (lessonId: string, title: string) => void; platform: Platform
}) {
  const theme = useTheme()
  const colors = useColors()
  useModel(model)
  useModel(catalog)
  const programs = catalog.catalog?.programs ?? []
  const year = catalog.catalog?.academic_year
  const [title, setTitle] = useState('')
  const [program, setProgram] = useState<string | null>(programs.length === 1 ? programs[0]!.id : null)
  const chosen = programs.find((p) => p.id === program) ?? null
  const cancel = useEditorGuard({ dirty: !!title.trim(), busy: model.busy, onLeave: onCancel, present: platform.present })
  const ready = !!title.trim() && title.trim().length <= 200 && !!chosen && !!year && !year.closed && !model.busy
  const create = async () => {
    if (!chosen || !year) return
    const id = await model.create({ yearId: year.id, levelId: chosen.level_id, trackId: chosen.track_id, title })
    if (id) onCreated(id, title.trim())
  }
  return (
    <View style={[styles.fill, { backgroundColor: theme.canvas }]}>
      <platform.Header title="New lesson" leading={{ title: 'Cancel', role: 'cancel', disabled: model.busy, onPress: cancel }}
        trailing={{ title: 'Create', role: 'confirm', disabled: !ready, busy: model.busy, onPress: () => void create() }} />
      <KeyboardAvoidingView style={styles.fill} behavior={RNPlatform.OS === 'ios' ? 'padding' : undefined}>
        <View style={styles.fill}>
        <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
          {model.error && <Notice icon="alert-02" tone="warning" title={model.error} />}
          {year?.closed && <Notice icon="archive-02" title="This academic year is closed." />}
          <Text variant="label" color={colors.secondary}>Title</Text>
          <TextInput value={title} onChangeText={setTitle} maxLength={200} autoFocus accessibilityLabel="Lesson title" placeholder="Title" placeholderTextColor={colors.secondary}
            style={[type.field, styles.input, { color: colors.label, backgroundColor: colors.tile, borderColor: colors.separator }]} />
          <SectionTitle gap={10} title="Program" detail={year ? `${year.start_year}–${year.start_year + 1}${year.closed ? ' · Closed' : ''}` : undefined} />
          {!programs.length ? <Empty text="No programs in this year" /> : (
            <Box>
              {programs.map((p) => (
                <Pressable key={p.id} accessibilityRole="radio" accessibilityState={{ checked: p.id === program }} onPress={() => setProgram(p.id)}
                  style={({ pressed }) => [styles.row, pressed && { backgroundColor: colors.fill }]}>
                  <Text variant="title" style={styles.flex}>{programLabel(p)}</Text>
                  {p.id === program && <FeatureIcon name="tick-02" size={20} color={theme.accentText} />}
                </Pressable>
              ))}
            </Box>
          )}
          <ActionButton title="Create draft" prominent disabled={!ready} busy={model.busy} onPress={() => void create()} />
        </ScrollView>
        <ScrollEdge edge="top" height={SHEET_TOP_EDGE} />
        </View>
      </KeyboardAvoidingView>
    </View>
  )
}

/** Matches LessonHistoryPage timeline entries: marker + connecting rail beside headline and facts card. */
function HistoryTimelineSkeleton() {
  const colors = useColors()
  return (
    <View accessible accessibilityLabel="Loading history">
      {[0, 1, 2].map((i) => {
        const last = i === 2
        return (
          <View key={i} style={styles.entry}>
            <View style={styles.rail}>
              <Bone style={styles.skeletonMarker} />
              {!last && <View style={[styles.railLine, { backgroundColor: colors.separator }]} />}
            </View>
            <View style={[styles.entryBody, !last && styles.entryGap]}>
              <View>
                <BoneLine height={20} size={14} width={i % 2 === 0 ? '58%' : '46%'} />
                <BoneLine height={16} size={11} width="42%" />
              </View>
              <View style={[styles.facts, { backgroundColor: colors.tile }]}>
                <View style={styles.fact}>
                  <BoneLine height={18} size={10} width={64} />
                  <BoneLine height={18} size={12} width="52%" />
                </View>
                <View style={styles.fact}>
                  <BoneLine height={18} size={10} width={64} />
                  <Bone style={styles.skeletonPill} />
                </View>
              </View>
            </View>
          </View>
        )
      })}
    </View>
  )
}

/** Matches LessonAccessListPage's grouped student rows with 42pt initials circle, name, and access badge. */
function AccessListSkeleton() {
  const theme = useTheme()
  return (
    <View accessible accessibilityLabel="Loading students" style={[styles.skeletonCard, { backgroundColor: theme.card, borderColor: theme.border }]}>
      {(['62%', '48%', '70%', '54%', '66%'] as const).map((w, i) => (
        <View key={i}>
          {i > 0 && <View style={[styles.hairline, { backgroundColor: theme.border }]} />}
          <View style={styles.row}>
            <Bone style={styles.skeletonAvatar} />
            <View style={styles.text}>
              <BoneLine height={20} size={14} width={w} />
              <View style={styles.meta}>
                <Bone style={styles.skeletonPill} />
                <BoneLine height={16} size={11} width={78} />
              </View>
            </View>
          </View>
        </View>
      ))}
    </View>
  )
}

const styles = StyleSheet.create({
  history: { paddingTop: 16 },
  entry: { flexDirection: 'row', gap: 12 },
  rail: { width: 22, alignItems: 'center' },
  marker: { width: 22, height: 22, alignItems: 'center', justifyContent: 'center', marginTop: 1 },
  liveDot: { width: 12, height: 12, borderRadius: 6 },
  railLine: { flex: 1, width: StyleSheet.hairlineWidth * 2, marginTop: 6, marginBottom: -2 },
  entryBody: { flex: 1, minWidth: 0, gap: 8 },
  entryGap: { paddingBottom: 28 },
  facts: { borderRadius: 14, paddingHorizontal: 12, paddingVertical: 10, gap: 8 },
  fact: { flexDirection: 'row', alignItems: 'flex-start', gap: 10 },
  factLabel: { width: 76, lineHeight: 20 },
  people: { flex: 1, minWidth: 0, flexDirection: 'row', alignItems: 'center', gap: 8 },
  faces: { flexDirection: 'row' },
  face: { borderRadius: 12, borderWidth: 2 },
  overlap: { marginStart: -8 },
  avatar: { width: 20, height: 20, borderRadius: 10 },
  fields: { flex: 1, minWidth: 0, flexDirection: 'row', flexWrap: 'wrap', gap: 4 },
  specifics: { borderTopWidth: StyleSheet.hairlineWidth, paddingTop: 8, gap: 4 },
  bulletLine: { flexDirection: 'row', alignItems: 'flex-start', gap: 8 },
  bullet: { width: 4, height: 4, borderRadius: 2, marginTop: 8, opacity: 0.6 },
  fill: { flex: 1 },
  flex: { flex: 1, minWidth: 0, gap: 2 },
  content: { paddingHorizontal: 16, paddingTop: 8, gap: 10 },
  header: { gap: 10, paddingBottom: 12 },
  list: { paddingHorizontal: 16, paddingTop: 8 },
  bleed: { marginHorizontal: -16 },
  filters: { flexDirection: 'row', gap: 8, paddingHorizontal: 16, paddingVertical: 2 },
  shell: { overflow: 'hidden' },
  edges: { borderLeftWidth: StyleSheet.hairlineWidth * 2, borderRightWidth: StyleSheet.hairlineWidth * 2 },
  first: { borderTopWidth: StyleSheet.hairlineWidth * 2, borderTopLeftRadius: 20, borderTopRightRadius: 20 },
  last: { borderBottomWidth: StyleSheet.hairlineWidth * 2, borderBottomLeftRadius: 20, borderBottomRightRadius: 20 },
  hairline: DIVIDER,
  text: { flex: 1, minWidth: 0, gap: 5 },
  meta: { flexDirection: 'row', alignItems: 'center', gap: 6, minWidth: 0, overflow: 'hidden' },
  shrink: { flexShrink: 1 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 16, paddingVertical: 12, minHeight: 56 },
  input: { borderRadius: 14, borderWidth: StyleSheet.hairlineWidth * 2, paddingHorizontal: 14, minHeight: 48 },
  moreBusy: { alignSelf: 'center', paddingVertical: 16 },
  skeletonMarker: { width: 16, height: 16, borderRadius: 8, marginTop: 3 },
  skeletonPill: { width: 62, height: 22, borderRadius: 11 },
  skeletonCard: { borderRadius: 20, borderWidth: StyleSheet.hairlineWidth * 2, overflow: 'hidden' },
  skeletonAvatar: { width: 42, height: 42, borderRadius: 21 },
})
