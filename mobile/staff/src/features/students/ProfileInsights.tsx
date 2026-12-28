import { Pressable, ScrollView, StyleSheet, View } from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import Svg, { Circle } from 'react-native-svg'
import { Card, InlineBone, Notice, SecondaryButton, Text } from '../../design/components.tsx'
import { SheetIdentity } from '../../design/SheetIdentity.tsx'
import { useTheme } from '../../design/theme.ts'
import { FeatureIcon } from '../../platform/chrome/FeatureIcon.tsx'
import { ScrollEdge } from '../../platform/chrome/StatusBarBlur'
import { SHEET_TOP_EDGE } from '../../platform/chrome/scrollEdgeLayout.ts'
import type { HeaderProps, SessionsPlatform } from '../sessions/screens/platform.ts'
import type { ParentReport, ReportAttendanceRow, ReportResult, ReportStatus, StudentRecord } from './contract.ts'
import { dayTime, shortDay } from './format.ts'
import type { StudentProfileModel } from './models.ts'
import { domesticPhone, formatScore, scoreColor, STATUS_LABEL, yearStats, type StudentAssessmentLink } from './present.ts'
import { Field, Group, useTone, type Tone } from './ui.tsx'
import { useHalfSheetTop } from '../../platform/chrome/halfSheetEdge.ts'

const ABSENT = '—'
const STRIP = 16
const BARS = 10
const RECENT_RESULTS = 3

export const STATUS_TONE: Record<ReportStatus, Tone> = { present: 'good', late: 'warn', absent: 'bad', excused: 'muted' }

/** A status color: present in the accent, late orange, absent red, excused muted. */
function useStatusColor() {
  const theme = useTheme()
  const tone = useTone()
  return (status: ReportStatus) => (status === 'present' ? theme.accent : status === 'excused' ? theme.border : tone(STATUS_TONE[status]))
}

/**
 * The year's attendance at a glance: the rate as a ring split by present, late and absent, the counts beside it and
 * the latest sessions as a strip (oldest to newest). Opens the full history when `onOpen` is given.
 */
export function AttendanceCard({ report, history, onOpen }: { report: ParentReport; history: readonly ReportAttendanceRow[]; onOpen?: () => void }) {
  const theme = useTheme()
  const tone = useTone()
  const color = useStatusColor()
  const stats = yearStats(report).attendance
  const a = report.attendance
  const recent = history.slice(0, STRIP).reverse()
  const counts = a ? ([['present', a.present], ['late', a.late], ['absent', a.absent], ['excused', a.excused]] as const).filter(([, n]) => n > 0) : []
  const label = ['Attendance', stats ? `${stats.rate}%, ${stats.attended} of ${stats.counted} sessions` : 'Not counted', ...counts.map(([s, n]) => `${n} ${STATUS_LABEL[s].toLowerCase()}`)].join(', ')
  return (
    <Pressable disabled={!onOpen} onPress={onOpen} accessibilityRole={onOpen ? 'button' : undefined} accessibilityLabel={label}
      style={({ pressed }) => [pressed && { opacity: 0.7 }]}>
      <Card style={styles.card}>
        <View style={styles.head}>
          <Ring present={a?.present ?? 0} late={a?.late ?? 0} absent={a?.absent ?? 0} label={stats ? `${stats.rate}%` : ABSENT} />
          <View style={styles.flex}>
            <Text variant="label" color={theme.muted}>Attendance</Text>
            <Text variant="cardTitle" numberOfLines={1}>{stats ? `${stats.attended} of ${stats.counted} sessions` : 'Not counted yet'}</Text>
            {counts.length > 0 && (
              <View style={styles.legend}>
                {counts.map(([status, n]) => (
                  <View key={status} style={styles.legendItem}>
                    <View style={[styles.dot, { backgroundColor: status === 'excused' ? theme.muted : color(status) }]} />
                    <Text variant="caption" color={theme.muted}>{`${n} ${STATUS_LABEL[status].toLowerCase()}`}</Text>
                  </View>
                ))}
              </View>
            )}
          </View>
          {onOpen && <FeatureIcon name="chevron-right" size={16} color={theme.muted} />}
        </View>
        {recent.length > 0 && (
          <View style={[styles.foot, { borderTopColor: theme.border }]} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
            <View style={styles.strip}>
              {recent.map((row) => (
                <View key={row.session_id} style={[styles.tick, { backgroundColor: color(row.status) }, !row.mandatory && styles.optional]} />
              ))}
              {Array.from({ length: STRIP - recent.length }, (_, i) => <View key={`e${i}`} style={[styles.tick, { backgroundColor: theme.fill }]} />)}
            </View>
            <View style={styles.stripLabels}>
              <Text variant="caption" color={theme.muted}>{`Last ${recent.length} ${recent.length === 1 ? 'session' : 'sessions'}`}</Text>
              <Text variant="caption" color={tone(STATUS_TONE[recent[recent.length - 1].status])}>{`Latest: ${STATUS_LABEL[recent[recent.length - 1].status]}`}</Text>
            </View>
          </View>
        )}
      </Card>
    </Pressable>
  )
}

