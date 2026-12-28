import { useState } from 'react'
import { Image, StyleSheet, View } from 'react-native'
import { Text } from '../../design/components.tsx'
import { useTheme } from '../../design/theme.ts'
import { FeatureIcon } from '../../platform/chrome/FeatureIcon.tsx'
import { AcademyFace } from '../access/AcademyFace.tsx'
import { usePersonColor } from './participantColors.ts'
import type { Person } from './api.ts'

/** Two initials, or one on a tiny face (reader portraits) where two can't fit. */
const initials = (name: string | null, letters = 2) => (name ?? '?').split(/\s+/).filter(Boolean).slice(0, letters).map((p) => [...p][0] ?? '').join('').toUpperCase() || '?'

export function Face({ person, size }: { person: Person; size: number }) {
  const theme = useTheme()
  const colorOf = usePersonColor()
  const color = colorOf(person.userId, theme.dark)
  const [failed, setFailed] = useState<string | null>(null)
  const showImage = !!person.avatarUrl && failed !== person.avatarUrl
  return (
    <View style={[styles.initials, { width: size, height: size, borderRadius: size / 2, backgroundColor: theme.dark ? color + '29' : color }]}>
      <Text variant="label" allowFontScaling={false} color={theme.dark ? color : theme.canvas} style={{ fontSize: Math.max(9, size * 0.36), lineHeight: Math.max(11, size * 0.44) }}>
        {initials(person.name, size < 20 ? 1 : 2)}
      </Text>
      {showImage && (
        <Image source={{ uri: person.avatarUrl! }} onError={() => setFailed(person.avatarUrl)} accessible={false}
          style={[StyleSheet.absoluteFill, { borderRadius: size / 2 }]} />
      )}
    </View>
  )
}

const RING = 2

/** A conversation's faces (web inbox): the Staff room's academy mark, one person, or two overlapping. */
export function ConversationFaces({ faces, pinned, academyIcon, size = 48, inset = 0 }: {
  faces: readonly Person[]; pinned: boolean; academyIcon: string; size?: number
  /** Pulls a pair of faces toward each other by this much (e.g. inside a capsule, where corners would touch its edge). */
  inset?: number
}) {
  const theme = useTheme()
  if (pinned) return <AcademyFace icon={academyIcon} size={size} iconSize={size * 0.48} />
  if (!faces.length) {
    return (
      <View style={[styles.initials, { width: size, height: size, borderRadius: size / 2, backgroundColor: theme.soft }]}>
        <FeatureIcon name="bubble-chat" size={size * 0.48} color={theme.accentText} />
      </View>
    )
  }
  if (faces.length === 1) return <Face person={faces[0]!} size={size} />
  const small = Math.round(size * 0.67)
  const ringed = { padding: RING, borderRadius: small / 2 + RING, backgroundColor: theme.canvas }
  return (
    <View style={{ width: size, height: size }} accessible={false}>
      <View style={[styles.topStart, ringed, inset ? { top: inset - RING, start: inset - RING } : null]}><Face person={faces[0]!} size={small} /></View>
      <View style={[styles.bottomEnd, ringed, inset ? { bottom: inset - RING, end: inset - RING } : null]}><Face person={faces[1]!} size={small} /></View>
    </View>
  )
}

const styles = StyleSheet.create({
  initials: { alignItems: 'center', justifyContent: 'center', overflow: 'hidden' },
  topStart: { position: 'absolute', top: -RING, start: -RING },
  bottomEnd: { position: 'absolute', bottom: -RING, end: -RING },
})
