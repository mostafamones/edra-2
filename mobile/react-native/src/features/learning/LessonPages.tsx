import { useEffect, useState } from 'react'
import { FlatList, KeyboardAvoidingView, Platform as RNPlatform, Pressable, ScrollView, StyleSheet, TextInput, View } from 'react-native'
import { Notice, Text } from '../../design/components.tsx'
import { useThemeColors as useColors } from '../../design/colors.ts'
import { useTheme } from '../../design/theme.ts'
import { type } from '../../design/type.ts'
import { useEditorGuard } from '../../design/useEditorGuard.ts'
import { FeatureIcon } from '../../platform/chrome/FeatureIcon.tsx'
import type { LessonAccessPage, LessonAccessStatus } from '../students/contract.ts'
import { dayTime } from '../students/format.ts'
import { ACCESS_LABEL, accessDetail } from '../students/present.ts'
import { Model, type AcademyContext } from '../sessions/port.ts'
import type { LoadState } from '../sessions/live.ts'
import { useDebounced, useModel } from '../sessions/screens/hooks.ts'
import { failure, type TeachingDeps } from '../teaching/models.ts'
import { ActionButton, Empty, Pending, SearchField, SectionTitle } from '../teaching/ui.tsx'
import { ACADEMY_ZONE, Box, Line, type Platform } from './LessonScreen.tsx'
import type { CatalogModel, CreateLessonModel, LessonModel } from './models.ts'
import { programLabel } from './present.ts'