/** The rate in a ring: present, late and absent arcs over the track. */
function Ring({ present, late, absent, label }: { present: number; late: number; absent: number; label: string }) {
  const theme = useTheme()
  const tone = useTone()
  const size = 72
  const stroke = 7
  const r = (size - stroke) / 2
  const c = 2 * Math.PI * r
  const total = present + late + absent
  let offset = 0
  const arcs = total ? ([[present, theme.accent], [late, tone('warn')], [absent, theme.danger]] as const).filter(([n]) => n > 0).map(([n, color], i) => {
    const length = (n / total) * c
    const arc = { key: i, length, offset, color }
    offset += length
    return arc
  }) : []
  return (
    <View style={{ width: size, height: size, alignItems: 'center', justifyContent: 'center' }}>
      <Svg width={size} height={size} style={StyleSheet.absoluteFill}>
        <Circle cx={size / 2} cy={size / 2} r={r} stroke={theme.fill} strokeWidth={stroke} fill="none" />
        {arcs.map((arc) => (
          <Circle key={arc.key} cx={size / 2} cy={size / 2} r={r} stroke={arc.color} strokeWidth={stroke} fill="none"
            strokeDasharray={`${arc.length} ${c}`} strokeDashoffset={-arc.offset} transform={`rotate(-90 ${size / 2} ${size / 2})`} />
        ))}
      </Svg>
      <Text variant="cardTitle" allowFontScaling={false} color={label === ABSENT ? theme.muted : theme.text} style={styles.ringLabel}>{label}</Text>
    </View>
  )
}

/**
 * Announced results: the average, the recent scores as bars against the pass line and the latest few as rows.
 * Rows open the assessment through `onOpen`; `onAll` opens the full staff history.
 */
export function ResultsCard({ report, timeZone, onOpen, onAll }: {
  report: ParentReport; timeZone: string | null; onOpen?: (assessment: StudentAssessmentLink) => void; onAll?: () => void
}) {
  const theme = useTheme()
  const tone = useTone()
  const stats = yearStats(report).results
  const newest = [...report.results].sort((x, y) => y.announced_at.localeCompare(x.announced_at))
  const bars = newest.slice(0, BARS).reverse()
  const rows = onAll ? newest.slice(0, RECENT_RESULTS) : newest
  const toneOf = (r: ReportResult) => scoreColor(r.percent, theme.dark)
  return (
    <Card style={styles.card}>
      <View style={styles.head} accessible accessibilityLabel={stats ? `Results, average ${stats.average}% of ${stats.count}` : 'Results, none yet'}>
        <View style={styles.flex}>
          <Text variant="label" color={theme.muted}>Results</Text>
          <View style={styles.average}>
            <Text variant="number" color={stats ? theme.text : theme.muted} style={styles.figure}>{stats ? `${stats.average}%` : ABSENT}</Text>
            <Text variant="caption" color={theme.muted}>{stats ? `average of ${stats.count}` : 'None announced yet'}</Text>
          </View>
        </View>
        {bars.length > 1 && (
          <View style={styles.chart} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
            <View style={[styles.pass, { borderColor: theme.border }]} />
            {bars.map((r, i) => (
              <View key={`${r.type}:${r.id}`} style={[styles.bar, {
                height: Math.max(4, (Math.min(100, Math.max(0, r.percent)) / 100) * CHART_HEIGHT),
                backgroundColor: toneOf(r), opacity: i === bars.length - 1 ? 1 : 0.45,
              }]} />
            ))}
          </View>
        )}
      </View>
      {rows.map((r) => (
        <Pressable key={`${r.type}:${r.id}`} accessibilityRole={onOpen ? 'button' : undefined}
          onPress={onOpen ? () => onOpen({ kind: r.type, id: r.id, title: r.title }) : undefined}
          accessibilityLabel={[r.title, r.type === 'exam' ? 'Exam' : 'Assignment', shortDay(r.announced_at, timeZone), `${formatScore(r.score)} of ${formatScore(r.max_score)}`, r.corrected ? 'Corrected' : null].filter(Boolean).join(', ')}
          style={({ pressed }) => [styles.row, { borderTopColor: theme.border }, pressed && onOpen && { backgroundColor: theme.fill }]}>
          <View style={[styles.well, { backgroundColor: theme.fill }]}><FeatureIcon name={r.type === 'exam' ? 'clock-01' : 'file-edit'} size={18} color={theme.text} /></View>
          <View style={styles.flex}>
            <Text variant="title" numberOfLines={1}>{r.title}</Text>
            <Text variant="caption" color={theme.muted}>{[shortDay(r.announced_at, timeZone), r.type === 'exam' ? 'Exam' : 'Assignment', r.corrected ? 'Corrected' : null].filter(Boolean).join(' · ')}</Text>
          </View>
          <View style={styles.score}>
            <Text variant="title" color={toneOf(r)}>{formatScore(r.score)}</Text>
            <Text variant="caption" color={theme.muted}>{`/ ${formatScore(r.max_score)}`}</Text>
          </View>
        </Pressable>
      ))}
      {onAll && (
        <Pressable accessibilityRole="button" accessibilityLabel="All assessments" onPress={onAll}
          style={({ pressed }) => [styles.row, styles.all, { borderTopColor: theme.border }, pressed && { backgroundColor: theme.fill }]}>
          <Text variant="callout" color={theme.accentText} style={styles.flex}>All assessments</Text>
          <FeatureIcon name="chevron-right" size={16} color={theme.muted} />
        </Pressable>
      )}
    </Card>
  )
}

