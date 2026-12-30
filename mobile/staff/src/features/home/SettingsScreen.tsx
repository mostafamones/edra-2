import { useContext, useMemo, useState, type ReactNode } from 'react'
import { Platform, Pressable, ScrollView, StyleSheet, View } from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import type { AppearanceChoice, AppServices } from '../../app/contract.ts'
import { Artwork } from '../../design/artwork/Artwork.tsx'
import { resolveArtwork } from '../../design/artwork/resolve.ts'
import { Notice, Text } from '../../design/components.tsx'
import { DIVIDER } from '../../design/divider.ts'
import { FONTS } from '../../design/fonts.ts'
import { useTheme } from '../../design/theme.ts'
import { FeatureIcon } from '../../platform/chrome/FeatureIcon.tsx'
import { BottomBarBlur, StatusBarBlur } from '../../platform/chrome/StatusBarBlur'
import { AcademyLookContext } from '../access/AcademyFace.tsx'
import { ROLES } from '../access/AcademyChooser.tsx'
import { displayPhone, TIME_FORMATS } from '../account/api.ts'
import { TIME_FORMAT_TITLES, type AccountModel } from '../account/model.ts'
import { useModel } from '../sessions/screens/hooks.ts'
import type { SessionsPlatform } from '../sessions/screens/platform.ts'
import { Avatar } from './Avatar.tsx'

export type Membership = Readonly<{ id: string; name: string; role: string; bannerArtwork?: string | null; bannerColor?: string | null }>

type Props = {
  platform: SessionsPlatform
  name: string | null
  avatarUrl: string | null
  /** Every academy membership, each as its banner with the role; `selectedId` marks the current one. */
  academies?: readonly Membership[]
  selectedId?: string | null
  /** Switches to another academy; Settings stays open with the new one marked current. */
  onChooseAcademy?: (id: string) => void
  appearance?: AppServices['appearance']
  onSignOut: () => void
  /** The selected academy's coupons (on the Students stack). */
  onOpenCoupons?: () => void
  /** The account's own settings: profile, phone number, time format and notifications. */
  account?: AccountModel
  onOpenAccount?: (page: AccountPage) => void
}

/** The account pages pushed from Settings on the same stack. */
export type AccountPage = 'profile' | 'phone' | 'notifications' | 'delete'

const TIME_SAMPLES = { '12h': '4:30 PM', '24h': '16:30' } as const

const APPEARANCES: readonly { choice: AppearanceChoice; title: string }[] = [
  { choice: 'light', title: 'Light' },
  { choice: 'dark', title: 'Dark' },
  { choice: 'system', title: 'System' },
]

const INSET = 20

/**
 * Settings, pushed from a page's top bar picture, styled after the student app's Profile and Settings: the account's
 * picture and name (opening Edit profile), the academies with Coupons, the Account rows (Edit profile, Phone number,
 * Time format, Notifications), Appearance as pictures and Sign out behind a confirmation. The Account rows show once
 * `GET /api/v1/account` loads; a server without it leaves them out.
 */
