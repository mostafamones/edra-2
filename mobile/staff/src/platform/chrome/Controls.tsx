import { HorizontalDivider, DropdownMenu, DropdownMenuItem, Host, RNHostView, SegmentedButton, SingleChoiceSegmentedButtonRow, Text } from '@expo/ui/jetpack-compose'
import { cloneElement, isValidElement, useState, type ReactNode } from 'react'
import { semantics } from '@expo/ui/jetpack-compose/modifiers'
import { Pressable, StyleSheet, Text as RNText, View, type StyleProp, type ViewStyle } from 'react-native'
import type { SegmentedProps } from '../../features/assignments/platform.ts'
import { flattenMenu, type GlassButtonProps, type PillMenuProps } from '../../features/sessions/screens/platform.ts'
import { type, useColors } from '../../features/sessions/screens/theme.ts'
import { FeatureIcon } from './FeatureIcon.tsx'
import type { CapsuleProps, FilterChipProps, PopupProps } from './controlsTypes.ts'

export function GlassButton({ icon, accessibilityLabel, prominent, diameter, onPress }: GlassButtonProps) {
  const colors = useColors()
  const style = [styles.center, {
    width: diameter, height: diameter, borderRadius: diameter / 2,
    backgroundColor: prominent ? colors.accent : colors.fill,
  }]
  const glyph = <FeatureIcon name={icon} size={diameter / 2} color={prominent ? colors.onAccent : colors.label} />
  if (!onPress) return <View style={style}>{glyph}</View>
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={accessibilityLabel} onPress={onPress}
      android_ripple={{ color: colors.separator }} style={style}>
      {glyph}
    </Pressable>
  )
}

export function GlassCapsule({ tintColor, children, style }: CapsuleProps) {
  const colors = useColors()
  return <View style={[{ backgroundColor: tintColor ?? colors.fill, borderRadius: 999 }, style]}>{children}</View>
}

/** No Liquid Glass here: the shell draws its filled fallback. */
export const glassAvailable = false

/** Plain stand-ins for the iOS glass group; never used while `glassAvailable` is false. */
export function GlassGroup({ style, children }: { spacing?: number; style?: StyleProp<ViewStyle>; children: ReactNode }) {
  return <View style={style}>{children}</View>
}
export function GlassItem({ style, children }: { tintColor?: string; style?: StyleProp<ViewStyle>; children: ReactNode }) {
  return <View style={style}>{children}</View>
}

/** A rounded panel (a solid card on Android); its content draws over it. */
export function GlassSurface({ radius = 24, style, children }: { radius?: number; solid?: boolean; style?: StyleProp<ViewStyle>; children: ReactNode }) {
  const colors = useColors()
  return (
    <View style={[{ borderRadius: radius, backgroundColor: colors.tile, borderColor: colors.separator, borderWidth: StyleSheet.hairlineWidth, overflow: 'hidden', elevation: 6 }, style]}>
      {children}
    </View>
  )
}

/** A filled capsule toggle, tinted green when selected. */
export function FilterChip({ label, selected, onPress, accessibilityLabel }: FilterChipProps) {
  const colors = useColors()
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={accessibilityLabel ?? label} accessibilityState={{ selected }} onPress={onPress}
      hitSlop={4} style={[styles.chip, { backgroundColor: selected ? colors.accent : colors.fill }]}>
      <RNText numberOfLines={1} style={[type.subheadline, styles.pillText, { color: selected ? colors.onAccent : colors.label }]}>{label}</RNText>
    </Pressable>
  )
}

