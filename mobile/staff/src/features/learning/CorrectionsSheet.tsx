import { Pressable, ScrollView, StyleSheet, View } from 'react-native'
import { Notice, Text } from '../../design/components.tsx'
import { SheetIdentity } from '../../design/SheetIdentity.tsx'
import { useThemeColors as useColors } from '../../design/colors.ts'
import { useTheme } from '../../design/theme.ts'
import { FeatureIcon } from '../../platform/chrome/FeatureIcon.tsx'
import { ScrollEdge } from '../../platform/chrome/StatusBarBlur'
import { SHEET_TOP_EDGE } from '../../platform/chrome/scrollEdgeLayout.ts'
import { useModel } from '../sessions/screens/hooks.ts'
import { displayScore } from '../assignments/score.ts'
import { RECHECK_FAILED_MESSAGE, STALE_MESSAGE, type CorrectionModel, type CorrectionQuestion } from './corrections.ts'
import { Box, Line, type Platform } from './LessonScreen.tsx'

/** Parts in order with their questions, keeping original numbers. */
function byPart(questions: readonly CorrectionQuestion[]) {
  const parts: { id: string; title: string; questions: CorrectionQuestion[] }[] = []
  for (const q of questions) {
    const last = parts[parts.length - 1]
    if (last?.id === q.partId) last.questions.push(q)
    else parts.push({ id: q.partId, title: q.partTitle, questions: [q] })
  }
  return parts
}

const keyOf = (q: CorrectionQuestion) => q.choices.find((c) => c.correct)

/**
 * Answer key (exams, inside the workspace sheet): every question with its original number and current key, excluded
 * ones faded. A question opens its existing choices to move the key, and Exclude. Both confirm their impact first.
 * Structure, wording and choices never change here. While a correction sends nothing closes the sheet; an unconfirmed
 * one closes only through an explicit choice (Retry, Close without confirming, Keep open).
 */
