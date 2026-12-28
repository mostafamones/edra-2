import { useNavigation } from '@react-navigation/native'
import type { NativeStackHeaderItem, NativeStackNavigationOptions, NativeStackNavigationProp } from '@react-navigation/native-stack'
import { useEffect, useLayoutEffect, useMemo, useRef } from 'react'
import { Platform, Pressable, useWindowDimensions, View } from 'react-native'
import type { SearchBarCommands } from 'react-native-screens'
import { HeaderTextButton } from '../chrome/HeaderIconButton'
import { InlineBone, Text } from '../design/components.tsx'
import { useTheme } from '../design/theme.ts'
import type { BarItem, HeaderProps, MenuItem } from '../features/sessions/screens/platform.ts'
import { Popup } from '../platform/chrome/Controls'
import { useBoldText } from '../platform/chrome/boldText.ts'
import { FeatureIcon, featureIconAsset } from '../platform/chrome/FeatureIcon.tsx'

function HeaderAction({ item }: { item: BarItem }) {
  if (item.busy) return <InlineBone width={20} height={20} radius={10} label="In progress" />
  if (item.menu) {
    return (
      <Popup items={item.menu} accessibilityLabel={item.title} disabled={item.disabled}>
        <View style={{ opacity: item.disabled ? 0.4 : 1 }}><FeatureIcon name={item.icon ?? 'more-horizontal'} size={22} /></View>
      </Popup>
    )
  }
  if (!item.icon) return <HeaderTextButton title={item.title} onPress={item.onPress ?? (() => {})} disabled={item.disabled} bold={item.role === 'confirm'} />
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={item.title} accessibilityState={{ disabled: !!item.disabled }}
      disabled={item.disabled} hitSlop={8} onPress={item.onPress} style={{ opacity: item.disabled ? 0.4 : 1 }}>
      <FeatureIcon name={item.icon} size={22} />
    </Pressable>
  )
}

type NativeMenuEntry = Extract<NativeStackHeaderItem, { type: 'menu' }>['menu']['items'][number]

/**
 * MenuItems as UIMenu children: each divider closes an inline section, submenus nest. Icons are the app's compiled
 * Hugeicons assets by name: UIKit builds the menu once, so an image fetched from the packager would arrive too late.
 */
function nativeMenu(items: readonly MenuItem[], bold: boolean): NativeMenuEntry[] {
  const sections: NativeMenuEntry[][] = [[]]
  for (const item of items) {
    if ('divider' in item) { sections.push([]); continue }
    const icon = item.icon ? { type: 'image' as const, source: { uri: featureIconAsset(item.icon, bold) } } : undefined
    sections[sections.length - 1].push('submenu' in item
      ? { type: 'submenu', label: item.title, icon, items: nativeMenu(item.submenu, bold) }
      : { type: 'action', label: item.title, icon, onPress: item.onPress, destructive: item.destructive, disabled: item.disabled, state: item.checked ? 'on' : undefined })
  }
  const filled = sections.filter((section) => section.length)
  return filled.length > 1 ? filled.map((section) => ({ type: 'submenu', label: '', inline: true, items: section })) : filled[0] ?? []
}

/**
 * A bar icon from the app's asset catalog, loaded synchronously with `UIImage(named:)`. An image source is fetched
 * after UIKit lays out the item, so the glass button first renders as a wide empty pill and then snaps to the icon.
 */
const barIcon = (name: string, bold: boolean) =>
  ({ type: 'xcasset', name: featureIconAsset(name, bold) }) as unknown as Extract<NativeStackHeaderItem, { type: 'button' }>['icon']

function headerItem(item: BarItem, bold: boolean): NativeStackHeaderItem[] {
  if (item.busy) return [{ type: 'custom', element: <HeaderAction item={item} /> }]
  if (item.menu) {
    return [{
      type: 'menu', label: '', accessibilityLabel: item.title,
      icon: barIcon(item.icon ?? 'more-horizontal', bold),
      menu: { items: nativeMenu(item.menu, bold) },
    }]
  }
  return [{
    type: 'button',
    // Icon buttons omit the visible title so UIKit never flashes the label before the image resolves; VoiceOver keeps accessibilityLabel.
    label: item.icon ? '' : item.title,
    accessibilityLabel: item.title,
    // Back is the system glyph (owner-approved, standard system UI): it follows Bold Text and right-to-left itself.
    icon: item.icon === 'chevron-left' ? { type: 'sfSymbol', name: 'chevron.backward' }
      : item.icon ? barIcon(item.icon, bold) : undefined,
    onPress: item.onPress ?? (() => {}),
    disabled: item.disabled,
    variant: item.role === 'confirm' ? 'done' : 'plain',
  }]
}