/** Lessons completed this year with a progress bar; opens Learning access. */
export function LessonsCard({ report, onOpen }: { report: ParentReport; onOpen?: () => void }) {
  const theme = useTheme()
  const { completed, total } = report.learning
  return (
    <Pressable disabled={!onOpen} onPress={onOpen} accessibilityRole={onOpen ? 'button' : undefined} accessibilityLabel={`Lessons, ${completed} of ${total} completed`}
      style={({ pressed }) => [pressed && { opacity: 0.7 }]}>
      <Card style={[styles.card, styles.lessons]}>
        <View style={[styles.well, { backgroundColor: theme.fill }]}><FeatureIcon name="book-open-01" size={18} color={theme.text} /></View>
        <View style={[styles.flex, { gap: 6 }]}>
          <View style={styles.lessonLine}>
            <Text variant="title" style={styles.flex}>Lessons</Text>
            <Text variant="callout" color={theme.muted}>{`${completed} of ${total} completed`}</Text>
          </View>
          <View style={[styles.progress, { backgroundColor: theme.fill }]}>
            {total > 0 && <View style={{ width: `${Math.min(100, (completed / total) * 100)}%`, backgroundColor: theme.accent, borderRadius: 3 }} />}
          </View>
        </View>
        {onOpen && <FeatureIcon name="chevron-right" size={16} color={theme.muted} />}
      </Card>
    </Pressable>
  )
}

type BarItemProps = HeaderProps['leading']
type Platform = Pick<SessionsPlatform, 'Header' | 'useBottomInset'>

/**
 * Contact details in a small sheet: each number with Call and WhatsApp beside it. Edit opens the record form when
 * the record can be edited.
 */
export function DetailsPage({ record, leading, onEdit, onReach, platform }: {
  record: StudentRecord; leading: BarItemProps; onEdit?: () => void; onReach: (kind: 'call' | 'whatsapp', phone: string) => void; platform: Platform
}) {
  // In the half sheet the content scrolls under its bar and clear of the home indicator.
  const { bottom: sheetBottom } = useSafeAreaInsets()
  const sheetTop = useHalfSheetTop()
  const theme = useTheme()
  return (
    <View style={{ flex: 1, backgroundColor: theme.canvas }}>
      <platform.Header title="Details" leading={leading} trailing={onEdit ? { title: 'Edit', onPress: onEdit } : undefined} />
      <View style={{ flex: 1 }}>
      <ScrollView contentContainerStyle={[styles.sheet, { paddingTop: 16 + sheetTop, paddingBottom: sheetBottom }]} scrollIndicatorInsets={{ top: sheetTop }}>
        <SheetIdentity title="Details" name={record.full_name} />
        <Group>
          {record.student_codes.enabled && <Field label="Code" value={record.student_codes.code ?? 'None'} />}
          <ContactRow label="Student mobile" phone={record.student_phone} onReach={onReach} />
          <ContactRow label="Parent mobile" phone={record.parent_phone} onReach={onReach} />
        </Group>
      </ScrollView>
      <ScrollEdge edge="top" height={SHEET_TOP_EDGE} />
      </View>
    </View>
  )
}

