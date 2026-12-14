import { useState } from 'react'
import { Image, StyleSheet, View } from 'react-native'
import { Text } from '../../design/components.tsx'
import { useTheme } from '../../design/theme.ts'
import { FeatureIcon } from '../../platform/chrome/FeatureIcon.tsx'
import type { Person } from './api.ts'

const initials = (name: string | null) => (name ?? '?').split(/\s+/).filter(Boolean).slice(0, 2).map((p) => [...p][0] ?? '').join('').toUpperCase() || '?'

/** One person's picture, or their initials on the soft accent. */
export function Face({ person, size }: { person: Pick<Person, 'name' | 'avatarUrl'>; size: number }) {
  const theme = useTheme()
  const [failed, setFailed] = useState<string | null>(null)
  if (person.avatarUrl && failed !== person.avatarUrl) {
    return <Image source={{ uri: person.avatarUrl }} onError={() => setFailed(person.avatarUrl)} accessible={false}
      style={{ width: size, height: size, borderRadius: size / 2, backgroundColor: theme.fill }} />
  }
  return (
    <View style={[styles.initials, { width: size, height: size, borderRadius: size / 2, backgroundColor: theme.soft }]}>
      <Text variant="label" allowFontScaling={false} color={theme.accentText} style={{ fontSize: Math.max(9, size * 0.36), lineHeight: Math.max(11, size * 0.44) }}>
        {initials(person.name)}
      </Text>
    </View>
  )
}

/** A conversation's faces (web inbox): the Staff room's academy mark, one person, or two overlapping. */
export function ConversationFaces({ faces, pinned, academyIcon, size = 48 }: { faces: readonly Person[]; pinned: boolean; academyIcon: string; size?: number }) {
  const theme = useTheme()
  if (pinned) {
    return (
      <View style={[styles.initials, { width: size, height: size, borderRadius: size / 2, backgroundColor: theme.accent }]}>
        <FeatureIcon name={academyIcon} size={size * 0.48} color={theme.dark ? '#000000' : theme.onAccent} />
      </View>
    )
  }
  if (faces.length < 2) return <Face person={faces[0] ?? { name: null, avatarUrl: null }} size={size} />
  const small = Math.round(size * 0.68)
  return (
    <View style={{ width: size, height: size }} accessible={false}>
      <View style={styles.topStart}><Face person={faces[0]!} size={small} /></View>
      <View style={[styles.bottomEnd, { borderRadius: small / 2 + 2, borderWidth: 2, borderColor: theme.canvas }]}><Face person={faces[1]!} size={small} /></View>
    </View>
  )
}

const styles = StyleSheet.create({
  initials: { alignItems: 'center', justifyContent: 'center', overflow: 'hidden' },
  topStart: { position: 'absolute', top: 0, left: 0 },
  bottomEnd: { position: 'absolute', right: -2, bottom: -2 },
})
