import { Pressable, ScrollView, StyleSheet, View } from 'react-native'
import { Notice, Text } from '../../design/components.tsx'
import { DIVIDER } from '../../design/divider.ts'
import { SheetIdentity } from '../../design/SheetIdentity.tsx'
import { useTheme } from '../../design/theme.ts'
import { ScrollEdge } from '../../platform/chrome/StatusBarBlur'
import { SHEET_TOP_EDGE } from '../../platform/chrome/scrollEdgeLayout.ts'
import { RECHECK_FAILED_MESSAGE, STALE_MESSAGE, type CorrectionModel, type CorrectionQuestion } from '../learning/corrections.ts'
import { useModel } from '../sessions/screens/hooks.ts'
import { systemConfirm, type AssessmentPlatform, type BarItem } from './platform.ts'
import { displayScore } from './score.ts'

function byPart(questions: readonly CorrectionQuestion[]) {
  const parts: { id: string; title: string; questions: CorrectionQuestion[] }[] = []
  for (const q of questions) {
    const last = parts[parts.length - 1]
    if (last?.id === q.partId) last.questions.push(q)
    else parts.push({ id: q.partId, title: q.partTitle, questions: [q] })
  }
  return parts
}

/**
 * Answer key (assignments, a sheet over the workspace): parts with each question's original number and current key,
 * excluded questions faded. A question shows its existing choices to move the key, and Exclude. Both confirm their
 * impact first. Structure, wording and choices never change here. While a correction sends nothing closes the sheet;
 * an unconfirmed one closes only through an explicit choice (Retry, Close without confirming, Keep open).
 */