export function CorrectionsSheet({ model, onClose, platform, assessmentTitle }: {
  model: CorrectionModel; onClose: () => void; platform: Platform; assessmentTitle?: string
}) {
  const theme = useTheme()
  const colors = useColors()
  useModel(model)
  const q = model.question
  const status = model.status
  const statusNotice = status.kind === 'uncertain'
    ? <Notice icon="cloud-off" tone="warning" title={status.message} action="Retry" onAction={() => void model.retry()} />
    : status.kind === 'failed' && !(model.stale && status.message === STALE_MESSAGE)
      ? <Notice icon="alert-02" tone="warning" title={status.message} />
      : null
  const recheckNotice = model.recheck === 'failed'
    ? <Notice icon="alert-02" tone="warning" title={RECHECK_FAILED_MESSAGE} action="Retry" onAction={() => void model.refresh()} />
    : null
  // Every choice re-checks the model: the alert can outlive the state it was opened for.
  const leave = (then: () => void) => {
    if (model.busy) return
    if (!model.uncertain) return then()
    platform.present({
      style: 'alert', title: 'Change not confirmed', message: 'It may already have applied.',
      actions: [
        { title: 'Retry', onPress: () => void model.retry() },
        { title: 'Close without confirming', role: 'destructive', onPress: () => { if (model.abandon() || !model.locked) onClose() } },
        { title: 'Keep open', role: 'cancel' },
      ],
    })
  }

  if (!q) {
    return (
      <View style={[styles.fill, { backgroundColor: theme.canvas }]}>
        <platform.Header title="Answer key" leading={{ title: 'Done', role: 'cancel', onPress: () => leave(onClose), disabled: model.busy }} />
        <View style={styles.fill}>
        <ScrollView contentContainerStyle={styles.content}>
          <SheetIdentity title="Answer key" name={assessmentTitle} />
          {model.notice && <Notice icon="checkmark-circle-02" tone="success" title={model.notice} detail="Announce the corrected results when you're ready." />}
          {recheckNotice}
          {statusNotice}
          {byPart(model.basis.questions).map((part) => (
            <View key={part.id} style={styles.part}>
              <Text variant="section">{part.title}</Text>
              <Box>
                {part.questions.map((x) => {
                  const key = keyOf(x)
                  const detail = x.excluded ? 'Excluded' : x.choice ? `Key ${key?.letter ?? '–'}` : `Written · ${displayScore(x.maxScore)} marks`
                  return (
                    <View key={x.id} style={x.excluded && styles.faded}>
                      <Line title={`Question ${x.number}`} detail={detail} onPress={x.excluded || model.locked ? undefined : () => model.select(x.id)} />
                    </View>
                  )
                })}
              </Box>
            </View>
          ))}
        </ScrollView>
        <ScrollEdge edge="top" height={SHEET_TOP_EDGE} />
        </View>
      </View>
    )
  }

  const blocker = model.excludeBlocker(q)
  const confirmKey = () => platform.present({
    style: 'alert', title: `Correct question ${q.number}?`, message: model.impact('key'),
    actions: [{ title: 'Cancel', role: 'cancel' }, { title: 'Correct', onPress: () => void model.correctKey() }],
  })
  const confirmExclude = () => platform.present({
    style: 'alert', title: `Exclude question ${q.number}?`, message: model.impact('exclusion'),
    actions: [{ title: 'Cancel', role: 'cancel' }, { title: 'Exclude', role: 'destructive', onPress: () => void model.exclude() }],
  })
  return (
    <View style={[styles.fill, { backgroundColor: theme.canvas }]}>
      <platform.Header title={`Question ${q.number}`} leading={{ title: 'Back', role: 'cancel', onPress: () => leave(() => model.select(null)), disabled: model.busy }}
        trailing={model.choice ? { title: 'Correct', role: 'confirm', busy: model.busy, disabled: model.locked || model.stale || model.unsettled, onPress: confirmKey } : undefined} />
      <View style={styles.fill}>
      <ScrollView contentContainerStyle={styles.content}>
        <SheetIdentity title={`Question ${q.number}`} name={assessmentTitle} />
        {recheckNotice}
        {model.stale && <Notice icon="alert-02" tone="warning" title={STALE_MESSAGE} action="Review latest" onAction={() => model.review()} />}
        {statusNotice}
        <Text variant="small" color={colors.secondary}>{`${q.partTitle} · ${displayScore(q.maxScore)} ${displayScore(q.maxScore) === '1' ? 'mark' : 'marks'}`}</Text>
        {q.excluded ? <Notice icon="archive-02" title="This question is excluded." detail="Its number, answers and marks are kept." /> : (
          <>
            {q.choice && (
              <View style={styles.part}>
                <Text variant="section">Correct answer</Text>
                <Box>
                  {q.choices.map((c) => {
                    const on = model.choice ? c.id === model.choice : c.correct
                    const title = c.label ? `${c.letter}. ${c.label}` : c.letter
                    const detail = c.correct && model.choice ? 'Current key' : null
                    return (
                      <Pressable key={c.id} accessibilityRole="radio" accessibilityState={{ checked: on, disabled: model.locked }}
                        accessibilityLabel={[`Choice ${title}`, detail].filter(Boolean).join(', ')} disabled={model.locked} onPress={() => model.choose(c.id)}
                        style={({ pressed }) => [styles.option, pressed && { backgroundColor: colors.fill }]}>
                        <View style={styles.text}>
                          <Text variant="title" numberOfLines={3}>{title}</Text>
                          {!!detail && <Text variant="small" color={colors.secondary}>{detail}</Text>}
                        </View>
                        {on && <FeatureIcon name="tick-02" size={20} color={theme.accentText} />}
                      </Pressable>
                    )
                  })}
                </Box>
              </View>
            )}
            <Box>
              <Line icon="cancel-01" danger={!blocker} title="Exclude question" detail={blocker}
                onPress={blocker || model.locked || model.stale || model.unsettled ? undefined : confirmExclude} />
            </Box>
          </>
        )}
      </ScrollView>
      <ScrollEdge edge="top" height={SHEET_TOP_EDGE} />
      </View>
    </View>
  )
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  content: { padding: 16, gap: 12 },
  part: { gap: 8 },
  faded: { opacity: 0.45 },
  option: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 14, paddingVertical: 11, minHeight: 56 },
  text: { flex: 1, minWidth: 0, gap: 2 },
})
