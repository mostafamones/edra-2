import { ScrollView, StyleSheet, Text, View } from 'react-native'
import { useModel } from '../sessions/screens/hooks.ts'
import { RECHECK_FAILED_MESSAGE, STALE_MESSAGE, type CorrectionModel, type CorrectionQuestion } from '../learning/corrections.ts'
import { systemConfirm, type AssessmentPlatform, type BarItem } from './platform.ts'
import { displayScore } from './score.ts'
import { font, useColors } from './theme.ts'
import { Row, Section, TextButton } from './ui.tsx'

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
export function CorrectionsSheet({ model, platform, onClose }: { model: CorrectionModel; platform: AssessmentPlatform; onClose: () => void }) {
  const colors = useColors()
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
        <Section>
          <Row>
            <Text style={[font.body, { color: colors.orange }]}>{STALE_MESSAGE}</Text>
            <View style={styles.action}><TextButton title="Review latest" onPress={() => model.review()} /></View>
          </Row>
        </Section>
      )}
      {model.recheck === 'failed' && (
        <Section>
          <Row>
            <Text style={[font.body, { color: colors.orange }]}>{RECHECK_FAILED_MESSAGE}</Text>
            <View style={styles.action}><TextButton title="Retry" onPress={() => void model.refresh()} /></View>
          </Row>
        </Section>
      )}
      {message !== null && (
        <Section>
          <Row>
            <Text style={[font.body, { color: colors.red }]}>{message}</Text>
            {status.kind === 'uncertain' && <View style={styles.action}><TextButton title="Retry" onPress={() => void model.retry()} /></View>}
          </Row>
        </Section>
      )}
    </>
  )

  if (!q) {
    return (
      <platform.NavigationBar title="Answer key" leading={{ kind: 'icon', icon: 'cancel-01', label: 'Close', disabled: model.busy, onPress: () => leave(onClose) }}
        trailing={model.busy || model.recheck === 'loading' ? { kind: 'progress' } : null}>
        <ScrollView style={{ backgroundColor: colors.groupedBackground }} contentContainerStyle={styles.content}>
          {model.notice !== null && (
            <Section>
              <Row><Text style={[font.body, { color: colors.green }]}>{model.notice}</Text></Row>
            </Section>
          )}
          {statusRows}
          {byPart(model.basis.questions).map((part) => (
            <Section key={part.id} header={part.title}>
              {part.questions.map((x) => {
                const key = x.choices.find((c) => c.correct)
                const detail = x.excluded ? 'Excluded' : x.choice ? `Key ${key?.letter ?? '–'}` : `${displayScore(x.maxScore)} marks`
                return (
                  <Row key={x.id} style={[styles.row, x.excluded && styles.faded]} accessibilityLabel={`Question ${x.number}, ${detail}`}
                    onPress={x.excluded || model.locked ? undefined : () => model.select(x.id)}>
                    <Text style={[font.body, styles.grow, { color: colors.label }]}>{`Question ${x.number}`}</Text>
                    <Text style={[font.body, { color: colors.secondaryLabel }]}>{detail}</Text>
                    {!x.excluded && <platform.Icon name="chevron-right" size={14} color={colors.secondaryLabel} />}
                  </Row>
                )
              })}
            </Section>
          ))}
        </ScrollView>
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
  // Back from an unconfirmed correction offers the same explicit exit as Close.
  return (
    <platform.NavigationBar title={`Question ${q.number}`} leading={{ kind: 'icon', icon: 'chevron-left', label: 'Questions', disabled: model.busy, onPress: () => leave(() => model.select(null)) }} trailing={trailing}>
      <ScrollView style={{ backgroundColor: colors.groupedBackground }} contentContainerStyle={styles.content}>
        {statusRows}
        {q.excluded ? (
          <Section header={q.partTitle}>
            <Row><Text style={[font.body, { color: colors.secondaryLabel }]}>Excluded. Its number, answers and marks are kept.</Text></Row>
          </Section>
        ) : (
          <>
            {q.choice && (
              <Section header={`${q.partTitle} · correct answer`}>
                {q.choices.map((c) => {
                  const on = model.choice ? c.id === model.choice : c.correct
                  return (
                    <Row key={c.id} style={styles.row} accessibilityLabel={`Choice ${c.letter}${c.correct ? ', current key' : ''}`} selected={on}
                      onPress={model.locked ? undefined : () => model.choose(c.id)}>
                      <Text style={[font.body, styles.grow, { color: colors.label }]}>{c.label ? `${c.letter}. ${c.label}` : c.letter}</Text>
                      {c.correct && model.choice !== null && <Text style={[font.footnote, { color: colors.secondaryLabel }]}>Current key</Text>}
                      {on && <platform.Icon name="tick-02" size={18} color={colors.accentText} />}
                    </Row>
                  )
                })}
              </Section>
            )}
            <Section header={q.choice ? undefined : q.partTitle}>
              <Row style={styles.row} accessibilityLabel="Exclude question" onPress={blocker || model.locked || model.stale || model.unsettled ? undefined : exclude}>
                <Text style={[font.body, styles.grow, { color: blocker ? colors.secondaryLabel : colors.red }]}>Exclude question</Text>
                {blocker !== null && <Text style={[font.footnote, { color: colors.secondaryLabel }]}>{blocker}</Text>}
              </Row>
            </Section>
          </>
        )}
      </ScrollView>
    </platform.NavigationBar>
  )
}

const styles = StyleSheet.create({
  content: { paddingTop: 16, paddingBottom: 32 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  grow: { flex: 1 },
  faded: { opacity: 0.45 },
  action: { alignItems: 'flex-start', marginTop: 6 },
})