export function Popup({ items, accessibilityLabel, disabled, longPress, children, style }: PopupProps) {
  const [open, setOpen] = useState(false)
  const colors = useColors()
  const show = () => setOpen(true)
  const close = () => setOpen(false)
  const matchContents = { vertical: true, horizontal: !!style }
  // The assessment row supplies its tap handler. Give both gestures to one responder
  // so the nested row cannot consume the press before the context menu sees it.
  const row = longPress && isValidElement<{ onPress?: () => void }>(children) ? children : null
  const trigger = row?.props.onPress ? cloneElement(row, { onPress: undefined }) : children
  return (
    <Host matchContents={matchContents} style={style}>
      <DropdownMenu expanded={open && !disabled} onDismissRequest={close} color={colors.tile}>
        <DropdownMenu.Trigger>
          <RNHostView matchContents={matchContents}>
            <Pressable accessibilityRole="button" accessibilityLabel={accessibilityLabel}
              accessibilityState={longPress ? undefined : { disabled, expanded: open && !disabled }}
              accessibilityActions={longPress ? [{ name: 'longpress' }] : undefined}
              onAccessibilityAction={longPress ? show : undefined}
              disabled={disabled} onPress={longPress ? row?.props.onPress : show} onLongPress={longPress ? show : undefined}>
              {trigger}
            </Pressable>
          </RNHostView>
        </DropdownMenu.Trigger>
        <DropdownMenu.Items>
          {flattenMenu(items).map((item) => {
            if ('divider' in item) return <HorizontalDivider key={item.key} />
            const color = item.destructive ? colors.red : colors.label
            return (
              <DropdownMenuItem key={item.key} enabled={!item.disabled} elementColors={{ textColor: color }}
                onClick={() => { close(); item.onPress() }}>
                <DropdownMenuItem.Text><Text>{item.title}</Text></DropdownMenuItem.Text>
                {item.icon && <DropdownMenuItem.LeadingIcon><RNHostView matchContents><FeatureIcon name={item.icon} size={18} color={color} /></RNHostView></DropdownMenuItem.LeadingIcon>}
                {item.checked && <DropdownMenuItem.TrailingIcon><RNHostView matchContents><FeatureIcon name="tick-02" size={18} /></RNHostView></DropdownMenuItem.TrailingIcon>}
              </DropdownMenuItem>
            )
          })}
        </DropdownMenu.Items>
      </DropdownMenu>
    </Host>
  )
}

/** A filled capsule with the current choice and a down chevron opening the popup, which ticks the choice. */
export function Pill({ title, accessibilityLabel, items, icon, iconOnly, height, bare }: PillMenuProps) {
  const colors = useColors()
  return (
    <Popup items={items} accessibilityLabel={accessibilityLabel} style={styles.pillHost}>
      <View style={[styles.pill, { backgroundColor: colors.fill, paddingLeft: icon ? 12 : 14 }, iconOnly && { paddingRight: 11 }, height !== undefined && { height, minHeight: height }, bare && { width: height ?? 36, paddingLeft: 0, paddingRight: 0, justifyContent: 'center' }]}>
        {icon !== undefined && (
          <View style={styles.icon}>
            <FeatureIcon name={icon} size={18} color={colors.label} />
          </View>
        )}
        {!iconOnly && <RNText numberOfLines={1} ellipsizeMode="tail" style={[type.subheadline, styles.pillText, { color: colors.label }]}>{title}</RNText>}
        {!bare && (
          <View style={[styles.icon, styles.down]}>
            <FeatureIcon name="chevron-right" size={12} color={colors.secondary} />
          </View>
        )}
      </View>
    </Popup>
  )
}

const styles = StyleSheet.create({
  center: { alignItems: 'center', justifyContent: 'center', overflow: 'hidden' },
  pillHost: { alignSelf: 'flex-start', maxWidth: '100%' },
  pill: { flexDirection: 'row', alignItems: 'center', gap: 6, minHeight: 36, maxWidth: '100%', paddingVertical: 6, paddingRight: 14, borderRadius: 999 },
  chip: { alignSelf: 'flex-start', minHeight: 36, justifyContent: 'center', paddingHorizontal: 14, borderRadius: 999 },
  icon: { flexShrink: 0 },
  pillText: { fontWeight: '600', flexShrink: 1, minWidth: 0 },
  down: { transform: [{ rotate: '90deg' }] },
})

export function Segmented({ values, selectedIndex, onChange, accessibilityLabel }: SegmentedProps) {
  return (
    <Host matchContents={{ vertical: true }}>
      <SingleChoiceSegmentedButtonRow modifiers={[semantics({ contentDescription: accessibilityLabel })]}>
        {values.map((label, index) => (
          <SegmentedButton key={label} selected={index === selectedIndex} onClick={() => onChange(index)}>
            <SegmentedButton.Label><Text>{label}</Text></SegmentedButton.Label>
          </SegmentedButton>
        ))}
      </SingleChoiceSegmentedButtonRow>
    </Host>
  )
}
