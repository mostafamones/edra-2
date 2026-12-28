import { useEffect } from 'react'
import { FlatList, KeyboardAvoidingView, Platform, Pressable, StyleSheet, View } from 'react-native'
import { Bone, CenterState, InlineBone, Text } from '../../../design/components.tsx'
import { DIVIDER } from '../../../design/divider.ts'
import { SheetIdentity } from '../../../design/SheetIdentity.tsx'
import { useTheme } from '../../../design/theme.ts'
import { ScrollEdge } from '../../../platform/chrome/StatusBarBlur'
import { SHEET_TOP_EDGE } from '../../../platform/chrome/scrollEdgeLayout.ts'
import type { AddAttendeeModel } from '../attendees.ts'
import type { AttendeeCandidate } from '../contract.ts'
import { candidatePlacement } from './format.ts'
import { useDebounced, useModel } from './hooks.ts'
import { tileEdges } from './attendance.ts'
import { ActionButton, Avatar } from './attendanceUi.tsx'
import type { SessionsPlatform } from './platform.ts'

/**
 * Search for a student not on the roster and add them explicitly. Nothing is written until Add. Closes
 * itself (then calls `onFinished`) once the server acknowledged the add.
 */
const TITLE = 'Add attendee'

export function AddAttendeeScreen({ onClose, onFinished, platform, sessionTitle, ...props }: {
  model: AddAttendeeModel
  onClose: () => void
  onFinished?: () => void
  platform: SessionsPlatform
  /** The session the student joins, under the sheet title. */
  sessionTitle?: string
}) {
  const model = useModel(props.model)
  const theme = useTheme()
  // Debounced: a newer query cancels this wait, and only the newest search commits.
  useDebounced(model.query, 300, () => void model.search())
  useEffect(() => {
    if (!model.added) return
    onFinished?.()
    onClose()
  }, [model.added])

  const chosenId = model.chosen?.candidate.annual_student_record_id
  const { phase, items } = model
  let content
  if (phase.kind === 'idle' || (phase.kind === 'loading' && !items.length)) {
    content = <CandidateSkeleton />
  } else if (phase.kind === 'failed' && !items.length) {
    content = <CenterState icon="wifi-off-01" warn title="Couldn't search" detail={phase.message} primary={{ title: 'Retry', onPress: () => void model.search() }} />
  } else if (!items.length) {
    content = <CenterState icon="user-add-01" title={model.query ? 'No student matches' : 'No students to add'} />
  } else {
    content = (
      <View style={{ flex: 1 }}>
      <FlatList
        data={items}
        keyExtractor={(c) => c.annual_student_record_id}
        keyboardDismissMode="on-drag"
        keyboardShouldPersistTaps="handled"
        contentInsetAdjustmentBehavior="automatic"
        contentContainerStyle={styles.list}
        renderItem={({ item, index }) => (
          <CandidateRow
            candidate={item}
            chosen={item.annual_student_record_id === chosenId}
            disabled={model.isAdding}
            onPress={() => model.choose(item)}
            edges={tileEdges(index, items.length)}
            platform={platform}
          />
        )}
        ListFooterComponent={
          model.hasMore ? (
            <Pressable
              accessibilityRole="button"
              accessibilityState={{ disabled: model.isLoadingMore }}
              disabled={model.isLoadingMore}
              onPress={() => void model.loadMore()}
              style={styles.more}
            >
              {model.isLoadingMore ? <InlineBone width={68} height={14} radius={7} label="Loading more" /> : <Text variant="button" color={theme.accentText}>Show more</Text>}
            </Pressable>
          ) : undefined
        }
      />
      <ScrollEdge edge="top" height={SHEET_TOP_EDGE} />
      </View>
    )
  }

  const stale = model.choiceIsStale
  const bottom = platform.useBottomInset()
  return (
    <KeyboardAvoidingView style={{ flex: 1, backgroundColor: theme.canvas }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
      <platform.Header
        title={TITLE}
        leading={{ title: 'Close', role: 'cancel', onPress: onClose }}
        search={{
          value: model.query,
          onChange: (q) => model.setQuery(q),
          onSubmit: () => void model.search(),
          placeholder: 'Name or code',
          alwaysVisible: true,
        }}
      />
      <SheetIdentity title={TITLE} name={sessionTitle} />
      <View style={{ flex: 1 }}>{content}</View>
      <View style={[styles.footer, { paddingBottom: 16 + bottom, borderColor: theme.border, backgroundColor: theme.canvas }]}>
        {model.message ? (
          <Text accessibilityLiveRegion="polite" variant="small" color={theme.danger}>{model.message}</Text>
        ) : stale ? (
          <Text accessibilityLiveRegion="polite" variant="small" color={theme.muted}>Attendance changed after you chose this student.</Text>
        ) : null}
        {model.chosen && stale && !model.message ? (
          <ActionButton title="I've reviewed the latest" onPress={() => model.chosen && model.choose(model.chosen.candidate)} />
        ) : (
          <ActionButton
            title={model.chosen ? `Add ${model.chosen.candidate.full_name}` : 'Add'}
            prominent
            busy={model.isAdding}
            disabled={!model.chosen}
            onPress={() => void model.add()}
          />
        )}
      </View>
    </KeyboardAvoidingView>
  )
}

/** Candidate rows while the first search runs: the same row geometry on one tile. */
function CandidateSkeleton() {
  const theme = useTheme()
  return (
    <View style={styles.list}>
      <View accessible accessibilityLabel="Loading" style={[styles.tile, { backgroundColor: theme.card, borderColor: theme.border }]}>
        {[0.6, 0.45, 0.68, 0.52].map((width, i) => (
          <View key={i}>
            {i > 0 && <View style={[styles.separator, { backgroundColor: theme.border }]} />}
            <View style={styles.row}>
              <Bone style={{ width: 40, height: 40, borderRadius: 20 }} />
              <View style={styles.text}>
                <Bone style={{ width: `${width * 100}%`, height: 14, borderRadius: 6 }} />
                <Bone style={{ width: '38%', height: 11, borderRadius: 5 }} />
              </View>
            </View>
          </View>
        ))}
      </View>
    </View>
  )
}

function CandidateRow({ candidate, chosen, disabled, onPress, edges, platform }: {
  candidate: AttendeeCandidate
  chosen: boolean
  disabled: boolean
  onPress: () => void
  edges: { first: boolean; last: boolean }
  platform: SessionsPlatform
}) {
  const theme = useTheme()
  const placement = candidatePlacement(candidate)
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={[candidate.full_name, placement, candidate.student_code].filter(Boolean).join(', ')}
      accessibilityState={{ selected: chosen, disabled }}
      disabled={disabled}
      onPress={onPress}
      style={({ pressed }) => [
        styles.row, styles.edge,
        { backgroundColor: pressed || chosen ? theme.fill : theme.card, borderColor: theme.border },
        edges.first && styles.first,
        edges.last && styles.last,
      ]}
    >
      {!edges.first && <View style={[styles.hairline, { backgroundColor: theme.border }]} />}
      <Avatar name={candidate.full_name} />
      <View style={styles.text}>
        <Text variant="title" numberOfLines={2}>{candidate.full_name}</Text>
        {!!placement && <Text variant="small" color={theme.muted} numberOfLines={1}>{placement}</Text>}
      </View>
      {candidate.student_code && (
        <Text variant="small" color={theme.muted} style={styles.code}>{candidate.student_code}</Text>
      )}
      {chosen && <platform.Icon name="hugeicons-tick-02" size={20} color={theme.accentText} />}
    </Pressable>
  )
}

const BORDER = StyleSheet.hairlineWidth * 2

const styles = StyleSheet.create({
  list: { padding: 16, paddingTop: 8 },
  tile: { borderRadius: 20, borderWidth: BORDER, overflow: 'hidden' },
  row: { flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 64, paddingHorizontal: 16, paddingVertical: 12 },
  edge: { borderLeftWidth: BORDER, borderRightWidth: BORDER },
  first: { borderTopWidth: BORDER, borderTopLeftRadius: 20, borderTopRightRadius: 20 },
  last: { borderBottomWidth: BORDER, borderBottomLeftRadius: 20, borderBottomRightRadius: 20 },
  hairline: { position: 'absolute', top: 0, left: 0, right: 0, height: StyleSheet.hairlineWidth },
  separator: DIVIDER,
  text: { flex: 1, minWidth: 0, gap: 2 },
  code: { fontFamily: Platform.OS === 'ios' ? 'Menlo' : 'monospace' },
  more: { minHeight: 48, alignItems: 'center', justifyContent: 'center', marginTop: 8 },
  footer: { padding: 16, gap: 8, borderTopWidth: StyleSheet.hairlineWidth },
})