export function CorrectionsSheet({ model, platform, assessmentTitle, onClose }: {
  model: CorrectionModel; platform: AssessmentPlatform; assessmentTitle?: string; onClose: () => void
}) {
  const theme = useTheme()
  useModel(model)
  const confirm = platform.confirm ?? systemConfirm
  const q = model.question
  const status = model.status
  const message = status.kind === 'uncertain' || (status.kind === 'failed' && !(model.stale && status.message === STALE_MESSAGE)) ? status.message : null
  // Every choice re-checks the model: the dialog can outlive the state it was opened for.
  const leave = (then: () => void) => {
    if (model.busy) return
    if (!model.uncertain) return then()
    confirm({
      title: 'Change not confirmed',
      message: 'It may already have applied.',
      actions: [
        { title: 'Retry', onPress: () => void model.retry() },
        { title: 'Close without confirming', role: 'destructive', onPress: () => { if (model.abandon() || !model.locked) onClose() } },
        { title: 'Keep open', role: 'cancel' },
      ],
    })
  }

  const statusRows = (
    <>
      {model.stale && q && (
        <Notice icon="alert-02" tone="warning" title={STALE_MESSAGE} action="Review latest" onAction={() => model.review()} />
      )}
      {model.recheck === 'failed' && (
        <Notice icon="wifi-off-01" tone="warning" title={RECHECK_FAILED_MESSAGE} action="Retry" onAction={() => void model.refresh()} />
      )}
      {message !== null && (
        <Notice icon="alert-02" tone="warning" title={message} action={status.kind === 'uncertain' ? 'Retry' : undefined} onAction={status.kind === 'uncertain' ? () => void model.retry() : undefined} />
      )}
    </>
  )

  if (!q) {
    return (
      <platform.NavigationBar title="Answer key" leading={{ kind: 'icon', icon: 'cancel-01', label: 'Close', disabled: model.busy, onPress: () => leave(onClose) }}
        trailing={model.busy || model.recheck === 'loading' ? { kind: 'progress' } : null}>
        <View style={[styles.fill, { backgroundColor: theme.canvas }]}>
          <ScrollView style={{ backgroundColor: theme.canvas }} contentContainerStyle={styles.content}>
            <SheetIdentity title="Answer key" name={assessmentTitle} />
            {model.notice !== null && <Notice icon="checkmark-circle-02" tone="success" title={model.notice} />}
            {statusRows}
            {byPart(model.basis.questions).map((part) => (
              <View key={part.id} style={styles.section}>
                <Text variant="section" color={theme.heading} accessibilityRole="header" style={styles.sectionHeader}>{part.title}</Text>
                <View style={[styles.card, { backgroundColor: theme.card, borderColor: theme.border }]}>
                  {part.questions.map((x, index) => {
                    const key = x.choices.find((c) => c.correct)
                    const detail = x.excluded ? 'Excluded' : x.choice ? `Key ${key?.letter ?? '–'}` : `${displayScore(x.maxScore)} marks`
                    const disabled = x.excluded || model.locked
                    return (
                      <View key={x.id}>
                        {index > 0 && <View style={[styles.hairline, { backgroundColor: theme.border }]} />}
                        <Pressable
                          accessibilityRole="button"
                          accessibilityLabel={`Question ${x.number}, ${detail}`}
                          accessibilityState={{ disabled }}
                          disabled={disabled}
                          onPress={() => model.select(x.id)}
                          style={({ pressed }) => [styles.row, x.excluded && styles.faded, pressed && { backgroundColor: theme.fill }]}
                        >
                          <Text variant="title" style={styles.grow}>{`Question ${x.number}`}</Text>
                          <Text variant="callout" color={theme.muted}>{detail}</Text>
                          {!x.excluded && <platform.Icon name="chevron-right" size={15} color={theme.muted} />}
                        </Pressable>
                      </View>
                    )
                  })}
                </View>
              </View>
            ))}
          </ScrollView>
          <ScrollEdge edge="top" height={SHEET_TOP_EDGE} />
        </View>
      </platform.NavigationBar>
    )
  }

  const blocker = model.excludeBlocker(q)
  const correct = () => confirm({
    title: `Correct question ${q.number}?`, message: model.impact('key'),
    actions: [{ title: 'Correct answer key', onPress: () => void model.correctKey() }, { title: 'Cancel', role: 'cancel' }],
  })
  const exclude = () => confirm({
    title: `Exclude question ${q.number}?`, message: model.impact('exclusion'),
    actions: [{ title: 'Exclude question', role: 'destructive', onPress: () => void model.exclude() }, { title: 'Cancel', role: 'cancel' }],
  })
  const trailing: BarItem | null = model.busy || model.recheck === 'loading'
    ? { kind: 'progress' }
    : model.choice ? { kind: 'text', title: 'Correct', prominent: true, disabled: model.locked || model.stale || model.unsettled, onPress: correct } : null
  const excludeDisabled = Boolean(blocker || model.locked || model.stale || model.unsettled)
  // Back from an unconfirmed correction offers the same explicit exit as Close.
  return (
    <platform.NavigationBar title={`Question ${q.number}`} leading={{ kind: 'icon', icon: 'chevron-left', label: 'Questions', disabled: model.busy, onPress: () => leave(() => model.select(null)) }} trailing={trailing}>
      <View style={[styles.fill, { backgroundColor: theme.canvas }]}>
        <ScrollView style={{ backgroundColor: theme.canvas }} contentContainerStyle={styles.content}>
          <SheetIdentity title={`Question ${q.number}`} name={assessmentTitle} />
          {statusRows}
          {q.excluded ? (
            <View style={styles.section}>
              <Text variant="section" color={theme.heading} accessibilityRole="header" style={styles.sectionHeader}>{q.partTitle}</Text>
              <View style={[styles.card, styles.row, { backgroundColor: theme.card, borderColor: theme.border }]}>
                <Text variant="body" color={theme.muted}>Excluded. Its number, answers and marks are kept.</Text>
              </View>
            </View>
          ) : (
            <>
              {q.choice && (
                <View style={styles.section}>
                  <Text variant="section" color={theme.heading} accessibilityRole="header" style={styles.sectionHeader}>{`${q.partTitle} · correct answer`}</Text>
                  <View style={[styles.card, { backgroundColor: theme.card, borderColor: theme.border }]}>
                    {q.choices.map((c, index) => {
                      const on = model.choice ? c.id === model.choice : c.correct
                      return (
                        <View key={c.id}>
                          {index > 0 && <View style={[styles.hairline, { backgroundColor: theme.border }]} />}
                          <Pressable
                            accessibilityRole="button"
                            accessibilityLabel={`Choice ${c.letter}${c.correct ? ', current key' : ''}`}
                            accessibilityState={{ selected: on, disabled: model.locked }}
                            disabled={model.locked}
                            onPress={() => model.choose(c.id)}
                            style={({ pressed }) => [styles.row, pressed && { backgroundColor: theme.fill }]}
                          >
                            <Text variant="title" style={styles.grow}>{c.label ? `${c.letter}. ${c.label}` : c.letter}</Text>
                            {c.correct && model.choice !== null && <Text variant="caption" color={theme.muted}>Current key</Text>}
                            {on && <platform.Icon name="tick-02" size={18} color={theme.accentText} />}
                          </Pressable>
                        </View>
                      )
                    })}
                  </View>
                </View>
              )}
              <View style={styles.section}>
                {!q.choice && <Text variant="section" color={theme.heading} accessibilityRole="header" style={styles.sectionHeader}>{q.partTitle}</Text>}
                <View style={[styles.card, { backgroundColor: theme.card, borderColor: theme.border }]}>
                  <Pressable
                    accessibilityRole="button"
                    accessibilityLabel="Exclude question"
                    accessibilityState={{ disabled: excludeDisabled }}
                    disabled={excludeDisabled}
                    onPress={exclude}
                    style={({ pressed }) => [styles.row, pressed && { backgroundColor: theme.fill }]}
                  >
                    <Text variant="title" color={blocker ? theme.muted : theme.danger} style={styles.grow}>Exclude question</Text>
                    {blocker !== null && <Text variant="caption" color={theme.muted}>{blocker}</Text>}
                  </Pressable>
                </View>
              </View>
            </>
          )}
        </ScrollView>
        <ScrollEdge edge="top" height={SHEET_TOP_EDGE} />
      </View>
    </platform.NavigationBar>
  )
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  content: { paddingHorizontal: 16, paddingTop: 16, paddingBottom: 32, gap: 14 },
  section: { gap: 8 },
  sectionHeader: { paddingHorizontal: 4 },
  card: { borderRadius: 20, borderWidth: StyleSheet.hairlineWidth * 2, overflow: 'hidden' },
  hairline: DIVIDER,
  row: { flexDirection: 'row', alignItems: 'center', gap: 10, minHeight: 52, paddingHorizontal: 16, paddingVertical: 12 },
  grow: { flex: 1, minWidth: 0 },
  faded: { opacity: 0.45 },
})
