import { useEffect, useState } from 'react'
import { StyleSheet, View } from 'react-native'
import { Artwork } from '../../design/artwork/Artwork.tsx'
import { Bone, Text } from '../../design/components.tsx'
import { useTheme } from '../../design/theme.ts'
import { FeatureIcon } from '../../platform/chrome/FeatureIcon.tsx'
import type { AcademyContext } from '../sessions/port.ts'
import { useModel } from '../sessions/screens/hooks.ts'
import type { TaughtLessons } from './contract.ts'
import { AcademyResource, type TeachingDeps } from './models.ts'
import { SectionTitle, Tile } from './ui.tsx'

const LOCKS = { archived: 'Archived session · read-only', year_closed: 'Closed academic year · read-only', finalized: 'Locked after finalization' } as const

/** Lesson tiles here are larger than list rows, so the artwork shows (docs/staff-ui.md, Lesson artwork). */
const ART = 52

/** The lessons recorded as taught in a session (read only; recording them stays on the web). */
export function SessionLessons({ context, deps, sessionId }: { context: AcademyContext; deps: TeachingDeps; sessionId: string }) {
  const theme = useTheme()
  const [model] = useState(() => new AcademyResource<TaughtLessons>(context, { ...deps, path: () => `api/v1/sessions/${sessionId}/lessons` }))
  useModel(model)
  useEffect(() => void model.load(), [model])
  const lessons = model.value
  const failed = model.state.kind === 'failed'
  return (
    <View>
      <SectionTitle title="Lessons taught" detail={lessons?.lock_reason ? LOCKS[lessons.lock_reason] : undefined} />
      {lessons ? (
        lessons.items.length ? <Tile>{lessons.items.map((item) => <LessonRow key={item.lesson_id} item={item} />)}</Tile>
          : <Text variant="small" color={theme.muted} style={styles.note}>No lessons recorded</Text>
      ) : failed ? (
        <Text variant="small" color={theme.muted} style={styles.note}>Couldn't load lessons</Text>
      ) : (
        // One row in the loaded geometry, so the section doesn't jump when the lessons arrive.
        <Tile>
          <View style={styles.row} accessible accessibilityLabel="Loading lessons">
            <Bone style={{ width: ART, height: ART, borderRadius: Math.round(ART / 4) }} />
            <Bone style={{ flex: 1, height: 14, borderRadius: 6, marginRight: '30%' }} />
          </View>
        </Tile>
      )}
    </View>
  )
}

function LessonRow({ item }: { item: TaughtLessons['items'][number] }) {
  const theme = useTheme()
  const glyph = (
    <View style={[styles.glyph, { backgroundColor: theme.soft }]}>
      <FeatureIcon name="book-open-01" size={24} color={theme.accentText} />
    </View>
  )
  return (
    <View style={styles.row} accessible accessibilityLabel={item.title}>
      <Artwork artwork={item.artwork} artwork_color={item.artwork_color} size={ART} radius={Math.round(ART / 4)} fallback={glyph} />
      <Text variant="title" numberOfLines={2} style={styles.title}>{item.title}</Text>
    </View>
  )
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', gap: 14, paddingHorizontal: 14, paddingVertical: 12, minHeight: ART + 24 },
  glyph: { width: ART, height: ART, borderRadius: Math.round(ART / 4), alignItems: 'center', justifyContent: 'center' },
  title: { flex: 1, minWidth: 0 },
  note: { marginHorizontal: 4 },
})