export function SettingsScreen({ platform, name, avatarUrl, academies = [], selectedId, onChooseAcademy, appearance, onSignOut, onOpenCoupons, account, onOpenAccount }: Props) {
  const theme = useTheme()
  useModel(account ?? null)
  const details = account?.status === 'ready' ? account.account : null
  const open = details && onOpenAccount ? onOpenAccount : undefined
  const timeFormat = details?.preferences.timeFormat ?? null
  const chooseTimeFormat = () => account && platform.present({
    style: 'actionSheet',
    title: 'Time format',
    actions: [
      ...TIME_FORMATS.map((format) => ({
        title: `${TIME_FORMAT_TITLES[format]} (${TIME_SAMPLES[format]})`,
        onPress: () => void (format !== timeFormat && account.updatePreferences({ timeFormat: format })),
      })),
      { title: 'Cancel', role: 'cancel' as const },
    ],
  })
  const { top, bottom } = useSafeAreaInsets()
  const [chosen, setChosen] = useState(() => appearance?.read() ?? 'system')
  const choose = (choice: AppearanceChoice) => {
    setChosen(choice)
    appearance?.choose(choice)
  }
  const signOut = () => platform.present({
    style: 'actionSheet',
    title: 'Sign out of Edra on this device?',
    actions: [{ title: 'Sign out', role: 'destructive', onPress: onSignOut }, { title: 'Cancel', role: 'cancel' }],
  })
  return (
    <>
      <platform.Header title="Settings" />
      <ScrollView
        style={{ flex: 1, backgroundColor: theme.canvas }}
        contentContainerStyle={[styles.content, { paddingTop: (Platform.OS === 'ios' ? top : 0) + 12, paddingBottom: bottom + 32 }]}
        scrollIndicatorInsets={{ top: Platform.OS === 'ios' ? top : 0 }}
        contentInsetAdjustmentBehavior="never"
      >
        <Pressable style={({ pressed }) => [styles.identity, pressed && { opacity: 0.75 }]} disabled={!open} onPress={() => open?.('profile')}
          accessible accessibilityRole={open ? 'button' : undefined} accessibilityLabel={name ?? 'Your account'} accessibilityHint={open ? 'Edit profile' : undefined}>
          <Avatar uri={avatarUrl} name={name} size={92} />
          <Text style={styles.name} numberOfLines={2}>{name ?? 'Your account'}</Text>
        </Pressable>

        {academies.length > 0 && (
          <View style={styles.section}>
            <Text variant="section" color={theme.heading} accessibilityRole="header">Academies</Text>
            <View style={styles.cards}>
              {academies.map((academy) => <MembershipCard key={academy.id} academy={academy} current={academy.id === selectedId}
                onPress={onChooseAcademy && academy.id !== selectedId ? () => onChooseAcademy(academy.id) : undefined} />)}
            </View>
            {onOpenCoupons && <SettingsRow title="Coupons" icon="coupon-01" chevron onPress={onOpenCoupons} />}
          </View>
        )}

        {account?.status === 'failed' && (
          <Notice icon="cloud-off" title="Couldn't load your account" detail={account.error} action="Retry" onAction={() => void account.load()} />
        )}
        {open && details && (
          <View style={styles.section}>
            <Text variant="section" color={theme.heading} accessibilityRole="header">Account</Text>
            {!!account?.preferencesError && <Notice icon="alert-02" tone="warning" title={account.preferencesError} />}
            <View>
              <SettingsRow title="Edit profile" icon="user-edit-01" chevron onPress={() => open('profile')} />
              <SettingsRow title="Phone number" icon="smart-phone-01" chevron onPress={() => open('phone')} value={displayPhone(details.loginPhone) ?? 'Not set'} />
              <SettingsRow title="Time format" icon="clock-01" chevron onPress={chooseTimeFormat} value={TIME_FORMAT_TITLES[details.preferences.timeFormat]} />
              <SettingsRow title="Notifications" icon="notification-02" chevron onPress={() => open('notifications')} />
              <SettingsRow title="Delete account" icon="delete-02" destructive chevron onPress={() => open('delete')} />
            </View>
          </View>
        )}

        {appearance && (
          <View style={styles.section}>
            <Text variant="section" color={theme.heading} accessibilityRole="header">Appearance</Text>
            <View style={styles.appearances} accessibilityRole="radiogroup" accessibilityLabel="Appearance">
              {APPEARANCES.map(({ choice, title }) => (
                <AppearanceOption key={choice} choice={choice} title={title} selected={chosen === choice} onPress={() => choose(choice)} />
              ))}
            </View>
          </View>
        )}

        <View>
          <View style={[styles.bleed, { height: DIVIDER.height, backgroundColor: theme.border }]} />
          <SettingsRow title="Sign out" icon="logout-01" destructive onPress={signOut} />
        </View>
      </ScrollView>
      {/* Soft scroll edges under the transparent bar and at the bottom, as on the main pages. */}
      <StatusBarBlur />
      <BottomBarBlur height={bottom + 24} />
    </>
  )
}

