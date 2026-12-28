import { useState } from 'react'
import { Image, View } from 'react-native'
import { Text } from '../../design/components.tsx'
import { useTheme } from '../../design/theme.ts'
import { initials } from '../students/present.ts'

/**
 * The account picture. Without one (none set, still loading, or an expired URL) it is the name's initials on the
 * soft accent, and a plain soft circle while the name is unknown: never a generic silhouette.
 */
export function Avatar({ uri, name, size }: { uri: string | null; name?: string | null; size: number }) {
  const theme = useTheme()
  const [failed, setFailed] = useState<string | null>(null)
  if (!uri || failed === uri) {
    const letters = name?.trim() ? initials(name) : ''
    return (
      <View accessibilityElementsHidden importantForAccessibility="no-hide-descendants"
        style={{ width: size, height: size, borderRadius: size / 2, backgroundColor: theme.soft, alignItems: 'center', justifyContent: 'center' }}>
        {!!letters && (
          <Text variant="label" allowFontScaling={false} color={theme.accentText} style={{ fontSize: Math.round(size * 0.36), lineHeight: Math.round(size * 0.46) }}>
            {letters}
          </Text>
        )}
      </View>
    )
  }
  return (
    <Image
      source={{ uri }}
      style={{ width: size, height: size, borderRadius: size / 2 }}
      accessibilityIgnoresInvertColors
      onError={() => setFailed(uri)}
    />
  )
}
