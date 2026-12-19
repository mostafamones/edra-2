import { useEffect, useState, type ReactNode } from 'react'
import { Pressable, RefreshControl, ScrollView, StyleSheet, View } from 'react-native'
import { Artwork } from '../../design/artwork/Artwork.tsx'
import { Notice, Text } from '../../design/components.tsx'
import { useThemeColors as useColors } from '../../design/colors.ts'
import { useTheme } from '../../design/theme.ts'
import { FeatureIcon } from '../../platform/chrome/FeatureIcon.tsx'
import type { AcademyContext } from '../sessions/port.ts'
import { useModel } from '../sessions/screens/hooks.ts'
import type { SessionsPlatform } from '../sessions/screens/platform.ts'
import { useRefresh } from '../sessions/screens/SessionsHomeScreen.tsx'
import type { TeachingDeps } from '../teaching/models.ts'
import { Empty, Pending, SearchField } from '../teaching/ui.tsx'
import type { LessonRow } from './contract.ts'
import { ExamsView } from './exams/ExamScreens.tsx'
import { ExamListModel } from './exams/models.ts'
import type { CatalogModel } from './models.ts'
import type { LearningNavigator, LearningSegment } from './navigation.ts'
import { catalogSections, materialCounts, materialSummary, programLabel, rowStatus, STATE_LABEL, type LessonFilter } from './present.ts'

const FILTERS: { key: LessonFilter; title: string }[] = [
  { key: 'all', title: 'All' }, { key: 'published', title: 'Published' }, { key: 'review', title: 'In review' }, { key: 'draft', title: 'Draft' },
  { key: 'archived', title: 'Archived' },
]

/**
 * learning.html Learning: Lessons, Assignments and Exams. Lessons is the staff curriculum of the newest open year
 * (or a chosen one): program picker, search, status chips and sections in authored order, each lesson with its
 * materials and status. Assignments is the existing assignments and marking workflow; Exams lists exams for marking
 * physical work, Written Work and announcing results.
 */
export function LearningScreen({ context, deps, catalog, navigator, assessments, platform }: {
  context: AcademyContext
  deps: TeachingDeps
  catalog: CatalogModel
  navigator: LearningNavigator
  /** The Assessments view (the assignments list and marking). */
  assessments: ReactNode
  platform: Pick<SessionsPlatform, 'PillMenu' | 'useBottomInset'>
}) {
  useModel(navigator)
  // The exam list lives as long as this academy selection's Learning tab, so switching segments keeps its filters.
  const [exams] = useState(() => new ExamListModel(context, deps))
  const bottom = platform.useBottomInset()
  return (
    <View style={styles.fill}>
      <View style={styles.switch}>
        <Segments value={navigator.segment} onChange={(s) => navigator.show(s)} />
      </View>
      {navigator.segment === 'lessons'
        ? <Lessons catalog={catalog} navigator={navigator} platform={platform} />
        : navigator.segment === 'exams'
          ? <ExamsView list={exams} bottom={bottom} onOpen={(exam) => navigator.push({ kind: 'exam', examId: exam.id, title: exam.title })} />
          : <View style={styles.fill}>{assessments}</View>}
    </View>
  )
}

function Segments({ value, onChange }: { value: LearningSegment; onChange: (s: LearningSegment) => void }) {
  const colors = useColors()
  const options: { key: LearningSegment; title: string }[] = [{ key: 'lessons', title: 'Lessons' }, { key: 'assessments', title: 'Assignments' }, { key: 'exams', title: 'Exams' }]
  return (
    <View accessibilityRole="tablist" style={[styles.segments, { backgroundColor: colors.fill }]}>
      {options.map(({ key, title }) => {
        const selected = key === value
        return (
          <Pressable key={key} accessibilityRole="tab" accessibilityState={{ selected }} onPress={() => onChange(key)}
            style={[styles.segment, selected && [styles.selected, { backgroundColor: colors.tile }]]}>
            <Text variant="callout" color={selected ? colors.label : colors.secondary}>{title}</Text>
          </Pressable>
        )
      })}
    </View>
  )
}

