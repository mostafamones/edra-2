import { useState } from 'react'
import { Image, StyleSheet, View } from 'react-native'
import { Text } from '../../design/components.tsx'
import { useTheme } from '../../design/theme.ts'
import { webTokens } from '../../design/tokens.generated.ts'
import { FeatureIcon } from '../../platform/chrome/FeatureIcon.tsx'
import type { Person } from './api.ts'

/** Two initials, or one on a tiny face (reader portraits) where two can't fit. */
const initials = (name: string | null, letters = 2) => (name ?? '?').split(/\s+/).filter(Boolean).slice(0, letters).map((p) => [...p][0] ?? '').join('').toUpperCase() || '?'

// Choose once per identity across the inbox, bubbles, quotes and activity portraits.
const accents = [
  ['#93C5FD', '#1D4ED8'], ['#FDBA74', '#9A3412'], ['#C4B5FD', '#6D28D9'],
  ['#67E8F9', '#0E6475'], ['#F9A8D4', '#A21D62'], ['#86EFAC', '#166534'],
  ['#FDE68A', '#854D0E'], ['#FDA4AF', '#BE123C'],
] as const

export function personColor(id: string, dark: boolean) {
  let hash = 0
  for (const char of id) hash = (Math.imul(hash, 31) + char.charCodeAt(0)) >>> 0
  return accents[hash % accents.length]![dark ? 0 : 1]
}

export function Face({ person, size }: { person: Person; size: number }) {
  const theme = useTheme()
  const color = personColor(person.userId, theme.dark)
  const [failed, setFailed] = useState<string | null>(null)
  if (person.avatarUrl && failed !== person.avatarUrl) {
    return <Image source={{ uri: person.avatarUrl }} onError={() => setFailed(person.avatarUrl)} accessible={false}
      style={{ width: size, height: size, borderRadius: size / 2, backgroundColor: theme.fill }} />
  }
  return (
    <View style={[styles.initials, { width: size, height: size, borderRadius: size / 2, backgroundColor: color + (theme.dark ? '29' : '15') }]}>
      <Text variant="label" allowFontScaling={false} color={color} style={{ fontSize: Math.max(9, size * 0.36), lineHeight: Math.max(11, size * 0.44) }}>
        {initials(person.name, size < 20 ? 1 : 2)}
      </Text>
    </View>
  )
}

const RING = 2

/** A conversation's faces (web inbox): the Staff room's academy mark, one person, or two overlapping. */
export function ConversationFaces({ faces, pinned, academyIcon, size = 48 }: { faces: readonly Person[]; pinned: boolean; academyIcon: string; size?: number }) {
  const theme = useTheme()
  if (pinned) {
    return (
      <View style={[styles.initials, { width: size, height: size, borderRadius: size / 2, backgroundColor: webTokens[theme.dark ? 'dark' : 'light'].primary }]}>
        <FeatureIcon name={academyIcon} size={size * 0.48} color={theme.onAccent} />
      </View>
    )
  }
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
      <View style={[styles.topStart, ringed]}><Face person={faces[0]!} size={small} /></View>
      <View style={[styles.bottomEnd, ringed]}><Face person={faces[1]!} size={small} /></View>
    </View>
  )
}

const styles = StyleSheet.create({
  initials: { alignItems: 'center', justifyContent: 'center', overflow: 'hidden' },
  topStart: { position: 'absolute', top: -RING, start: -RING },
  bottomEnd: { position: 'absolute', bottom: -RING, end: -RING },
})