/** Drafts, saved versions and publications, newest first, with who made them. */
export function LessonHistoryPage({ model, title, platform }: { model: LessonModel; title: string; platform: Platform }) {
  const theme = useTheme()
  const colors = useColors()
  useModel(model)
  useEffect(() => void model.loadHistory(), [model])
  const history = model.history
  const at = (iso: string) => dayTime(iso, ACADEMY_ZONE)
  const KIND = { created: 'Created', saved: 'Draft saved', version: 'Version saved' } as const
  return (
    <View style={[styles.fill, { backgroundColor: theme.canvas }]}>
      <platform.Header title="Version history" />
      <ScrollView contentContainerStyle={[styles.content, { paddingBottom: platform.useBottomInset() + 24 }]}>
        <Text variant="small" color={colors.secondary}>{title}</Text>
        {model.historyState.kind === 'failed' && <Notice icon="cloud-off" title={model.historyState.message} action="Retry" onAction={() => void model.loadHistory()} />}
        {!history ? (model.historyState.kind !== 'failed' && <Pending label="Loading history" />) : (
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
    </View>
  )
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

/** The lesson's Access tab: who can watch it, with each student's access opening the same review as Students. */
export function LessonAccessListPage({ list, title, onOpen, platform }: {
  list: LessonAccessList; title: string; onOpen: (record: { id: string; full_name: string }) => void; platform: Platform
}) {
  const theme = useTheme()
  const colors = useColors()
  useModel(list)
  const [search, setSearch] = useState('')
  const [status, setStatus] = useState<LessonAccessStatus | null>(null)
  // One read on open (the debounced effect also runs first, immediately, for empty search), then one per change.
  useDebounced(`${search}|${status}`, search ? 300 : 0, () => void list.load({ q: search, status }))
  const at = (iso: string) => dayTime(iso, ACADEMY_ZONE)
  const header = (
    <View style={styles.header}>
      <Text variant="small" color={colors.secondary}>{title}</Text>
      <SearchField value={search} onChange={setSearch} label="Search students" />
      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.chips} style={styles.bleed}>
        {STATUS_FILTERS.map((f) => (
          <Pressable key={f.title} accessibilityRole="button" accessibilityState={{ selected: status === f.key }} onPress={() => setStatus(f.key)}
            style={[styles.chip, { backgroundColor: status === f.key ? theme.soft : theme.fill }]}>
            <Text variant="callout" color={status === f.key ? theme.accentText : theme.text}>{f.title}</Text>
          </Pressable>
        ))}
      </ScrollView>
      {list.meta && !list.meta.can_issue && <Notice icon="alert-02" title="Access can't be granted for this lesson right now." />}
      {list.state.kind === 'failed' && list.rows.length > 0 && <Notice icon="wifi-off-01" title={list.state.message} action="Retry" onAction={() => void list.load()} />}
    </View>
  )
  let empty
  if (list.state.kind === 'failed') empty = <Empty text={list.state.message} action="Retry" onAction={() => void list.load()} />
  else if (list.state.kind !== 'loaded') empty = <Pending label="Loading students" />
  else if (search || status) empty = <Empty text="No matching students" action="Clear filters" onAction={() => { setSearch(''); setStatus(null) }} />
  else empty = <Empty text="No eligible students" />
  return (
    <View style={[styles.fill, { backgroundColor: theme.canvas }]}>
      <platform.Header title="Student access" />
      <FlatList
        data={list.state.kind === 'loading' && !list.rows.length ? [] : list.rows}
        keyExtractor={(r) => r.id}
        ListHeaderComponent={header}
        ListEmptyComponent={empty}
        keyboardShouldPersistTaps="handled"
        contentContainerStyle={[styles.list, { paddingBottom: platform.useBottomInset() + 24 }]}
        onEndReached={() => void list.more()}
        ListFooterComponent={list.loadingMore ? <Pending label="Loading more" /> : undefined}
        renderItem={({ item, index }) => {
          const detail = !item.connected ? 'No student account' : item.suspended ? 'Online access suspended' : accessDetail(item.access, at)
          return (
            <View style={[styles.shell, { backgroundColor: colors.tile, borderColor: colors.separator }, index === 0 && styles.first, index === list.rows.length - 1 && styles.last]}>
              {index > 0 && <View style={[styles.hairline, { backgroundColor: colors.separator }]} />}
              <Pressable accessibilityRole="button" accessibilityLabel={[item.name, ACCESS_LABEL[item.access.status], detail].join(', ')}
                onPress={() => onOpen({ id: item.id, full_name: item.name })} style={({ pressed }) => [styles.row, pressed && { backgroundColor: colors.fill }]}>
                <View style={styles.flex}>
                  <Text variant="title" numberOfLines={1}>{item.name}</Text>
                  <Text variant="small" color={colors.secondary} numberOfLines={2}>{detail}</Text>
                </View>
                <Text variant="callout" color={item.access.status === 'active' ? colors.green : item.access.status === 'revoked' ? colors.red : colors.secondary}>{ACCESS_LABEL[item.access.status]}</Text>
                <FeatureIcon name="chevron-right" size={16} color={colors.secondary} />
              </Pressable>
            </View>
          )
        }}
      />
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
      </KeyboardAvoidingView>
    </View>
  )
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  flex: { flex: 1, minWidth: 0, gap: 2 },
  content: { paddingHorizontal: 16, paddingTop: 8, gap: 10 },
  header: { gap: 10, paddingBottom: 12 },
  list: { paddingHorizontal: 16, paddingTop: 8 },
  bleed: { marginHorizontal: -16 },
  chips: { flexDirection: 'row', gap: 8, paddingHorizontal: 16 },
  chip: { minHeight: 36, paddingHorizontal: 16, borderRadius: 18, alignItems: 'center', justifyContent: 'center' },
  shell: { borderLeftWidth: StyleSheet.hairlineWidth * 2, borderRightWidth: StyleSheet.hairlineWidth * 2, overflow: 'hidden' },
  first: { borderTopWidth: StyleSheet.hairlineWidth * 2, borderTopLeftRadius: 20, borderTopRightRadius: 20 },
  last: { borderBottomWidth: StyleSheet.hairlineWidth * 2, borderBottomLeftRadius: 20, borderBottomRightRadius: 20 },
  hairline: { height: StyleSheet.hairlineWidth },
  row: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 16, paddingVertical: 12, minHeight: 56 },
  input: { borderRadius: 14, borderWidth: StyleSheet.hairlineWidth * 2, paddingHorizontal: 14, minHeight: 48 },
})
