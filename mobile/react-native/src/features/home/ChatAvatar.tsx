import { useState } from 'react'
import { Image, StyleSheet, Text, View, type ColorValue } from 'react-native'
import { FeatureIcon } from '../../platform/chrome/FeatureIcon.tsx'
import type { Chat, Person } from './api.ts'
import { useHomePalette } from './palette.ts'
import { chatPeople, initials } from './present.ts'

const SIZE = 48
const SMALL = 32
const RING = 2

/**
 * The web inbox `Entry` avatar: one person fills 48 pt; two overlap as 32 pt circles at the top-start and
 * bottom-end, each with a 2 pt ring of the background behind it; initials when there's no usable picture. A
 * private chat shows only the other person; a chat without participants shows the message icon.
 */
export function ChatAvatar({ chat, userId, ring }: { chat: Chat; userId: string; ring: ColorValue }) {
  const palette = useHomePalette()
  const people = chatPeople(chat, userId)
  if (!people.length) {
    return (
      <View style={[styles.box, styles.circle, styles.center, { width: SIZE, height: SIZE, backgroundColor: palette.avatar }]}>
        <FeatureIcon name="bubble-chat" size={24} color={palette.avatarText} />
      </View>
    )
  }
  if (people.length === 1) {
    return (
      <View style={[styles.box, { borderRadius: SIZE / 2, backgroundColor: ring }]}>
        <Face person={people[0]} size={SIZE} />
      </View>
    )
  }
  return (
    <View style={styles.box}>
      {people.map((person, index) => (
        <View key={person.userId} style={[styles.ringed, { backgroundColor: ring }, index === 0 ? styles.topStart : styles.bottomEnd]}>
          <Face person={person} size={SMALL} />
        </View>
      ))}
    </View>
  )
}

function Face({ person, size }: { person: Person; size: number }) {
  const palette = useHomePalette()
  const [failed, setFailed] = useState<string | null>(null)
  const shape = { width: size, height: size, borderRadius: size / 2 }
  if (person.avatarUrl && failed !== person.avatarUrl) {
    return <Image source={{ uri: person.avatarUrl }} style={shape} accessibilityIgnoresInvertColors onError={() => setFailed(person.avatarUrl)} />
  }
  return (
    <View style={[shape, styles.center, { backgroundColor: palette.avatar }]}>
      <Text allowFontScaling={false} style={[styles.initials, { color: palette.avatarText }]}>{initials(person.name)}</Text>
    </View>
  )
}

const styles = StyleSheet.create({
  box: { width: SIZE, height: SIZE },
  circle: { borderRadius: SIZE / 2 },
  center: { alignItems: 'center', justifyContent: 'center' },
  // The ring is drawn outside the circle, as Tailwind's `ring-2`, so the faces keep their full size.
  ringed: { position: 'absolute', padding: RING, borderRadius: SMALL / 2 + RING },
  topStart: { top: -RING, start: -RING },
  bottomEnd: { bottom: -RING, end: -RING },
  initials: { fontSize: 12, lineHeight: 16, fontWeight: '500' },
})