function ContactRow({ label, phone, onReach }: { label: string; phone: string; onReach: (kind: 'call' | 'whatsapp', phone: string) => void }) {
  const theme = useTheme()
  const who = label.split(' ')[0].toLowerCase()
  return (
    <View style={styles.contact}>
      <View style={styles.flex} accessible accessibilityLabel={`${label}, ${phone ? domesticPhone(phone) : 'None'}`}>
        <Text variant="caption" color={theme.muted}>{label}</Text>
        <Text variant="title" selectable>{phone ? domesticPhone(phone) : 'None'}</Text>
      </View>
      {!!phone && (['call', 'whatsapp'] as const).map((kind) => (
        <Pressable key={kind} accessibilityRole="button" accessibilityLabel={kind === 'call' ? `Call ${who}` : `WhatsApp ${who}`} onPress={() => onReach(kind, phone)} hitSlop={4}
          style={({ pressed }) => [styles.reach, { backgroundColor: theme.fill }, pressed && { opacity: 0.6 }]}>
          <FeatureIcon name={kind === 'call' ? 'call-02' : 'whatsapp'} size={20} color={theme.accentText} />
        </Pressable>
      ))}
    </View>
  )
}

/** The full attendance history by month, newest first, with older sessions on request. */
export function AttendancePage({ report, model, studentName, timeZone, leading, trailing, platform }: {
  report: ParentReport | null; model: StudentProfileModel; studentName?: string; timeZone: string | null; leading: BarItemProps; trailing: BarItemProps; platform: Platform
}) {
  const theme = useTheme()
  const tone = useTone()
  const bottom = platform.useBottomInset()
  const a = report?.attendance
  const history = [...(a?.history ?? []), ...model.olderAttendance]
  const months: { key: string; rows: ReportAttendanceRow[] }[] = []
  for (const row of history) {
    const key = new Date(row.started_at).toLocaleDateString('en-GB', { month: 'long', year: 'numeric', ...(timeZone ? { timeZone } : {}) })
    const last = months[months.length - 1]
    if (last?.key === key) last.rows.push(row)
    else months.push({ key, rows: [row] })
  }
  const tiles = a ? ([['present', a.present], ['late', a.late], ['absent', a.absent], ['excused', a.excused]] as const) : []
  return (
    <View style={{ flex: 1, backgroundColor: theme.canvas }}>
      <platform.Header title="Attendance" leading={leading} trailing={trailing} />
      <View style={{ flex: 1 }}>
      <ScrollView contentContainerStyle={[styles.sheet, { paddingBottom: bottom + 24 }]}>
        <SheetIdentity title="Attendance" name={studentName ?? report?.student.name} />
        {tiles.length > 0 && (
          <View style={styles.tiles}>
            {tiles.map(([status, n]) => (
              <View key={status} style={[styles.tile, { backgroundColor: theme.card, borderColor: theme.border }]} accessible accessibilityLabel={`${n} ${STATUS_LABEL[status]}`}>
                <Text variant="number" style={styles.tileFigure} color={n ? tone(STATUS_TONE[status]) : theme.muted}>{String(n)}</Text>
                <Text variant="label" color={theme.muted} numberOfLines={1}>{STATUS_LABEL[status]}</Text>
              </View>
            ))}
          </View>
        )}
        {!history.length && <Text variant="callout" color={theme.muted} style={styles.empty}>No sessions yet</Text>}
        {months.map((month) => (
          <View key={month.key} style={styles.month}>
            <Text variant="label" color={theme.muted} style={styles.monthLabel}>{month.key}</Text>
            <Group>
              {month.rows.map((row) => <HistoryRow key={row.session_id} row={row} timeZone={timeZone} />)}
            </Group>
          </View>
        ))}
        {model.attendanceLoading ? <InlineBone width={28} height={14} radius={7} label="Loading older sessions" style={{ alignSelf: 'center', marginVertical: 12 }} />
          : model.attendanceError ? <Notice icon="cloud-off" title="Couldn't load older sessions" detail={model.attendanceError} action="Retry" onAction={() => void model.loadOlderAttendance()} />
            : !model.attendanceDone && history.length > 0 && <SecondaryButton title="Show older sessions" onPress={() => void model.loadOlderAttendance()} />}
      </ScrollView>
      <ScrollEdge edge="top" height={SHEET_TOP_EDGE} />
      </View>
    </View>
  )
}