export function NativeHeader({ title, titleView, subtitle, leading, trailing, secondary, search }: HeaderProps) {
  const navigation = useNavigation<NativeStackNavigationProp<Record<string, undefined>>>()
  const { width } = useWindowDimensions()
  const theme = useTheme()
  // The bar has no subtitle of its own: a centred title over a muted one-line subtitle (whose record the page shows),
  // each truncated within the space the bar's buttons leave.
  const titles = useMemo(() => (!titleView && subtitle ? (
    <View accessible accessibilityRole="header" accessibilityLabel={`${title}, ${subtitle}`} style={{ width: width - 2 * 76, alignItems: 'center' }}>
      <Text variant="title" numberOfLines={1}>{title}</Text>
      <Text variant="caption" color={theme.muted} numberOfLines={1}>{subtitle}</Text>
    </View>
  ) : null), [subtitle, theme, title, titleView, width])
  const customTitle = titleView ?? titles
  const bold = useBoldText()
  const searchRef = useRef<SearchBarCommands>(null)
  const nativeText = useRef('')
  const listensToSearch = useRef(false)
  const searchValue = search?.value
  const searchPrompt = search?.placeholder
  const onSearchChange = search?.onChange
  const onSearchSubmit = search?.onSubmit
  const showSearch = !!search
  const showSearchAlways = search?.alwaysVisible

  useLayoutEffect(() => {
    listensToSearch.current = showSearch
    const clearSearch = () => {
      if (listensToSearch.current) onSearchChange?.('')
    }
    const options: NativeStackNavigationOptions = {
      title,
      headerTitle: customTitle ? () => customTitle : undefined,
      headerBackVisible: !leading,
      // Android places the title right after headerLeft, so a text action (Cancel, Done) needs its own gap.
      headerLeft: leading ? () => <View style={{ marginEnd: 20 }}><HeaderAction item={leading} /></View> : undefined,
      headerRight: trailing || secondary ? () => (
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 20 }}>
          {secondary && <HeaderAction item={secondary} />}
          {trailing && <HeaderAction item={trailing} />}
        </View>
      ) : undefined,
      headerSearchBarOptions: showSearch ? {
        ref: searchRef,
        placeholder: searchPrompt,
        hideWhenScrolling: !showSearchAlways,
        hideNavigationBar: false,
        onChangeText: ({ nativeEvent: { text } }) => {
          if (!listensToSearch.current || text === nativeText.current) return
          nativeText.current = text
          onSearchChange?.(text)
        },
        onCancelButtonPress: clearSearch,
        onClose: clearSearch,
        onSearchButtonPress: onSearchSubmit,
      } : undefined,
    }
    if (Platform.OS === 'ios') {
      options.unstable_headerLeftItems = leading ? () => headerItem(leading, bold) : undefined
      // react-native-screens lays the items out left to right, so `trailing` stays at the edge.
      options.unstable_headerRightItems = trailing || secondary
        ? () => [...(secondary ? headerItem(secondary, bold) : []), ...(trailing ? headerItem(trailing, bold) : [])]
        : undefined
      if (showSearchAlways && options.headerSearchBarOptions) options.headerSearchBarOptions.placement = 'stacked'
    }
    navigation.setOptions(options)
    return () => {
      listensToSearch.current = false
    }
  }, [bold, leading, navigation, onSearchChange, onSearchSubmit, searchPrompt, secondary, showSearch, showSearchAlways, title, customTitle, trailing])

  useEffect(() => {
    if (searchValue !== undefined && searchRef.current && searchValue !== nativeText.current) {
      nativeText.current = searchValue
      searchRef.current.setText(searchValue)
    }
  }, [searchValue])

  return null
}