/** One membership: the academy's banner with its name and the viewer's role there. */
function MembershipCard({ academy, current, onPress }: { academy: Membership; current: boolean; onPress?: () => void }) {
  const theme = useTheme()
  const role = ROLES[academy.role] ?? academy.role
  const label = [academy.name, role, current ? 'current academy' : null].filter(Boolean).join(', ')
  const tag = (onBanner: boolean) => current && (
    <View style={[styles.current, { backgroundColor: onBanner ? 'rgba(255,255,255,0.22)' : theme.canvas }]}>
      <FeatureIcon name="tick-02" size={12} color={onBanner ? '#ffffff' : theme.text} />
      <Text variant="label" color={onBanner ? '#ffffff' : theme.text}>Current</Text>
    </View>
  )
  return (
    <Pressable
      accessibilityRole={onPress ? 'button' : undefined}
      accessibilityLabel={label}
      accessibilityState={{ selected: current }}
      disabled={!onPress}
      onPress={onPress}
      style={({ pressed }) => pressed && { opacity: 0.85 }}
    >
      <Artwork banner artwork={academy.bannerArtwork} artwork_color={academy.bannerColor} fallback={
        <View style={[styles.plainBanner, { backgroundColor: theme.fill }]}>
          <Text variant="section" color={theme.text} numberOfLines={2}>{academy.name}</Text>
          <View style={styles.cardMeta}>
            <Text variant="caption" color={theme.muted} numberOfLines={1}>{role}</Text>
            {tag(false)}
          </View>
        </View>
      }>
        <Text variant="section" color="#ffffff" numberOfLines={2}>{academy.name}</Text>
        <View style={styles.cardMeta}>
          <Text variant="caption" color="rgba(255,255,255,0.85)" numberOfLines={1}>{role}</Text>
          {tag(true)}
        </View>
      </Artwork>
    </Pressable>
  )
}

/** Full-width row with a bare leading icon, as the student app's account rows. */
function SettingsRow({ title, icon, chevron, destructive, onPress, trailing, value }: {
  title: string
  icon: string
  chevron?: boolean
  destructive?: boolean
  onPress: () => void
  trailing?: ReactNode
  /** The current value, muted before the chevron. */
  value?: string
}) {
  const theme = useTheme()
  const tint = destructive ? theme.danger : theme.text
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={value ? `${title}, ${value}` : title}
      onPress={onPress}
      style={({ pressed }) => [styles.bleed, styles.row, pressed && { backgroundColor: theme.fill }]}
    >
      <FeatureIcon name={icon} size={22} color={tint} />
      <Text variant="title" color={tint} numberOfLines={1} style={styles.rowTitle}>{title}</Text>
      {!!value && <Text variant="body" color={theme.muted} numberOfLines={1} style={styles.rowValue}>{value}</Text>}
      {trailing}
      {chevron && <FeatureIcon name="chevron-right" size={18} color={theme.muted} />}
    </Pressable>
  )
}

/** A small picture of the app in that appearance, with a radio and its name under it. */
function AppearanceOption({ choice, title, selected, onPress }: {
  choice: AppearanceChoice
  title: string
  selected: boolean
  onPress: () => void
}) {
  const theme = useTheme()
  return (
    <Pressable
      accessibilityRole="radio"
      accessibilityLabel={title}
      accessibilityState={{ checked: selected }}
      onPress={onPress}
      style={({ pressed }) => [styles.option, pressed && { opacity: 0.8 }]}
    >
      {/* The ring sits outside the picture, so choosing an appearance never resizes it. */}
      <View style={[styles.thumb, { borderColor: selected ? theme.accent : 'transparent' }]}>
        <View style={[styles.thumbInner, { borderColor: theme.border, borderWidth: selected ? 0 : StyleSheet.hairlineWidth }]}>
          {choice === 'system'
            ? <View style={styles.split}><MiniCanvas mode="light" /><MiniCanvas mode="dark" alignEnd /></View>
            : <MiniCanvas mode={choice} />}
          <MiniBanner />
        </View>
      </View>
      <View style={styles.radioRow}>
        {selected
          ? <View style={[styles.radio, { backgroundColor: theme.accent }]}><FeatureIcon name="tick-02" size={12} color={theme.onAccent} /></View>
          : <View style={[styles.radio, styles.radioOff, { borderColor: theme.muted }]} />}
        <Text variant="label" color={theme.text} numberOfLines={1}>{title}</Text>
      </View>
    </Pressable>
  )
}