function HistoryRow({ row, timeZone }: { row: ReportAttendanceRow; timeZone: string | null }) {
  const theme = useTheme()
  const tone = useTone()
  const date = new Date(row.started_at)
  const zone = timeZone ? { timeZone } : {}
  const day = date.toLocaleDateString('en-GB', { day: 'numeric', ...zone })
  const weekday = date.toLocaleDateString('en-GB', { weekday: 'short', ...zone })
  const color = tone(STATUS_TONE[row.status])
  const time = dayTime(row.started_at, timeZone).split(' · ')[1]
  const detail = [time, row.recovered ? 'Replacement' : null, row.mandatory ? null : 'Optional'].filter(Boolean).join(' · ')
  return (
    <View style={styles.history} accessible accessibilityLabel={[row.title, dayTime(row.started_at, timeZone), STATUS_LABEL[row.status], row.recovered ? 'Replacement' : null, row.mandatory ? null : 'Optional'].filter(Boolean).join(', ')}>
      <View style={styles.date}>
        <Text variant="cardTitle">{day}</Text>
        <Text variant="label" color={theme.muted}>{weekday}</Text>
      </View>
      <View style={styles.flex}>
        <Text variant="title" numberOfLines={2}>{row.title}</Text>
        <Text variant="caption" color={theme.muted}>{detail}</Text>
      </View>
      <View style={styles.pill}>
        <View style={[StyleSheet.absoluteFill, { backgroundColor: color, opacity: 0.14, borderRadius: 10 }]} />
        <Text variant="label" color={color}>{STATUS_LABEL[row.status]}</Text>
      </View>
    </View>
  )
}

const CHART_HEIGHT = 44

const styles = StyleSheet.create({
  card: { overflow: 'hidden' },
  head: { flexDirection: 'row', alignItems: 'center', gap: 14, padding: 14 },
  flex: { flex: 1, minWidth: 0, gap: 2 },
  legend: { flexDirection: 'row', flexWrap: 'wrap', columnGap: 12, rowGap: 2, marginTop: 4 },
  legendItem: { flexDirection: 'row', alignItems: 'center', gap: 5 },
  dot: { width: 7, height: 7, borderRadius: 3.5 },
  ringLabel: { fontSize: 17, lineHeight: 22, fontVariant: ['tabular-nums'] },
  foot: { borderTopWidth: StyleSheet.hairlineWidth * 2, paddingHorizontal: 14, paddingTop: 12, paddingBottom: 12, gap: 8 },
  strip: { flexDirection: 'row', gap: 4, height: 22, alignItems: 'flex-end' },
  tick: { flex: 1, height: 22, borderRadius: 4 },
  optional: { height: 14 },
  stripLabels: { flexDirection: 'row', justifyContent: 'space-between' },
  average: { flexDirection: 'row', alignItems: 'baseline', gap: 6, flexWrap: 'wrap' },
  figure: { fontSize: 26, lineHeight: 32 },
  chart: { width: 120, height: CHART_HEIGHT, flexDirection: 'row', alignItems: 'flex-end', justifyContent: 'flex-end', gap: 4 },
  pass: { position: 'absolute', left: 0, right: 0, bottom: CHART_HEIGHT / 2, borderTopWidth: 1, borderStyle: 'dashed' },
  bar: { width: 8, borderRadius: 3 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 14, paddingVertical: 10, minHeight: 56, borderTopWidth: StyleSheet.hairlineWidth * 2 },
  all: { minHeight: 46 },
  well: { width: 34, height: 34, borderRadius: 11, alignItems: 'center', justifyContent: 'center' },
  score: { flexDirection: 'row', alignItems: 'baseline', gap: 3 },
  lessons: { flexDirection: 'row', alignItems: 'center', gap: 12, padding: 14 },
  lessonLine: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  progress: { height: 6, borderRadius: 3, overflow: 'hidden', flexDirection: 'row' },
  sheet: { padding: 16, gap: 14 },
  tiles: { flexDirection: 'row', gap: 8 },
  tile: { flex: 1, minWidth: 0, borderRadius: 16, borderWidth: StyleSheet.hairlineWidth * 2, paddingVertical: 10, alignItems: 'center' },
  tileFigure: { fontSize: 22, lineHeight: 28 },
  empty: { textAlign: 'center', paddingVertical: 24 },
  month: { gap: 6 },
  monthLabel: { paddingHorizontal: 4 },
  history: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 14, paddingVertical: 11, minHeight: 58 },
  date: { width: 38, alignItems: 'center' },
  contact: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingHorizontal: 16, paddingVertical: 10, minHeight: 60 },
  reach: { width: 40, height: 40, borderRadius: 20, alignItems: 'center', justifyContent: 'center' },
  pill: { paddingHorizontal: 9, paddingVertical: 3, borderRadius: 10 },
})
