import { DIVIDER } from '../../design/divider.ts'
import { Pressable, ScrollView, StyleSheet, View } from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { Card, Notice, Text } from '../../design/components.tsx'
import { Logo } from '../../design/Logo.tsx'
import { useTheme } from '../../design/theme.ts'
import { FeatureIcon } from '../../platform/chrome/FeatureIcon.tsx'
import type { Academy } from './academies.ts'

export const ROLES: Record<string, string> = { owner: 'Owner', head_admin: 'Head Admin', admin: 'Admin', instructor: 'Instructor' }

/**
 * academy.html: shown when several academies are granted and no valid earlier choice exists, or the selected one
 * was removed (states.html "Access removed"). Choosing goes through the shell's unsaved-work guard.
 */
export function AcademyChooser({ academies, lost, icon, onChoose, account, onOpenSettings }: {
  academies: readonly Academy[]
  lost: string | null
  icon: (academy: Academy) => string
  onChoose: (academyId: string) => void
  /** The account row: picture and name, opening Settings (Sign out stays reachable). */
  account: React.ReactNode
  onOpenSettings: () => void
}) {
  const theme = useTheme()
  const { top, bottom } = useSafeAreaInsets()
  return (
    <ScrollView style={{ flex: 1, backgroundColor: theme.canvas }} contentContainerStyle={[styles.content, { paddingTop: top + 48, paddingBottom: bottom + 32 }]}>
      <View style={styles.logo}><Logo /></View>
      {lost && <Notice icon="user-x" tone="warning" title="Access removed" detail={`You no longer have access to ${lost}.`} />}
      <Text variant="pageTitle" accessibilityRole="header" style={styles.title}>Choose an academy</Text>
      <Card>
        {academies.map((academy, index) => (
          <View key={academy.id}>
            {index > 0 && <View style={[styles.hairline, { backgroundColor: theme.border }]} />}
            <Pressable accessibilityRole="button" accessibilityLabel={`${academy.name}, ${ROLES[academy.role] ?? academy.role}`} onPress={() => onChoose(academy.id)}
              style={({ pressed }) => [styles.row, pressed && { backgroundColor: theme.fill }]}>
              <View style={[styles.icon, { backgroundColor: theme.soft }]}><FeatureIcon name={icon(academy)} size={22} color={theme.accentText} /></View>
              <View style={styles.text}>
                <Text variant="title" numberOfLines={2}>{academy.name}</Text>
                <Text variant="small" color={theme.muted}>{ROLES[academy.role] ?? academy.role}</Text>
              </View>
              <FeatureIcon name="chevron-right" size={16} color={theme.muted} />
            </Pressable>
          </View>
        ))}
      </Card>
      <Pressable accessibilityRole="button" accessibilityLabel="Settings" onPress={onOpenSettings} style={styles.account}>
        {account}
        <FeatureIcon name="settings-01" size={22} color={theme.muted} />
      </Pressable>
    </ScrollView>
  )
}

const styles = StyleSheet.create({
  content: { paddingHorizontal: 20, gap: 18 },
  logo: { alignItems: 'center', marginBottom: 40 },
  title: { marginTop: 8, marginHorizontal: 4 },
  hairline: DIVIDER,
  row: { flexDirection: 'row', alignItems: 'center', gap: 14, paddingHorizontal: 16, paddingVertical: 14, minHeight: 76 },
  icon: { width: 46, height: 46, borderRadius: 23, alignItems: 'center', justifyContent: 'center' },
  text: { flex: 1, minWidth: 0, gap: 2 },
  account: { flexDirection: 'row', alignItems: 'center', gap: 12, marginTop: 28, paddingHorizontal: 4, minHeight: 48 },
})