function MiniCanvas({ mode, alignEnd }: { mode: 'light' | 'dark'; alignEnd?: boolean }) {
  const bg = mode === 'light' ? '#FFFFFF' : '#000000'
  const bar = mode === 'light' ? '#E2E4E8' : '#2D2E32'
  return (
    <View style={[styles.canvas, { backgroundColor: bg, alignItems: alignEnd ? 'flex-end' : 'flex-start' }]}>
      <View style={[styles.line, { backgroundColor: bar, width: '68%' }]} />
      <View style={styles.spacer} />
      <View style={[styles.line, { backgroundColor: bar, width: '78%' }]} />
      <View style={[styles.line, { backgroundColor: bar, width: '54%' }]} />
    </View>
  )
}

/** The academy's banner in miniature, else its accent. */
function MiniBanner() {
  const theme = useTheme()
  const fields = useContext(AcademyLookContext)
  const look = useMemo(() => resolveArtwork(fields), [fields.artwork, fields.artwork_color])
  return (
    <View pointerEvents="none" style={styles.miniWrap}>
      <View style={[styles.mini, { backgroundColor: look?.start ?? theme.accent }]}>
        {look && <View style={[styles.miniGlow, { backgroundColor: look.end }]} />}
      </View>
    </View>
  )
}

const styles = StyleSheet.create({
  content: { paddingHorizontal: INSET, paddingTop: 12, gap: 28 },
  identity: { alignItems: 'center', gap: 2 },
  name: { fontFamily: FONTS.pageTitle, fontSize: 22, lineHeight: 28, textAlign: 'center', marginTop: 10 },
  section: { gap: 12 },
  cards: { gap: 10 },
  cardMeta: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  current: { flexDirection: 'row', alignItems: 'center', gap: 3, paddingHorizontal: 7, paddingVertical: 2, borderRadius: 10 },
  plainBanner: { minHeight: 90, justifyContent: 'center', paddingVertical: 14, paddingHorizontal: 16, gap: 5, borderRadius: 14 },
  bleed: { marginHorizontal: -INSET },
  row: { flexDirection: 'row', alignItems: 'center', gap: 16, minHeight: 54, paddingHorizontal: INSET, paddingVertical: 12 },
  rowTitle: { flex: 1 },
  rowValue: { flexShrink: 1, maxWidth: '50%', fontVariant: ['tabular-nums'] },
  appearances: { flexDirection: 'row', gap: 12 },
  option: { flex: 1, alignItems: 'center', gap: 8 },
  thumb: { width: '100%', aspectRatio: 0.92, borderRadius: 16, borderWidth: 2, padding: 3 },
  thumbInner: { flex: 1, borderRadius: 12, overflow: 'hidden' },
  split: { flex: 1, flexDirection: 'row' },
  canvas: { flex: 1, paddingHorizontal: 8, paddingVertical: 10, justifyContent: 'space-between', overflow: 'hidden' },
  line: { height: 5, borderRadius: 3 },
  spacer: { flex: 1, minHeight: 38 },
  miniWrap: { position: 'absolute', left: 8, right: 8, top: 24, bottom: 30 },
  mini: { flex: 1, borderRadius: 6, overflow: 'hidden' },
  miniGlow: { position: 'absolute', right: -14, top: -10, width: 44, height: 44, borderRadius: 22, opacity: 0.9 },
  radioRow: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  radio: { width: 18, height: 18, borderRadius: 9, alignItems: 'center', justifyContent: 'center' },
  radioOff: { borderWidth: 1.5 },
})