function Lessons({ catalog, navigator, platform }: { catalog: CatalogModel; navigator: LearningNavigator; platform: Pick<SessionsPlatform, 'PillMenu' | 'useBottomInset'> }) {
  const theme = useTheme()
  const colors = useColors()
  useModel(catalog)
  const [program, setProgram] = useState<string | null>(null)
  const [filter, setFilter] = useState<LessonFilter>('all')
  const [search, setSearch] = useState('')
  const [folded, setFolded] = useState<ReadonlySet<string>>(new Set())
  useEffect(() => {
    if (catalog.state.kind === 'idle') void catalog.load()
  }, [catalog])
  const refresh = useRefresh(() => catalog.load())
  const bottom = platform.useBottomInset()
  const data = catalog.catalog
  const programs = data?.programs ?? []
  const chosen = programs.find((p) => p.id === program) ?? null
  const sections = data ? catalogSections(data, chosen?.id ?? null, filter, search) : []
  const searching = !!search.trim()
  const year = data?.academic_year
  // As the web's year filter: the default year reads Current; others their span, closed ones marked.
  const defaultYear = data ? (data.years.find((y) => !y.closed) ?? data.years[0])?.id : undefined
  const span = (y: { start_year: number }) => `${y.start_year}–${y.start_year + 1}`
  const yearLabel = (y: { id: string; start_year: number; closed: boolean }) => (y.id === defaultYear ? 'Current' : `${span(y)}${y.closed ? ' · closed' : ''}`)

  let body: ReactNode
  if (!data) {
    body = catalog.state.kind === 'failed'
      ? <Empty text={catalog.state.message} action="Retry" onAction={() => void catalog.load()} />
      : <Pending label="Loading lessons" />
  } else if (!year) body = <Empty text="No academic year yet" />
  else if (!sections.length) {
    body = searching || filter !== 'all' || program
      ? <Empty text="No matching lessons" action="Clear filters" onAction={() => { setSearch(''); setFilter('all'); setProgram(null) }} />
      : <Empty text="No lessons yet" />
  } else {
    body = sections.map((section) => {
      const count = `${section.lessons.length} ${section.lessons.length === 1 ? 'lesson' : 'lessons'}`
      const closed = folded.has(section.key) && !searching
      return (
        <View key={section.key} style={styles.section}>
          <Pressable accessibilityRole="button" accessibilityState={{ expanded: !closed }}
            accessibilityLabel={[section.path, section.program, count].filter(Boolean).join(', ')}
            style={({ pressed }) => pressed && { opacity: 0.7 }}
            onPress={() => setFolded((f) => { const n = new Set(f); if (n.has(section.key)) n.delete(section.key); else n.add(section.key); return n })}
          >
            <Artwork banner artwork={section.section?.artwork} artwork_color={section.section?.artwork_color} fallback={
              <View style={styles.sectionTitle}>
                <View style={styles.sectionHeading}>
                  <Text variant="section" color={theme.heading} numberOfLines={2} ellipsizeMode="tail">{section.title}</Text>
                  {!!section.program && <Text variant="caption" color={colors.secondary} numberOfLines={1} ellipsizeMode="tail">{section.program}</Text>}
                </View>
                <View style={styles.sectionCount}>
                  <Text variant="small" color={colors.secondary}>{count}</Text>
                  <FeatureIcon name={closed ? 'chevron-right' : 'arrow-down-01'} size={15} color={colors.secondary} />
                </View>
              </View>
            }>
              <Text variant="section" color="#ffffff" numberOfLines={2} ellipsizeMode="tail">{section.title}</Text>
              {!!section.program && <Text variant="caption" color="rgba(255,255,255,0.78)" numberOfLines={1} ellipsizeMode="tail">{section.program}</Text>}
              <View style={styles.meta}>
                <Text variant="small" color="#ffffff">{count}</Text>
                <FeatureIcon name={closed ? 'chevron-right' : 'arrow-down-01'} size={15} color="#ffffff" />
              </View>
            </Artwork>
          </Pressable>
          {!closed && (
            <View style={[styles.tile, { backgroundColor: colors.tile, borderColor: colors.separator }]}>
              {section.lessons.map((row, i) => (
                <View key={row.id}>
                  {i > 0 && <View style={[styles.hairline, { backgroundColor: colors.separator }]} />}
                  <LessonRowView row={row} onPress={() => navigator.push({ kind: 'lesson', lessonId: row.id, title: row.title })} />
                </View>
              ))}
            </View>
          )}
        </View>
      )
    })
  }

  return (
    <ScrollView contentContainerStyle={[styles.content, { paddingBottom: bottom + 24 }]} keyboardDismissMode="on-drag"
      refreshControl={<RefreshControl refreshing={refresh.refreshing} onRefresh={refresh.onRefresh} tintColor={colors.secondary} />}>
      <SearchField value={search} onChange={setSearch} label="Search lessons" />
      {/* One row: the program (and year) menus, a hairline, then the status chips; it scrolls sideways on narrow phones. */}
      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.filters} style={styles.bleed}>
        {programs.length > 1 && (
          <platform.PillMenu title={chosen ? programLabel(chosen) : 'All programs'} icon="hugeicons-graduation-cap" accessibilityLabel={`Program, ${chosen ? programLabel(chosen) : 'All programs'}`}
            items={[{ key: 'all', title: 'All programs', checked: !chosen, onPress: () => setProgram(null) },
              ...programs.map((p) => ({ key: p.id, title: programLabel(p), checked: p.id === chosen?.id, onPress: () => setProgram(p.id) }))]} />
        )}
        {data && data.years.length > 1 && year && (
          <platform.PillMenu title={yearLabel(year)} accessibilityLabel={`Academic year, ${yearLabel(year)}`}
            items={data.years.map((y) => ({ key: y.id, title: yearLabel(y), checked: y.id === year.id, onPress: () => { setProgram(null); void catalog.load(y.id) } }))} />
        )}
        {(programs.length > 1 || (!!data && data.years.length > 1 && !!year)) && (
          <View style={[styles.rule, { backgroundColor: theme.dark ? theme.muted : colors.separator, opacity: theme.dark ? 0.55 : 1 }]} importantForAccessibility="no" accessibilityElementsHidden />
        )}
        {FILTERS.map((f) => (
          <Pressable key={f.key} accessibilityRole="button" accessibilityState={{ selected: filter === f.key }} accessibilityLabel={`Status, ${f.title}`} onPress={() => setFilter(f.key)}
            style={[styles.chip, { backgroundColor: filter === f.key ? theme.soft : theme.fill }]}>
            <Text variant="callout" color={filter === f.key ? theme.accentText : theme.text}>{f.title}</Text>
          </Pressable>
        ))}
      </ScrollView>
      {catalog.state.kind === 'failed' && data && (
        <Notice icon="wifi-off-01" title="Couldn't refresh lessons" detail={catalog.state.message} action="Retry" onAction={() => void catalog.load()} />
      )}
      {year?.closed && <Notice icon="archive-02" title={`${span(year)} is closed`} detail="Its lessons are read-only." />}
      {body}
    </ScrollView>
  )
}

