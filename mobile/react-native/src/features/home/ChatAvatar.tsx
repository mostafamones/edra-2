import { useState } from 'react'
import { Image, StyleSheet, Text, View, type ColorValue } from 'react-native'
import { FeatureIcon } from '../../platform/chrome/FeatureIcon.tsx'
import type { Chat, Person } from './api.ts'
import { useHomePalette } from './palette.ts'
import { chatPeople, initials } from './present.ts'

// The web inbox proportions (48 pt with 32 pt faces) scaled to Home's larger chat cells.
const SIZE = 62
const SMALL = 41
const RING = 2

/**
 * The web inbox `Entry` avatar, scaled: one person fills the circle; two overlap as smaller circles at the
 * top-start and bottom-end, each with a 2 pt ring of the background behind it; initials when there's no usable
 * picture. A private chat shows only the other person; a chat without participants shows the message icon. The
 * academy staff room is one Edra green circle with the academy's icon (school glyph when it has none).
 */
export function ChatAvatar({ chat, userId, ring, academyIcon }: { chat: Chat; userId: string; ring: ColorValue; academyIcon: string }) {
  const palette = useHomePalette()
  if (chat.pinned) {
    return (
      <View style={[styles.box, styles.circle, styles.center, { backgroundColor: palette.brand }]}>
        <FeatureIcon name={academyIcon} size={30} color="#FFFFFF" />
      </View>
    )
  }
  const people = chatPeople(chat, userId)
  if (!people.length) {
    return (
      <View style={[styles.box, styles.circle, styles.center, { width: SIZE, height: SIZE, backgroundColor: palette.avatar }]}>
        <FeatureIcon name="bubble-chat" size={30} color={palette.avatarText} />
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
  initials: { fontSize: 15, lineHeight: 20, fontWeight: '500' },
})
