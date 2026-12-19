import { useEffect, useState } from 'react'
import { ActivityIndicator, FlatList, Pressable, StyleSheet, View } from 'react-native'
import { Notice, SecondaryButton, Text } from '../../design/components.tsx'
import { DIVIDER } from '../../design/divider.ts'
import { useTheme } from '../../design/theme.ts'
import { FeatureIcon } from '../../platform/chrome/FeatureIcon.tsx'
import type { AcademyContext } from '../sessions/port.ts'
import { useModel } from '../sessions/screens/hooks.ts'
import type { HeaderProps, SessionsPlatform } from '../sessions/screens/platform.ts'
import type { TeachingDeps } from '../teaching/models.ts'
import { Empty, Pending } from '../teaching/ui.tsx'
import type { StudentRecord } from './contract.ts'
import { StudentAssessments } from './models.ts'
import { assessmentHistoryRow, type StudentAssessmentLink } from './present.ts'
import { useTone } from './ui.tsx'

/**
 * The record's assessment history (the web student sheet's Assessments list): work status, private marking and the
 * announced result side by side, with pending corrections called out. Read-only here; a row opens the exam (with this
 * student's marking) or the assignment workspace through `onOpen`, where marking happens.
 */
export function AssessmentsPage({ context, deps, record, leading, trailing, platform, onOpen }: {
  context: AcademyContext; deps: TeachingDeps; record: StudentRecord; leading: HeaderProps['leading']; trailing: HeaderProps['trailing']
  platform: Pick<SessionsPlatform, 'Header' | 'useBottomInset'>
  onOpen?: (assessment: StudentAssessmentLink) => void
}) {
  const theme = useTheme()
  const tone = useTone()
  const bottom = platform.useBottomInset()
  const [model] = useState(() => new StudentAssessments(context, record.id, deps))
  useModel(model)
  useEffect(() => void model.load(), [model])
  const items = model.items
  let empty
  if (model.state.kind === 'failed') empty = <Empty text={model.state.message} action="Retry" onAction={() => void model.load()} />
  else if (model.state.kind !== 'loaded') empty = <Pending label="Loading assessments" />
  else empty = <Empty text="No assessments yet" />
  return (
    <View style={{ flex: 1, backgroundColor: theme.canvas }}>
      <platform.Header title="Assessments" leading={leading} trailing={trailing} />
      <FlatList
        data={model.state.kind === 'loaded' ? items : []}
        keyExtractor={(item) => `${item.kind}:${item.id}`}
        contentContainerStyle={[styles.list, { paddingBottom: bottom + 24 }]}
        ListHeaderComponent={items.length ? <Text variant="callout" color={theme.muted} style={styles.head}>{record.full_name}</Text> : undefined}
        ListEmptyComponent={empty}
        ListFooterComponent={model.state.kind === 'loaded' && !model.done ? (
          <View style={styles.footer}>
            {model.more.kind === 'loading' ? <ActivityIndicator />
              : model.more.kind === 'failed' ? <Notice icon="cloud-off" title="Couldn't load more assessments" detail={model.more.message} action="Retry" onAction={() => void model.loadMore()} />
                : <SecondaryButton title="Show more" onPress={() => void model.loadMore()} />}
          </View>
        ) : undefined}
        renderItem={({ item, index }) => {
          const row = assessmentHistoryRow(item)
          const kind = item.kind === 'exam' ? 'Exam' : 'Assignment'
          return (
            <View style={[styles.shell, { backgroundColor: theme.card, borderColor: theme.border }, index === 0 && styles.first, index === items.length - 1 && styles.last]}>
              {index > 0 && <View style={[DIVIDER, { backgroundColor: theme.border }]} />}
              <Pressable style={({ pressed }) => [styles.row, pressed && onOpen && { backgroundColor: theme.fill }]}
                accessibilityRole={onOpen ? 'button' : undefined} onPress={onOpen ? () => onOpen({ kind: item.kind, id: item.id, title: item.title }) : undefined}
                accessibilityLabel={[item.title, kind, row.work, `Private marking ${row.marking}`, `Announced ${row.announced}`, row.correction ? 'Pending correction' : null].filter(Boolean).join(', ')}>
                <View style={[styles.well, { backgroundColor: theme.soft }]}>
                  <FeatureIcon name={item.kind === 'exam' ? 'graduation-cap' : 'file-edit'} size={20} color={theme.accentText} />
                </View>
                <View style={styles.flex}>
                  <Text variant="title" numberOfLines={2}>{item.title}</Text>
                  <Text variant="small" color={theme.muted}>{`${kind} · ${row.work}`}</Text>
                  <View style={styles.figures}>
                    <View style={styles.figure}>
                      <Text variant="caption" color={theme.muted}>Private marking</Text>
                      <Text variant="callout" color={row.markingAbsent ? theme.muted : theme.text}>{row.marking}</Text>
                    </View>
                    <View style={styles.figure}>
                      <Text variant="caption" color={theme.muted}>Announced</Text>
                      <Text variant="callout" color={row.announcedAbsent ? theme.muted : theme.text}>{row.announced}</Text>
                    </View>
                  </View>
                  {row.correction && <Text variant="small" color={tone('warn')}>Private changes differ from the announced result</Text>}
                </View>
                {onOpen && <View style={styles.chevron}><FeatureIcon name="chevron-right" size={16} color={theme.muted} /></View>}
              </Pressable>
            </View>
          )
        }}
      />
    </View>
  )
}

const styles = StyleSheet.create({
  list: { padding: 16 },
  head: { marginBottom: 12 },
  footer: { paddingTop: 14 },
  shell: { overflow: 'hidden', borderLeftWidth: StyleSheet.hairlineWidth * 2, borderRightWidth: StyleSheet.hairlineWidth * 2 },
  first: { borderTopLeftRadius: 20, borderTopRightRadius: 20, borderTopWidth: StyleSheet.hairlineWidth * 2 },
  last: { borderBottomLeftRadius: 20, borderBottomRightRadius: 20, borderBottomWidth: StyleSheet.hairlineWidth * 2 },
  row: { flexDirection: 'row', alignItems: 'flex-start', gap: 12, paddingHorizontal: 16, paddingVertical: 12 },
  well: { width: 40, height: 40, borderRadius: 12, alignItems: 'center', justifyContent: 'center' },
  flex: { flex: 1, minWidth: 0, gap: 2 },
  figures: { flexDirection: 'row', flexWrap: 'wrap', columnGap: 20, rowGap: 6, marginTop: 6 },
  figure: { gap: 1 },
  chevron: { alignSelf: 'center' },
})
