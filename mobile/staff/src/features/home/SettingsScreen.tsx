import { useState } from 'react'
import { Pressable, ScrollView, Text, View } from 'react-native'
import type { AppearanceChoice, AppServices } from '../../app/contract.ts'
import { FeatureIcon } from '../../platform/chrome/FeatureIcon.tsx'
import { Avatar } from './Avatar.tsx'
import { Section, styles as parts } from '../sessions/screens/parts.tsx'
import type { SessionsPlatform } from '../sessions/screens/platform.ts'
import { type, useColors } from '../sessions/screens/theme.ts'

type Props = {
  platform: SessionsPlatform
  name: string | null
  avatarUrl: string | null
  appearance?: AppServices['appearance']
  onSignOut: () => void
}

const APPEARANCES: readonly { choice: AppearanceChoice; title: string }[] = [
  { choice: 'system', title: 'System' },
  { choice: 'light', title: 'Light' },
  { choice: 'dark', title: 'Dark' },
]

/**
 * Settings, pushed from the Home header picture: the account's name and picture (read-only), Appearance and
 * Sign out. Profile editing and notification preferences wait for an approved account API contract.
 */
export function SettingsScreen({ platform, name, avatarUrl, appearance, onSignOut }: Props) {
  const colors = useColors()
  const [chosen, setChosen] = useState(() => appearance?.read() ?? 'system')
  const choose = (choice: AppearanceChoice) => {
    setChosen(choice)
    appearance?.choose(choice)
  }
  return (
    <>
      <platform.Header title="Settings" />
      <ScrollView style={{ flex: 1, backgroundColor: colors.grouped }} contentInsetAdjustmentBehavior="automatic">
        {(name || avatarUrl) && (
          <Section>
            <View style={parts.row} accessible={!!name} accessibilityLabel={name ?? undefined}>
              <Avatar uri={avatarUrl} size={60} />
              {!!name && <Text style={[type.title3, { flex: 1, color: colors.label }]} numberOfLines={2}>{name}</Text>}
            </View>
          </Section>
        )}
        {appearance && (
          <Section header="Appearance">
            {APPEARANCES.map(({ choice, title }) => (
              <Pressable
                key={choice}
                accessibilityRole="radio"
                accessibilityState={{ checked: chosen === choice }}
                onPress={() => choose(choice)}
                style={({ pressed }) => [parts.row, pressed && { backgroundColor: colors.fill }]}
              >
                <Text style={[type.body, { flex: 1, color: colors.label }]}>{title}</Text>
                {chosen === choice && <FeatureIcon name="tick-02" size={20} color={colors.accentText} />}
              </Pressable>
            ))}
          </Section>
        )}
        <Section>
          <Pressable
            accessibilityRole="button"
            onPress={onSignOut}
            style={({ pressed }) => [parts.row, pressed && { backgroundColor: colors.fill }]}
          >
            <FeatureIcon name="logout-01" size={22} color={colors.red} />
            <Text style={[type.body, { color: colors.red }]}>Sign out</Text>
          </Pressable>
        </Section>
      </ScrollView>
    </>
  )
}