export function stateTint(state: ReturnType<typeof rowStatus>, colors: ReturnType<typeof useColors>) {
  return state === 'published' ? colors.green : state === 'review' ? colors.orange : colors.secondary
}

function LessonRowView({ row, onPress }: { row: LessonRow; onPress: () => void }) {
  const colors = useColors()
  const status = rowStatus(row)
  const summary = materialSummary(row.material)
  const counts = materialCounts(row.material)
  const extra = row.state === 'published' && row.changed ? 'Draft changes not published' : row.schedule?.state === 'pending' ? 'Publication scheduled' : null
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={[row.title, summary, STATE_LABEL[status], extra].filter(Boolean).join(', ')} onPress={onPress}
      style={({ pressed }) => [styles.row, pressed && { backgroundColor: colors.fill }]}>
      <Artwork artwork={row.artwork} artwork_color={row.artwork_color} fallback={
        <View style={[styles.poster, { backgroundColor: colors.fill }]}>
          <FeatureIcon name="book-open-01" size={22} color={colors.secondary} />
        </View>
      } />
      <View style={styles.text}>
        <Text variant="title" numberOfLines={2}>{row.title}</Text>
        {/* Status leads the metadata line (dot + colored text, non-shrinking) and counts wrap together as a unit. */}
        <View style={styles.metaRow}>
          <View style={styles.statusUnit}>
            <View style={[styles.dot, { backgroundColor: stateTint(status, colors) }]} />
            <Text variant="small" color={stateTint(status, colors)} style={styles.noShrink}>{STATE_LABEL[status]}</Text>
          </View>
          {counts.length > 0 && (
            <View style={styles.materials}>
              {counts.map((m) => (
                <View key={m.icon} style={styles.materialPair}>
                  <FeatureIcon name={m.icon} size={15} color={colors.secondary} />
                  <Text variant="small" color={colors.secondary} style={styles.noShrink}>{m.count}</Text>
                </View>
              ))}
            </View>
          )}
        </View>
        {extra && <Text variant="caption" color={colors.secondary} numberOfLines={1}>{extra}</Text>}
      </View>
      <FeatureIcon name="chevron-right" size={16} color={colors.secondary} />
    </Pressable>
  )
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  switch: { paddingHorizontal: 16, paddingTop: 4, paddingBottom: 8 },
  segments: { flexDirection: 'row', borderRadius: 22, padding: 3 },
  segment: { flex: 1, minHeight: 36, borderRadius: 19, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 4 },
  selected: { shadowColor: '#000', shadowOpacity: 0.08, shadowRadius: 4, shadowOffset: { width: 0, height: 1 } },
  content: { paddingHorizontal: 16, paddingTop: 4, gap: 12 },
  bleed: { marginHorizontal: -16 },
  filters: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: 16 },
  rule: { width: StyleSheet.hairlineWidth * 2, height: 18, marginHorizontal: 2, borderRadius: 1 },
  chip: { minHeight: 36, paddingHorizontal: 16, borderRadius: 18, alignItems: 'center', justifyContent: 'center' },
  section: { gap: 8 },
  sectionTitle: { flexDirection: 'row', alignItems: 'center', gap: 8, marginTop: 10, marginHorizontal: 4 },
  sectionHeading: { flex: 1, minWidth: 0, gap: 2 },
  sectionCount: { flexDirection: 'row', alignItems: 'center', gap: 5, flexShrink: 0 },
  tile: { borderRadius: 20, overflow: 'hidden', borderWidth: StyleSheet.hairlineWidth * 2 },
  hairline: { height: StyleSheet.hairlineWidth },
  row: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 14, paddingVertical: 12, minHeight: 72 },
  poster: { width: 48, height: 48, borderRadius: 14, alignItems: 'center', justifyContent: 'center' },
  text: { flex: 1, minWidth: 0, gap: 2 },
  meta: { flexDirection: 'row', alignItems: 'center', gap: 5 },
  metaRow: { flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', columnGap: 12, rowGap: 4 },
  statusUnit: { flexDirection: 'row', alignItems: 'center', gap: 5, flexShrink: 0 },
  materials: { flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', columnGap: 10, rowGap: 4, flexShrink: 0, maxWidth: '100%' },
  materialPair: { flexDirection: 'row', alignItems: 'center', gap: 3, flexShrink: 0 },
  noShrink: { flexShrink: 0 },
  dot: { width: 6, height: 6, borderRadius: 3 },
})
