import { useEffect } from 'react'
import { Platform, ScrollView, StyleSheet, Switch, View } from 'react-native'
import { Notice, Text } from '../../design/components.tsx'
import { useTheme } from '../../design/theme.ts'
import { FeatureIcon } from '../../platform/chrome/FeatureIcon.tsx'
import { ScrollEdge } from '../../platform/chrome/StatusBarBlur'
import { SHEET_TOP_EDGE } from '../../platform/chrome/scrollEdgeLayout.ts'
import { useModel } from '../sessions/screens/hooks.ts'
import type { SessionsPlatform } from '../sessions/screens/platform.ts'
import type { Preferences } from './api.ts'
import type { AccountModel } from './model.ts'
import type { PushPermission } from './push.ts'

type PushKey = 'pushMessages' | 'pushMentions' | 'pushAdded'

const SWITCHES: readonly { key: PushKey; title: string; icon: string }[] = [
  { key: 'pushMessages', title: 'Messages', icon: 'bubble-chat' },
  { key: 'pushMentions', title: 'Mentions', icon: 'at' },
  { key: 'pushAdded', title: 'Added to a concern', icon: 'user-add-01' },
]

/**
 * Notifications, pushed from Settings: this device's permission (asked only from here) and the account's push
 * categories, saved at once and put back if the server refuses.
 */
export function NotificationsScreen({ model, permission, onCheckPermission, onRequestPermission, onOpenSettings, platform }: {
  model: AccountModel
  permission: PushPermission
  /** Re-reads the permission (on open; the shell also checks on foreground). */
  onCheckPermission: () => void
  onRequestPermission: () => void
  onOpenSettings: () => void
  platform: SessionsPlatform
}) {
  const theme = useTheme()
  useModel(model)
  const bottom = platform.useBottomInset()
  useEffect(() => onCheckPermission(), [])
  const preferences = model.preferences
  const set = (key: PushKey, value: boolean) => void model.updatePreferences({ [key]: value } as Partial<Preferences>)

  return (
    <View style={{ flex: 1, backgroundColor: theme.canvas }}>
      <platform.Header title="Notifications" />
      <View style={{ flex: 1 }}>
      <ScrollView contentContainerStyle={[styles.content, { paddingBottom: bottom + 24 }]}>
        {permission === 'denied' ? (
          <Notice icon="notification-off-01" tone="warning" title="Notifications are off for Edra" action="Settings" onAction={onOpenSettings} />
        ) : permission === 'undetermined' ? (
          <Notice icon="notification-02" title="Allow notifications on this device" action="Allow" onAction={onRequestPermission} />
        ) : permission === 'unavailable' ? (
          <Notice icon="notification-off-01" title="Update Edra to get notifications" />
        ) : null}
        {!!model.preferencesError && <Notice icon="alert-02" tone="warning" title={model.preferencesError} />}

        {preferences && (
          <View>
            {SWITCHES.map(({ key, title, icon }) => (
              <View key={key} style={[styles.bleed, styles.row]}>
                <FeatureIcon name={icon} size={22} color={theme.text} />
                <Text variant="title" numberOfLines={1} style={styles.title}>{title}</Text>
                <Switch value={preferences[key]} onValueChange={(value) => set(key, value)} accessibilityLabel={title}
                  trackColor={{ false: theme.fill, true: theme.accent }} thumbColor={Platform.OS === 'android' ? '#FFFFFF' : undefined} ios_backgroundColor={theme.fill} />
              </View>
            ))}
          </View>
        )}
      </ScrollView>
      <ScrollEdge edge="top" height={SHEET_TOP_EDGE} />
      </View>
    </View>
  )
}

const INSET = 20

const styles = StyleSheet.create({
  content: { paddingHorizontal: INSET, paddingTop: 16, gap: 14 },
  bleed: { marginHorizontal: -INSET },
  row: { flexDirection: 'row', alignItems: 'center', gap: 16, minHeight: 54, paddingHorizontal: INSET, paddingVertical: 10 },
  title: { flex: 1 },
})
