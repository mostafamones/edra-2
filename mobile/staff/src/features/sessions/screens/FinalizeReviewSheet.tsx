import { useEffect } from 'react'
import { ScrollView, StyleSheet, View } from 'react-native'
import { Notice, Text } from '../../../design/components.tsx'
import { SheetIdentity } from '../../../design/SheetIdentity.tsx'
import { useTheme } from '../../../design/theme.ts'
import { ScrollEdge } from '../../../platform/chrome/StatusBarBlur'
import { SHEET_TOP_EDGE } from '../../../platform/chrome/scrollEdgeLayout.ts'
import type { SessionDetailModel } from '../detail.ts'
import { correctionCount, officialLabel, shortDateTime, statusLabel } from './format.ts'
import { useModel } from './hooks.ts'
import { attendanceStats, checkedInLine } from './attendance.ts'
import { ActionRow, GroupTile, GroupTitle, InfoRow, TileSkeleton, useToneColor } from './attendanceUi.tsx'
import type { SessionsPlatform } from './platform.ts'

/**
 * Reviews the draft values captured when the sheet opened and finalizes exactly that revision. A save that
 * lands meanwhile disables Finalize until staff review the latest values. The parent's `Sheet` must pass
 * `dismissDisabled={model.isPublishing}`.
 */
export function FinalizeReviewSheet({ onClose, platform, ...props }: { model: SessionDetailModel; onClose: () => void; platform: SessionsPlatform }) {
  const model = useModel(props.model)
  const tone = useToneColor()
  useEffect(() => {
    model.beginFinalizeReview()
    return () => model.endFinalizeReview()
  }, [model])

  const sheet = model.sheet
  const finalize = async () => {
    await model.publish()
    if (!model.publishCommand) onClose()
  }
  const trailing = model.finalizeReviewIsStale
    ? { title: 'Review latest', role: 'confirm' as const, onPress: () => model.beginFinalizeReview() }
    : {
        title: model.publishCommand ? 'Retry' : 'Finalize',
        role: 'confirm' as const,
        busy: model.isPublishing,
        disabled: !model.canPublish,
        onPress: () => void finalize(),
      }

  const theme = useTheme()
  const title = (sheet?.publication_count ?? 0) > 0 ? 'Finalize corrections' : 'Finalize attendance'
  const confirmMarkAbsent = () => {
    model.beginAbsenceReview()
    const retrying = model.absenceCommand !== null
    platform.present({
      style: 'actionSheet',
      title: retrying ? 'Retry marking the rest absent?' : `Mark ${model.unrecordedCount} absent?`,
      message: 'Expected students who are not recorded become Absent in the draft. Nothing is official until you finalize.',
      actions: [
        { title: retrying ? 'Retry' : `Mark ${model.unrecordedCount} absent`, role: 'destructive', onPress: () => void model.markRestAbsent() },
        ...(retrying ? [{ title: 'Discard', onPress: () => model.discardAbsenceCommand() }] : []),
      ],
    })
  }

  return (
    <View style={{ flex: 1, backgroundColor: theme.canvas }}>
      <platform.Header
        title={title}
        leading={{ title: 'Cancel', role: 'cancel', onPress: onClose, disabled: model.isPublishing }}
        trailing={trailing}
      />
      <View style={styles.flex}>
      <ScrollView contentInsetAdjustmentBehavior="automatic" contentContainerStyle={styles.content}>
        <SheetIdentity title={title} name={model.session.schedule_title} />
        {!sheet ? <TileSkeleton rows={5} label="Loading attendance" /> : (
          <>
            <GroupTile>
              <InfoRow label="Official" value={officialLabel(model.official ?? 'notFinalized')} />
              {sheet.last_published_at ? <InfoRow label="Last finalized" value={shortDateTime(sheet.last_published_at)} /> : null}
              {model.official === 'correctionsPending' ? <InfoRow label="Corrections" value={String(correctionCount(sheet))} /> : null}
            </GroupTile>
            {model.official === 'correctionsPending' && (
              <View>
                <GroupTitle title="Pending corrections" />
                <GroupTile>
                  {sheet.entries.filter((e) => e.correction_pending).map((e) => (
                    <InfoRow key={e.annual_student_record_id} label={e.full_name}
                      value={`${statusLabel(e.published_status ?? 'unknown')} → ${statusLabel(e.status)}`} />
                  ))}
                </GroupTile>
              </View>
            )}
            <View>
              <GroupTitle title="Draft" detail={checkedInLine(sheet.counts)} />
              <GroupTile>
                {attendanceStats(sheet.counts).map((s) => (
                  <View key={s.status} style={styles.countRow} accessible accessibilityLabel={`${s.status === 'unknown' ? 'Unknown' : s.label}, ${s.count}`}>
                    <View style={[styles.dot, { backgroundColor: tone(s.tone) }]} />
                    <Text variant="body" style={styles.flex}>{s.status === 'unknown' ? 'Unknown' : s.label}</Text>
                    <Text variant="title" color={s.count > 0 ? theme.text : theme.muted} style={styles.digits}>{String(s.count)}</Text>
                  </View>
                ))}
              </GroupTile>
            </View>
            {sheet.session.mandatory && (model.unrecordedCount > 0 || model.absenceCommand) ? (
              <GroupTile>
                <ActionRow destructive disabled={!model.canMarkRestAbsent || model.isPublishing} onPress={confirmMarkAbsent}
                  title={model.absenceCommand ? 'Retry marking the rest absent' : `Mark ${model.unrecordedCount} not recorded absent`} />
              </GroupTile>
            ) : null}
            {model.publishCommand && model.publishMessage ? (
              <Notice icon="alert-02" tone="warning" title={model.publishMessage} />
            ) : null}
            {model.finalizeReviewIsStale ? (
              <Notice icon="clock-01" title="Attendance changed while you were reviewing. The values above are the latest." />
            ) : null}
          </>
        )}
      </ScrollView>
      <ScrollEdge edge="top" height={SHEET_TOP_EDGE} />
      </View>
    </View>
  )
}

const styles = StyleSheet.create({
  content: { padding: 16, paddingBottom: 32, gap: 16 },
  flex: { flex: 1, minWidth: 0 },
  digits: { fontVariant: ['tabular-nums'] },
  countRow: { flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 48, paddingHorizontal: 16, paddingVertical: 10 },
  dot: { width: 8, height: 8, borderRadius: 4 },
})
