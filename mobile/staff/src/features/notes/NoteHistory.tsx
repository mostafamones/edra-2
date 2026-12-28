import { useEffect, useState } from 'react'
import { StyleSheet, View } from 'react-native'
import { Bone, BoneLine, Card, InlineBone, Notice, SecondaryButton, Text } from '../../design/components.tsx'
import { DIVIDER } from '../../design/divider.ts'
import { useTheme } from '../../design/theme.ts'
import { RecordCard, type NormalizedRecord } from '../records/index.ts'
import { formatCairoDateTime } from '../records/time.ts'
import { useModel } from '../sessions/screens/hooks.ts'
import type { SessionsPlatform } from '../sessions/screens/platform.ts'
import { SectionTitle } from '../teaching/ui.tsx'
import { Badge } from '../students/ui.tsx'
import type { NoteDeps, NoteHistorySource, StaffNote } from './contract.ts'
import { NoteHistoryModel, noteEvents, savedMatches } from './models.ts'
import { noteAccessibilityLabel, noteAudience, noteHeading } from './present.ts'

/**
 * Staff notes of one student or session (`GET .../notes?kind=&id=`), newest first with Show older, each with its
 * audience (Staff only, Student, Parent or both) and attached records. Reloads after a note for the same source
 * is saved. Records open through `onOpenRecord` when the reader can see them.
 */
export function NoteHistorySection({ deps, source, platform, onOpenRecord, title = 'Notes' }: {
  deps: NoteDeps
  source: NoteHistorySource
  platform: Pick<SessionsPlatform, 'Icon'>
  onOpenRecord?: (record: NormalizedRecord) => void
  title?: string
}) {
  const theme = useTheme()
  const [model] = useState(() => new NoteHistoryModel(deps, source))
  useModel(model)
  useEffect(() => {
    void model.load()
    const off = noteEvents.subscribe((saved) => {
      if (savedMatches(saved, deps.context.academyId, source)) void model.load()
    })
    return () => {
      off()
      model.dispose()
    }
    // One model per mounted source; a new academy selection remounts the screen.
  }, [model])

  const inStudentHistory = source.kind === 'student'
  let content
  if (model.state === 'loading' || model.state === 'idle') content = <NotesSkeleton />
  else if (model.state === 'failed' && !model.items.length) {
    content = <Notice icon="cloud-off" title="Couldn't load notes" detail={model.error} action="Retry" onAction={() => model.retry()} />
  } else if (!model.items.length) {
    content = <Card padded><Text variant="callout" color={theme.muted}>No notes yet</Text></Card>
  } else {
    content = (
      <View style={[styles.group, { backgroundColor: theme.card, borderColor: theme.border }]}>
        {model.items.map((note, i) => (
          <View key={note.id}>
            {i > 0 && <View style={[DIVIDER, { backgroundColor: theme.border }]} />}
            <NoteRow note={note} inStudentHistory={inStudentHistory} platform={platform} onOpenRecord={onOpenRecord} />
          </View>
        ))}
      </View>
    )
  }
  return (
    <View>
      <SectionTitle title={title} />
      {content}
      {model.state === 'failed' && model.items.length > 0 && (
        <Notice icon="cloud-off" title="Couldn't refresh notes" detail={model.error} action="Retry" onAction={() => model.retry()} />
      )}
      {model.loadingMore ? <InlineBone width={110} height={14} radius={7} label="Loading older notes" style={[styles.pad, styles.moreBusy]} />
        : model.loadMoreError ? <Notice icon="cloud-off" title="Couldn't load older notes" detail={model.loadMoreError} action="Retry" onAction={() => model.retry()} />
          : model.hasMore && model.state === 'loaded' && <View style={styles.more}><SecondaryButton title="Show older notes" onPress={() => void model.loadMore()} /></View>}
    </View>
  )
}

/** Matches grouped NoteRow cards: heading + timestamp on left, audience badge on right, and body lines below. */
function NotesSkeleton() {
  const theme = useTheme()
  return (
    <View accessible accessibilityLabel="Loading notes" style={[styles.group, { backgroundColor: theme.card, borderColor: theme.border }]}>
      {(['62%', '48%', '70%'] as const).map((headingWidth, i) => (
        <View key={i}>
          {i > 0 && <View style={[DIVIDER, { backgroundColor: theme.border }]} />}
          <View style={styles.row}>
            <View style={styles.header}>
              <View style={styles.flex}>
                <BoneLine height={20} size={13} width={headingWidth} />
                <BoneLine height={16} size={10} width={104} />
              </View>
              <Bone style={styles.skeletonBadge} />
            </View>
            <BoneLine height={18} size={11} width="92%" />
            <BoneLine height={18} size={11} width={i % 2 === 0 ? '64%' : '50%'} />
          </View>
        </View>
      ))}
    </View>
  )
}

function NoteRow({ note, inStudentHistory, platform, onOpenRecord }: {
  note: StaffNote; inStudentHistory: boolean; platform: Pick<SessionsPlatform, 'Icon'>; onOpenRecord?: (record: NormalizedRecord) => void
}) {
  const theme = useTheme()
  const audience = noteAudience(note)
  return (
    <View style={styles.row}>
      <View accessible accessibilityLabel={noteAccessibilityLabel(note, inStudentHistory)} style={styles.text}>
        <View style={styles.header}>
          <View style={styles.flex}>
            <Text variant="title" numberOfLines={2}>{noteHeading(note, inStudentHistory)}</Text>
            <Text variant="small" color={theme.muted}>{formatCairoDateTime(note.created)}</Text>
          </View>
          <Badge text={audience} tone={note.shareStudent || note.shareParent ? 'good' : 'muted'} />
        </View>
        <Text variant="body" selectable>{note.body}</Text>
      </View>
      {note.records.length > 0 && (
        <View style={[styles.records, { borderColor: theme.border }]}>
          {note.records.map((record) => (
            <RecordCard key={`${record.kind}:${record.id}`} record={record} platform={platform} variant="compact"
              onPress={onOpenRecord && record.label !== null ? () => onOpenRecord(record) : undefined} />
          ))}
        </View>
      )}
    </View>
  )
}

const styles = StyleSheet.create({
  pad: { paddingVertical: 16 },
  moreBusy: { alignSelf: 'center' },
  more: { paddingTop: 10 },
  group: { borderRadius: 20, borderWidth: StyleSheet.hairlineWidth * 2, overflow: 'hidden' },
  row: { paddingHorizontal: 14, paddingVertical: 12, gap: 10 },
  text: { gap: 6 },
  header: { flexDirection: 'row', alignItems: 'flex-start', gap: 10 },
  flex: { flex: 1, minWidth: 0, gap: 2 },
  records: { gap: 6 },
  skeletonBadge: { width: 64, height: 22, borderRadius: 11 },
})
