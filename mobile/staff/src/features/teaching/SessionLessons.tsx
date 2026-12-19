import { useEffect, useState } from 'react'
import { View } from 'react-native'
import { Text } from '../../design/components.tsx'
import type { AcademyContext } from '../sessions/port.ts'
import { useModel } from '../sessions/screens/hooks.ts'
import { useThemeColors as useColors } from '../../design/colors.ts'
import type { TaughtLessons } from './contract.ts'
import { AcademyResource, type TeachingDeps } from './models.ts'
import { Row, SectionTitle, styles, Tile } from './ui.tsx'

const LOCKS = { archived: 'Archived session · read-only', year_closed: 'Closed academic year · read-only', finalized: 'Locked after finalization' } as const

/** The lessons recorded as taught in a session (read only; recording them stays on the web). */
export function SessionLessons({ context, deps, sessionId }: { context: AcademyContext; deps: TeachingDeps; sessionId: string }) {
  const colors = useColors()
  const [model] = useState(() => new AcademyResource<TaughtLessons>(context, { ...deps, path: () => `api/v1/sessions/${sessionId}/lessons` }))
  useModel(model)
  useEffect(() => void model.load(), [model])
  const lessons = model.value
  return (
    <View>
      <SectionTitle title="Lessons taught" detail={lessons?.lock_reason ? LOCKS[lessons.lock_reason] : undefined} />
      {lessons ? (
        lessons.items.length ? <Tile>{lessons.items.map((item) => <Row key={item.lesson_id} title={item.title} />)}</Tile>
          : <Text style={[styles.small, { color: colors.secondary, marginHorizontal: 4 }]}>No lessons recorded</Text>
      ) : (
        <Text style={[styles.small, { color: colors.secondary, marginHorizontal: 4 }]}>{model.state.kind === 'failed' ? "Couldn't load lessons" : 'Loading lessons…'}</Text>
      )}
    </View>
  )
}
